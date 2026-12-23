import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Edit3,
  Eye,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Users,
  X,
} from 'lucide-react';
import {
  formatGHS,
  formatShortDateTime,
  generateSafeId,
  getTierLabel,
  round2,
} from '../lib/pricing';
import { useAnimatedNumber } from '../hooks/useAnimatedNumber';
import type {
  Customer,
  CustomerTransaction,
  CustomerTransactionType,
  MomoProvider,
  PricingTier,
  Quotation,
  Sale,
} from '../types/pos';

interface CustomersViewProps {
  customers: Customer[];
  sales: Sale[];
  quotations: Quotation[];
  customerTransactions: CustomerTransaction[];
  cashierName: string;
  onSaveCustomer: (customer: Customer, isNew: boolean) => void;
  onAddCustomerTransaction: (tx: CustomerTransaction) => void;
  onStartSaleForCustomer: (customerId: string) => void;
  onViewReceipt: (sale: Sale) => void;
}

type TierFilter = 'all' | PricingTier;
type BalanceFilter = 'all' | 'debtors' | 'deposits';
type DrawerTab = 'invoices' | 'ledger' | 'quotations';

function formatCedi(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return `GH₵ ${safe.toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getSaleBalanceDue(sale: Sale): number {
  if (sale.status === 'voided') return 0;
  if (typeof sale.balanceDue === 'number' && Number.isFinite(sale.balanceDue)) {
    return Math.max(0, round2(sale.balanceDue));
  }
  return 0;
}

function csvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

interface CustomerMetrics {
  orderCount: number;
  totalBilled: number;
  debtFromSales: number;
  debtRecovered: number;
  netOwed: number;
  depositsTotal: number;
  lastOrderIso: string;
}

export function CustomersView({
  customers,
  sales,
  quotations,
  customerTransactions,
  cashierName,
  onSaveCustomer,
  onAddCustomerTransaction,
  onStartSaleForCustomer,
  onViewReceipt,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [balanceFilter, setBalanceFilter] = useState<BalanceFilter>('all');

  // Add / Edit Customer modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [formName, setFormName] = useState('');
  const [formCompany, setFormCompany] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formTin, setFormTin] = useState('');
  const [formTier, setFormTier] = useState<PricingTier>('retail');
  const [formDiscount, setFormDiscount] = useState('0');
  const [formCreditLimit, setFormCreditLimit] = useState('0');
  const [formError, setFormError] = useState('');

  // Detail Drawer
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('invoices');

  // Transaction Modal (Debt Recovery / Deposit)
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txType, setTxType] = useState<CustomerTransactionType>('debt_recovery');
  const [txCustomer, setTxCustomer] = useState<Customer | null>(null);
  const [txAmount, setTxAmount] = useState('');
  const [txMethod, setTxMethod] = useState<'cash' | 'momo' | 'bank'>('cash');
  const [txMomoProvider, setTxMomoProvider] = useState<MomoProvider>('MTN MoMo');
  const [txRef, setTxRef] = useState('');
  const [txInvoice, setTxInvoice] = useState('');
  const [txNote, setTxNote] = useState('');
  const [txError, setTxError] = useState('');

  const metricsMap = useMemo(() => {
    const map = new Map<string, CustomerMetrics>();
    for (const c of customers) {
      map.set(c.id, {
        orderCount: 0,
        totalBilled: 0,
        debtFromSales: 0,
        debtRecovered: 0,
        netOwed: 0,
        depositsTotal: 0,
        lastOrderIso: '',
      });
    }

    for (const s of sales) {
      if (s.status !== 'completed') continue;
      const entry = map.get(s.customerId);
      if (!entry) continue;
      entry.orderCount += 1;
      entry.totalBilled = round2(entry.totalBilled + s.total);
      entry.debtFromSales = round2(entry.debtFromSales + getSaleBalanceDue(s));
      if (!entry.lastOrderIso || s.recordedAt > entry.lastOrderIso) {
        entry.lastOrderIso = s.recordedAt;
      }
    }

    for (const tx of customerTransactions) {
      const entry = map.get(tx.customerId);
      if (!entry) continue;
      if (tx.type === 'debt_recovery') {
        entry.debtRecovered = round2(entry.debtRecovered + tx.amount);
      } else if (tx.type === 'deposit') {
        entry.depositsTotal = round2(entry.depositsTotal + tx.amount);
      }
    }

    for (const entry of map.values()) {
      entry.netOwed = Math.max(0, round2(entry.debtFromSales - entry.debtRecovered));
    }

    return map;
  }, [customers, sales, customerTransactions]);

  const kpis = useMemo(() => {
    let totalReceivable = 0;
    let debtorCount = 0;
    let totalDeposits = 0;
    let depositCount = 0;
    let totalBilled = 0;
    let totalOrders = 0;

    for (const m of metricsMap.values()) {
      totalBilled = round2(totalBilled + m.totalBilled);
      totalOrders += m.orderCount;
      if (m.netOwed > 0.009) {
        totalReceivable = round2(totalReceivable + m.netOwed);
        debtorCount += 1;
      }
      if (m.depositsTotal > 0.009) {
        totalDeposits = round2(totalDeposits + m.depositsTotal);
        depositCount += 1;
      }
    }

    return {
      totalCustomers: customers.length,
      totalReceivable,
      debtorCount,
      totalDeposits,
      depositCount,
      totalBilled,
      totalOrders,
    };
  }, [customers.length, metricsMap]);

  const animTotalCustomers = useAnimatedNumber(kpis.totalCustomers, { decimals: 0 });
  const animTotalReceivable = useAnimatedNumber(kpis.totalReceivable);
  const animTotalDeposits = useAnimatedNumber(kpis.totalDeposits);
  const animTotalBilled = useAnimatedNumber(kpis.totalBilled);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (tierFilter !== 'all' && c.tier !== tierFilter) return false;
      const m = metricsMap.get(c.id);
      if (balanceFilter === 'debtors' && (!m || m.netOwed <= 0.009)) return false;
      if (balanceFilter === 'deposits' && (!m || m.depositsTotal <= 0.009)) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.location.toLowerCase().includes(q) ||
        c.tin.toLowerCase().includes(q)
      );
    });
  }, [customers, search, tierFilter, balanceFilter, metricsMap]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  );

  const selectedMetrics = selectedCustomer ? metricsMap.get(selectedCustomer.id) : null;

  const selectedSales = useMemo(
    () =>
      selectedCustomer
        ? sales.filter((s) => s.customerId === selectedCustomer.id)
        : [],
    [sales, selectedCustomer]
  );

  const selectedQuotes = useMemo(
    () =>
      selectedCustomer
        ? quotations.filter((q) => q.customerId === selectedCustomer.id)
        : [],
    [quotations, selectedCustomer]
  );

  const selectedTransactions = useMemo(
    () =>
      selectedCustomer
        ? customerTransactions.filter((t) => t.customerId === selectedCustomer.id)
        : [],
    [customerTransactions, selectedCustomer]
  );

  const openAddModal = () => {
    setEditingCustomer(null);
    setFormName('');
    setFormCompany('');
    setFormPhone('');
    setFormLocation('Accra');
    setFormTin('');
    setFormTier('retail');
    setFormDiscount('0');
    setFormCreditLimit('0');
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (customer: Customer) => {
    setEditingCustomer(customer);
    setFormName(customer.name);
    setFormCompany(customer.company);
    setFormPhone(customer.phone);
    setFormLocation(customer.location);
    setFormTin(customer.tin);
    setFormTier(customer.tier);
    setFormDiscount(String(customer.discountPercent));
    setFormCreditLimit(String(customer.creditLimit));
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmitCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = formName.trim();
    if (trimmedName.length < 2) {
      setFormError('Customer name must be at least 2 characters.');
      return;
    }
    const customer: Customer = {
      id: editingCustomer?.id ?? generateSafeId('cust'),
      name: trimmedName.slice(0, 120),
      company: formCompany.trim().slice(0, 120),
      phone: formPhone.trim().slice(0, 40),
      location: formLocation.trim().slice(0, 120),
      tin: formTin.trim().slice(0, 40),
      tier: formTier,
      discountPercent: Math.min(50, Math.max(0, round2(parseFloat(formDiscount) || 0))),
      creditLimit: Math.max(0, round2(parseFloat(formCreditLimit) || 0)),
    };
    onSaveCustomer(customer, !editingCustomer);
    setModalOpen(false);
  };

  const openTxModal = (customer: Customer, type: CustomerTransactionType) => {
    setTxCustomer(customer);
    setTxType(type);
    const owed = metricsMap.get(customer.id)?.netOwed ?? 0;
    setTxAmount(type === 'debt_recovery' && owed > 0 ? owed.toFixed(2) : '');
    setTxMethod('cash');
    setTxMomoProvider('MTN MoMo');
    setTxRef('');
    setTxInvoice('');
    setTxNote('');
    setTxError('');
    setTxModalOpen(true);
  };

  const handleSubmitTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!txCustomer) return;
    const amount = round2(parseFloat(txAmount) || 0);
    if (amount <= 0 || amount > 50000000) {
      setTxError('Enter an amount between 0.01 and 50,000,000.');
      return;
    }
    const prefix = txType === 'debt_recovery' ? 'REC' : 'DEP';
    const tx: CustomerTransaction = {
      id: generateSafeId('ctx'),
      refNumber: `${prefix}-${Date.now().toString().slice(-6)}`,
      customerId: txCustomer.id,
      customerName: (txCustomer.company
        ? `${txCustomer.name} — ${txCustomer.company}`
        : txCustomer.name).slice(0, 120),
      type: txType,
      amount,
      paymentMethod: txMethod,
      momoProvider: txMethod === 'momo' ? txMomoProvider : '',
      reference: txRef.trim().slice(0, 80),
      invoiceNumber: txInvoice.trim().slice(0, 40),
      note: txNote.trim().slice(0, 240),
      recordedBy: (cashierName || 'Cashier').trim().slice(0, 80),
      recordedAt: new Date().toISOString(),
    };
    onAddCustomerTransaction(tx);
    setTxModalOpen(false);
  };

  const handleExportCsv = () => {
    const header = [
      'Name',
      'Company',
      'Phone',
      'Location',
      'TIN',
      'Pricing Tier',
      'Discount %',
      'Credit Limit (GHS)',
      'Orders',
      'Total Billed (GHS)',
      'Balance Owed (GHS)',
      'Deposits (GHS)',
    ];
    const rows = filteredCustomers.map((c) => {
      const m = metricsMap.get(c.id);
      return [
        c.name,
        c.company,
        c.phone,
        c.location,
        c.tin,
        getTierLabel(c.tier),
        c.discountPercent,
        c.creditLimit.toFixed(2),
        m?.orderCount ?? 0,
        (m?.totalBilled ?? 0).toFixed(2),
        (m?.netOwed ?? 0).toFixed(2),
        (m?.depositsTotal ?? 0).toFixed(2),
      ];
    });
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#F8F9FA] overflow-y-auto px-3 py-4 sm:px-5 sm:py-5 gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Customers
          </h1>
          <p className="text-xs sm:text-[13px] text-slate-500 mt-0.5">
            Manage customer accounts, pricing tiers, credit limits, deposits, debt recovery, and order history.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      {/* Unified KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-gray-200 rounded-2xl divide-y lg:divide-y-0 lg:divide-x divide-gray-100 overflow-hidden shrink-0">
        <div className="p-4">
          <div className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Total Customers
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {animTotalCustomers.toLocaleString('en-GH')}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Active accounts &amp; walk-ins
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Total Receivable
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            {formatCedi(animTotalReceivable)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {kpis.debtorCount} debtor{kpis.debtorCount === 1 ? '' : 's'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Customer Deposits
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {formatCedi(animTotalDeposits)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {kpis.depositCount} account{kpis.depositCount === 1 ? '' : 's'} with deposits
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Lifetime Billed
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatCedi(animTotalBilled)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {kpis.totalOrders} completed order{kpis.totalOrders === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-gray-200 rounded-2xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
            {(
              [
                { id: 'all', label: 'All Tiers' },
                { id: 'retail', label: 'Retail' },
                { id: 'wholesale', label: 'Wholesale' },
                { id: 'fleet', label: 'Fleet' },
                { id: 'distributor', label: 'Distributor' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTierFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                  tierFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
            {(
              [
                { id: 'all', label: 'All Balances' },
                { id: 'debtors', label: 'Debtors' },
                { id: 'deposits', label: 'With Deposits' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setBalanceFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                  balanceFilter === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full lg:w-72 shrink-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, company, TIN..."
            aria-label="Search customers"
            className="w-full h-9 pl-9 pr-3 rounded-xl border border-gray-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-red-400"
          />
        </div>
      </div>

      {/* Customers Directory Table */}
      <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden flex-1 min-h-[280px] flex flex-col">
        <div className="overflow-x-auto flex-1">
          <table className="w-full min-w-[840px] text-left border-collapse text-xs">
            <thead>
              <tr className="bg-gray-50/80 border-b border-gray-200 text-[11px] font-semibold text-slate-500">
                <th className="py-3 pl-4 pr-3">Customer</th>
                <th className="py-3 px-3">Contact &amp; Location</th>
                <th className="py-3 px-3">Tier</th>
                <th className="py-3 px-3 text-right">Orders</th>
                <th className="py-3 px-3 text-right">Lifetime Billed</th>
                <th className="py-3 px-3 text-right">Balance Owed</th>
                <th className="py-3 px-3 text-right">Deposits</th>
                <th className="py-3 pl-3 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 px-4 text-center">
                    <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <div className="text-sm font-semibold text-slate-800">
                      No matching customers found
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 mb-4">
                      {search || tierFilter !== 'all' || balanceFilter !== 'all'
                        ? 'Try adjusting your search or filter selections.'
                        : 'Add your first customer account to track pricing tiers, deposits, and balances.'}
                    </p>
                    <button
                      type="button"
                      onClick={openAddModal}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Customer
                    </button>
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((customer) => {
                  const m = metricsMap.get(customer.id);
                  const owed = m?.netOwed ?? 0;
                  const deps = m?.depositsTotal ?? 0;
                  return (
                    <tr
                      key={customer.id}
                      onClick={() => {
                        setSelectedCustomerId(customer.id);
                        setDrawerTab('invoices');
                      }}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <td className="py-3 pl-4 pr-3">
                        <div className="font-semibold text-slate-900 truncate max-w-[220px]">
                          {customer.name}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[220px]">
                          {customer.company || 'Individual account'}
                          {customer.tin ? ` · TIN: ${customer.tin}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-600">
                        <div className="tabular-nums whitespace-nowrap">
                          {customer.phone || '—'}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate max-w-[160px]">
                          {customer.location || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-slate-700 font-medium">
                        {getTierLabel(customer.tier)}
                        {customer.discountPercent > 0 && (
                          <span className="text-[11px] text-slate-400 ml-1">
                            · {customer.discountPercent}% off
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {m?.orderCount ?? 0}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {formatCedi(m?.totalBilled ?? 0)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          owed > 0.009 ? 'text-amber-700' : 'text-slate-400'
                        }`}
                      >
                        {formatCedi(owed)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          deps > 0.009 ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {formatCedi(deps)}
                      </td>
                      <td
                        className="py-3 pl-3 pr-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCustomerId(customer.id);
                              setDrawerTab('invoices');
                            }}
                            title="View profile & history"
                            className="p-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-slate-600 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(customer)}
                            title="Edit customer"
                            className="p-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-slate-600 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onStartSaleForCustomer(customer.id)}
                            title="Start POS sale for customer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold cursor-pointer"
                          >
                            <ShoppingCart className="w-3 h-3" />
                            <span>Sell</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Customer Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingCustomer ? 'Edit customer' : 'Add customer'}
        >
          <form
            onSubmit={handleSubmitCustomer}
            className="bg-white border border-gray-200 rounded-2xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[92dvh]"
          >
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
              <h2 className="text-base font-bold text-slate-900">
                {editingCustomer ? 'Edit Customer' : 'Add New Customer'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-gray-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 overflow-y-auto text-xs">
              {formError && (
                <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 font-medium">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Full Name *
                  </label>
                  <input
                    autoFocus
                    required
                    minLength={2}
                    maxLength={120}
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Kwame Mensah"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm text-slate-900 focus:outline-none focus:border-red-400"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Company / Fleet Name
                  </label>
                  <input
                    maxLength={120}
                    value={formCompany}
                    onChange={(e) => setFormCompany(e.target.value)}
                    placeholder="e.g. Mensah Haulage Ltd"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm text-slate-900 focus:outline-none focus:border-red-400"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Phone Number
                  </label>
                  <input
                    maxLength={40}
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="e.g. 024 123 4567"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm text-slate-900 focus:outline-none focus:border-red-400"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Location / Town
                  </label>
                  <input
                    maxLength={120}
                    value={formLocation}
                    onChange={(e) => setFormLocation(e.target.value)}
                    placeholder="e.g. Accra, Tema, Kumasi"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm text-slate-900 focus:outline-none focus:border-red-400"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    TIN (Tax ID)
                  </label>
                  <input
                    maxLength={40}
                    value={formTin}
                    onChange={(e) => setFormTin(e.target.value)}
                    placeholder="Optional"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm text-slate-900 font-mono focus:outline-none focus:border-red-400"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Pricing Tier
                  </label>
                  <select
                    value={formTier}
                    onChange={(e) => setFormTier(e.target.value as PricingTier)}
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-red-400"
                  >
                    <option value="retail">Retail</option>
                    <option value="wholesale">Wholesale</option>
                    <option value="fleet">Fleet</option>
                    <option value="distributor">Distributor</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default Discount (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step="0.5"
                    value={formDiscount}
                    onChange={(e) => setFormDiscount(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:border-red-400"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Credit Limit (GH₵)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={formCreditLimit}
                    onChange={(e) => setFormCreditLimit(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:border-red-400"
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-9 px-4 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-slate-700 hover:bg-gray-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-5 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold cursor-pointer"
              >
                {editingCustomer ? 'Save Changes' : 'Create Customer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Customer Detail Drawer */}
      {selectedCustomer && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/40"
          role="dialog"
          aria-modal="true"
          aria-label={`Customer profile for ${selectedCustomer.name}`}
        >
          <div className="flex-1" onClick={() => setSelectedCustomerId(null)} aria-hidden="true" />
          <div className="w-full max-w-xl bg-white h-full border-l border-gray-200 shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-gray-200 flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-slate-900 truncate">
                  {selectedCustomer.name}
                </h2>
                <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>{selectedCustomer.company || 'Individual account'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{getTierLabel(selectedCustomer.tier)} tier</span>
                  {selectedCustomer.phone && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{selectedCustomer.phone}</span>
                    </>
                  )}
                  {selectedCustomer.location && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{selectedCustomer.location}</span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomerId(null)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-gray-100 shrink-0 cursor-pointer"
                aria-label="Close customer profile"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
              {/* Balance Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 border border-gray-200 rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-gray-100 bg-slate-50/60 overflow-hidden">
                <div className="p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Orders
                  </div>
                  <div className="font-mono font-bold text-base tabular-nums text-slate-900 mt-0.5">
                    {selectedMetrics?.orderCount ?? 0}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Billed
                  </div>
                  <div className="font-mono font-bold text-sm tabular-nums text-slate-900 mt-1">
                    {formatCedi(selectedMetrics?.totalBilled ?? 0)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Owed
                  </div>
                  <div className="font-mono font-bold text-sm tabular-nums text-amber-700 mt-1">
                    {formatCedi(selectedMetrics?.netOwed ?? 0)}
                  </div>
                </div>
                <div className="p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                    Deposits
                  </div>
                  <div className="font-mono font-bold text-sm tabular-nums text-emerald-700 mt-1">
                    {formatCedi(selectedMetrics?.depositsTotal ?? 0)}
                  </div>
                </div>
              </div>

              {/* Action Strip */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onStartSaleForCustomer(selectedCustomer.id)}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold cursor-pointer"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  Start POS Sale
                </button>
                <button
                  type="button"
                  onClick={() => openTxModal(selectedCustomer, 'debt_recovery')}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  Record Debt Payment
                </button>
                <button
                  type="button"
                  onClick={() => openTxModal(selectedCustomer, 'deposit')}
                  className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  Record Deposit
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(selectedCustomer)}
                  className="h-9 inline-flex items-center gap-1.5 px-3 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit
                </button>
              </div>

              {/* Drawer Metadata */}
              <div className="text-xs text-slate-500 flex flex-wrap gap-x-4 gap-y-1 border-b border-gray-100 pb-3">
                <span>Credit limit: <strong className="text-slate-800 font-mono">{formatCedi(selectedCustomer.creditLimit)}</strong></span>
                <span>Default discount: <strong className="text-slate-800 font-mono">{selectedCustomer.discountPercent}%</strong></span>
                {selectedCustomer.tin && (
                  <span>TIN: <strong className="text-slate-800 font-mono">{selectedCustomer.tin}</strong></span>
                )}
              </div>

              {/* Drawer Tabs */}
              <div className="flex items-center gap-5 border-b border-gray-200">
                {(
                  [
                    { id: 'invoices', label: `Invoices (${selectedSales.length})` },
                    { id: 'ledger', label: `Payments & Deposits (${selectedTransactions.length})` },
                    { id: 'quotations', label: `Quotations (${selectedQuotes.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDrawerTab(t.id)}
                    className={`pb-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                      drawerTab === t.id
                        ? 'border-slate-900 text-slate-900'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {drawerTab === 'invoices' && (
                <div className="divide-y divide-gray-100">
                  {selectedSales.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">
                      No invoices recorded for this customer yet.
                    </div>
                  ) : (
                    selectedSales.map((sale) => {
                      const due = getSaleBalanceDue(sale);
                      return (
                        <div key={sale.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-slate-900">
                              {sale.invoiceNumber}
                              <span className="font-sans font-normal text-slate-400 ml-2">
                                {sale.status === 'voided' ? 'Voided' : due > 0 ? 'Partial / Credit' : 'Paid'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {formatShortDateTime(sale.recordedAt)} · {sale.items.length} line item(s) · {sale.paymentMethod.toUpperCase()}
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <div className="text-right font-mono tabular-nums">
                              <div className="font-bold text-slate-900">{formatGHS(sale.total)}</div>
                              {due > 0 && (
                                <div className="text-[11px] text-amber-700">Due {formatGHS(due)}</div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => onViewReceipt(sale)}
                              className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 text-slate-600 cursor-pointer"
                              title="View / reprint receipt"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {drawerTab === 'ledger' && (
                <div className="divide-y divide-gray-100">
                  {selectedTransactions.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">
                      No debt recoveries or deposits recorded yet.
                    </div>
                  ) : (
                    selectedTransactions.map((tx) => (
                      <div key={tx.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900">
                            {tx.type === 'debt_recovery' ? 'Debt Recovery' : 'Deposit'} ·{' '}
                            <span className="font-mono text-slate-600">{tx.refNumber}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {formatShortDateTime(tx.recordedAt)} · {tx.paymentMethod.toUpperCase()}
                            {tx.momoProvider ? ` (${tx.momoProvider})` : ''}
                            {tx.invoiceNumber ? ` · Inv ${tx.invoiceNumber}` : ''}
                            {tx.note ? ` · ${tx.note}` : ''}
                          </div>
                        </div>
                        <div
                          className={`font-mono font-bold tabular-nums shrink-0 ${
                            tx.type === 'debt_recovery' ? 'text-emerald-700' : 'text-slate-900'
                          }`}
                        >
                          {formatCedi(tx.amount)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {drawerTab === 'quotations' && (
                <div className="divide-y divide-gray-100">
                  {selectedQuotes.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-400">
                      No quotations created for this customer yet.
                    </div>
                  ) : (
                    selectedQuotes.map((q) => (
                      <div key={q.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-mono font-semibold text-slate-900">
                            {q.quoteNumber}
                            <span className="font-sans font-normal text-slate-500 ml-2 capitalize">
                              {q.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {formatShortDateTime(q.createdAtIso)} · Valid until {q.validUntil}
                          </div>
                        </div>
                        <div className="font-mono font-bold tabular-nums text-slate-900">
                          {formatGHS(q.total)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Record Debt Recovery / Deposit Modal */}
      {txModalOpen && txCustomer && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/50 flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={txType === 'debt_recovery' ? 'Record debt recovery' : 'Record deposit'}
        >
          <form
            onSubmit={handleSubmitTransaction}
            className="bg-white border border-gray-200 rounded-2xl shadow-xl w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {txType === 'debt_recovery' ? 'Record Debt Recovery' : 'Record Customer Deposit'}
                </h2>
                <p className="text-xs text-slate-500">{txCustomer.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setTxModalOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              {txError && (
                <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 font-medium">
                  {txError}
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Amount (GH₵) *
                </label>
                <input
                  autoFocus
                  required
                  type="number"
                  min={0.01}
                  max={50000000}
                  step="0.01"
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-gray-200 font-mono text-base font-semibold tabular-nums text-slate-900 focus:outline-none focus:border-red-400"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Payment Mode
                  </label>
                  <select
                    value={txMethod}
                    onChange={(e) => setTxMethod(e.target.value as 'cash' | 'momo' | 'bank')}
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 bg-white text-xs font-medium text-slate-900"
                  >
                    <option value="cash">Cash</option>
                    <option value="momo">Mobile Money</option>
                    <option value="bank">Bank Transfer</option>
                  </select>
                </div>
                {txMethod === 'momo' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Network
                    </label>
                    <select
                      value={txMomoProvider}
                      onChange={(e) => setTxMomoProvider(e.target.value as MomoProvider)}
                      className="w-full h-10 px-3 rounded-xl border border-gray-200 bg-white text-xs font-medium text-slate-900"
                    >
                      <option value="MTN MoMo">MTN MoMo</option>
                      <option value="Telecel Cash">Telecel Cash</option>
                      <option value="AirtelTigo Money">AirtelTigo Money</option>
                    </select>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Reference #
                  </label>
                  <input
                    maxLength={80}
                    value={txRef}
                    onChange={(e) => setTxRef(e.target.value)}
                    placeholder="MoMo / Slip Ref"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 font-mono text-xs text-slate-900"
                  />
                </div>
                {txType === 'debt_recovery' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Invoice # (optional)
                    </label>
                    <input
                      maxLength={40}
                      value={txInvoice}
                      onChange={(e) => setTxInvoice(e.target.value)}
                      placeholder="e.g. AIS-261222-1001"
                      className="w-full h-10 px-3 rounded-xl border border-gray-200 font-mono text-xs text-slate-900"
                    />
                  </div>
                )}
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Note (optional)
                </label>
                <input
                  maxLength={240}
                  value={txNote}
                  onChange={(e) => setTxNote(e.target.value)}
                  placeholder={txType === 'debt_recovery' ? 'Partial or full settlement note' : 'Advance deposit for parts order'}
                  className="w-full h-10 px-3 rounded-xl border border-gray-200 text-xs text-slate-900"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setTxModalOpen(false)}
                className="h-9 px-4 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`h-9 px-5 rounded-xl text-white text-xs font-semibold cursor-pointer ${
                  txType === 'debt_recovery'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-[#B91C1C] hover:bg-[#991B1B]'
                }`}
              >
                {txType === 'debt_recovery' ? 'Save Recovery' : 'Save Deposit'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
