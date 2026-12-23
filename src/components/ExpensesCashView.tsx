import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock,
  Download,
  Lock,
  Plus,
  Receipt,
  Scale,
  Search,
  SlidersHorizontal,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { formatShortDateTime, generateSafeId } from '../lib/pricing';
import type {
  AppView,
  Customer,
  ExpenseCategory,
  ExpenseEntry,
  ExpenseType,
  Sale,
  Shift,
} from '../types/pos';

interface ExpensesCashViewProps {
  entries: ExpenseEntry[];
  sales: Sale[];
  customers: Customer[];
  shifts: Shift[];
  activeShift: Shift | null;
  branchName: string;
  cashierName: string;
  onAddEntry: (entry: ExpenseEntry) => void;
  onApproveEntry: (id: string) => void;
  onDeleteEntry: (id: string) => void;
  onNavigate: (view: AppView) => void;
  onCloseShift: (shiftId: string, countedCash: number) => void;
  onOpenNewShift: (openingFloat: number) => void;
}

type SubTab = 'all' | 'customer-work' | 'drawer-report' | 'reconciliation';

interface UnifiedTxRow {
  id: string;
  kind: 'sale' | 'expense' | 'cash-in' | 'cash-out';
  dateIso: string;
  amount: number; // positive = inflow, negative = outflow
  paymentMethod: string;
  status: string;
  customerName: string;
  refLabel: string;
  receiptNo: string;
  clientRef: string;
  categoryTag: string;
  purpose: string;
  phone: string;
  branch: string;
  rawExpense?: ExpenseEntry;
}

const CATEGORIES: ExpenseCategory[] = [
  'Fuel & Delivery',
  'Utilities (ECG/Water)',
  'Loading & Handling',
  'Packaging & Supplies',
  'Maintenance & Repairs',
  'Staff Meals & Welfare',
  'Drawer Top-Up',
  'Bank Drop',
  'Other',
];

function fmtCedi(val: number, decimals = 2): string {
  const safe = Number.isFinite(val) ? val : 0;
  return `GH₵${Math.abs(safe).toLocaleString('en-GH', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function fmtCompactDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy}, ${hh}:${min}`;
}

function isSameDay(isoA: string, dateKey: string): boolean {
  if (!isoA) return false;
  return isoA.slice(0, 10) === dateKey;
}

export function ExpensesCashView({
  entries,
  sales,
  customers,
  shifts,
  activeShift,
  branchName,
  cashierName,
  onAddEntry,
  onApproveEntry,
  onDeleteEntry,
  onNavigate,
  onCloseShift,
  onOpenNewShift,
}: ExpensesCashViewProps) {
  const [subTab, setSubTab] = useState<SubTab>('all');
  const [showFilters, setShowFilters] = useState(true);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [payFilter, setPayFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [receiptFilter, setReceiptFilter] = useState('');
  const [clientRefFilter, setClientRefFilter] = useState('');
  const [txIdFilter, setTxIdFilter] = useState('');
  // Applied filter snapshot so APPLY button works just like screenshot
  const [appliedFilters, setAppliedFilters] = useState({
    dateFrom: '',
    dateTo: '',
    payFilter: '',
    statusFilter: '',
    receiptFilter: '',
    clientRefFilter: '',
    txIdFilter: '',
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [closeShiftOpen, setCloseShiftOpen] = useState(false);
  const [startShiftOpen, setStartShiftOpen] = useState(false);
  const [countedCashInput, setCountedCashInput] = useState('');
  const [openingFloatInput, setOpeningFloatInput] = useState('500');

  const [type, setType] = useState<ExpenseType>('expense');
  const [category, setCategory] = useState<ExpenseCategory>('Fuel & Delivery');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentSource, setPaymentSource] = useState<'Cash Drawer' | 'MTN MoMo' | 'Bank Account'>(
    'Cash Drawer'
  );

  const todayKey = new Date().toISOString().slice(0, 10);
  const customerPhoneMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of customers) {
      map.set(c.id, c.phone || '');
    }
    return map;
  }, [customers]);

  // Unified ledger combining sales inflows and expenses/cash movements
  const allRows = useMemo<UnifiedTxRow[]>(() => {
    const saleRows: UnifiedTxRow[] = sales.map((s) => {
      const methodLabel =
        s.paymentMethod === 'momo'
          ? s.momoProvider || 'MTN MoMo'
          : s.paymentMethod === 'bank'
            ? 'Bank Transfer'
            : s.paymentMethod === 'split'
              ? 'Split Tender'
              : 'Cash Tender';
      const itemSummary = s.items.map((it) => `${it.qty}× ${it.name}`).join(', ');
      return {
        id: s.id,
        kind: 'sale',
        dateIso: s.recordedAt,
        amount: s.status === 'voided' ? 0 : s.total,
        paymentMethod: methodLabel,
        status: s.status === 'completed' ? 'Completed' : 'Voided',
        customerName: s.customerName,
        refLabel: `Order Ref: ${s.invoiceNumber}`,
        receiptNo: s.invoiceNumber,
        clientRef: s.momoRef || s.customerTier,
        categoryTag: 'SPARE PART',
        purpose: itemSummary || `Spare parts invoice ${s.invoiceNumber}`,
        phone: customerPhoneMap.get(s.customerId) || '—',
        branch: branchName.toUpperCase(),
      };
    });

    const expRows: UnifiedTxRow[] = entries.map((e) => {
      const isIn = e.type === 'cash-in';
      const methodLabel =
        e.paymentSource === 'Cash Drawer'
          ? 'Cash Tender'
          : e.paymentSource === 'MTN MoMo'
            ? 'MTN MoMo'
            : 'Bank Transfer';
      return {
        id: e.id,
        kind: e.type,
        dateIso: e.recordedAt,
        amount: isIn ? e.amount : -e.amount,
        paymentMethod: methodLabel,
        status: e.status === 'approved' ? 'Completed' : 'Pending',
        customerName: e.recordedBy,
        refLabel: `Category: ${e.category}`,
        receiptNo: e.refNumber,
        clientRef: e.category,
        categoryTag: e.type === 'cash-in' ? 'CASH-IN' : e.type === 'cash-out' ? 'CASH-OUT' : 'MISCELLANEOUS',
        purpose: e.description,
        phone: '—',
        branch: branchName.toUpperCase(),
        rawExpense: e,
      };
    });

    return [...saleRows, ...expRows].sort(
      (a, b) => new Date(b.dateIso).getTime() - new Date(a.dateIso).getTime()
    );
  }, [sales, entries, customerPhoneMap, branchName]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((row) => {
      if (q) {
        const hay = `${row.customerName} ${row.phone} ${row.purpose} ${row.receiptNo} ${row.refLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (appliedFilters.dateFrom && row.dateIso.slice(0, 10) < appliedFilters.dateFrom) {
        return false;
      }
      if (appliedFilters.dateTo && row.dateIso.slice(0, 10) > appliedFilters.dateTo) {
        return false;
      }
      if (appliedFilters.payFilter && row.paymentMethod !== appliedFilters.payFilter) {
        return false;
      }
      if (appliedFilters.statusFilter && row.status !== appliedFilters.statusFilter) {
        return false;
      }
      if (
        appliedFilters.receiptFilter &&
        !row.receiptNo.toLowerCase().includes(appliedFilters.receiptFilter.trim().toLowerCase())
      ) {
        return false;
      }
      if (
        appliedFilters.clientRefFilter &&
        !`${row.clientRef} ${row.customerName}`
          .toLowerCase()
          .includes(appliedFilters.clientRefFilter.trim().toLowerCase())
      ) {
        return false;
      }
      if (
        appliedFilters.txIdFilter &&
        !row.id.toLowerCase().includes(appliedFilters.txIdFilter.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [allRows, search, appliedFilters]);

  const metrics = useMemo(() => {
    const totalInflow = allRows
      .filter((r) => r.amount > 0)
      .reduce((s, r) => s + r.amount, 0);
    const totalOutflow = allRows
      .filter((r) => r.amount < 0)
      .reduce((s, r) => s + Math.abs(r.amount), 0);
    const totalNet = totalInflow - totalOutflow;

    const todayRows = allRows.filter((r) => isSameDay(r.dateIso, todayKey));
    const todayIn = todayRows.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0);
    const todayOut = todayRows
      .filter((r) => r.amount < 0)
      .reduce((s, r) => s + Math.abs(r.amount), 0);

    const todaySales = sales.filter(
      (s) => s.status === 'completed' && isSameDay(s.recordedAt, todayKey)
    );
    const uniqueTodayCustomers = new Set(todaySales.map((s) => s.customerId)).size;
    const todayBilled = todaySales.reduce((s, x) => s + x.total, 0);
    const todayPaid = todaySales.reduce(
      (s, x) => s + Math.max(0, x.cashPaid - x.changeDue) + x.momoPaid + x.bankPaid,
      0
    );
    const todayBalanceDue = Math.max(0, todayBilled - todayPaid);
    const todayItemsCount = todaySales.reduce(
      (s, x) => s + x.items.reduce((a, b) => a + b.qty, 0),
      0
    );

    const filteredInflow = filteredRows
      .filter((r) => r.amount > 0)
      .reduce((s, r) => s + r.amount, 0);
    const filteredOutflow = filteredRows
      .filter((r) => r.amount < 0)
      .reduce((s, r) => s + Math.abs(r.amount), 0);
    const filteredNet = filteredInflow - filteredOutflow;

    const pendingCount = entries.filter((e) => e.status === 'pending').length;

    return {
      totalInflow,
      totalOutflow,
      totalNet,
      todayIn,
      todayOut,
      todayNet: todayIn - todayOut,
      uniqueTodayCustomers,
      todayBilled,
      todayPaid,
      todayBalanceDue,
      todayInvoicesCount: todaySales.length,
      todayItemsCount,
      filteredInflow,
      filteredOutflow,
      filteredNet,
      pendingCount,
    };
  }, [allRows, filteredRows, sales, entries, todayKey]);

  const dailyCustomerBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { name: string; phone: string; invoices: number; items: number; billed: number; paid: number }
    >();
    const daySales = sales.filter(
      (s) => s.status === 'completed' && isSameDay(s.recordedAt, todayKey)
    );
    for (const s of daySales) {
      const existing = map.get(s.customerId) ?? {
        name: s.customerName,
        phone: customerPhoneMap.get(s.customerId) || '—',
        invoices: 0,
        items: 0,
        billed: 0,
        paid: 0,
      };
      existing.invoices += 1;
      existing.items += s.items.reduce((acc, it) => acc + it.qty, 0);
      existing.billed += s.total;
      existing.paid += Math.max(0, s.cashPaid - s.changeDue) + s.momoPaid + s.bankPaid;
      map.set(s.customerId, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.billed - a.billed);
  }, [sales, customerPhoneMap, todayKey]);

  const pendingEntries = useMemo(
    () => entries.filter((e) => e.status === 'pending'),
    [entries]
  );

  const handleApplyFilters = () => {
    setAppliedFilters({
      dateFrom,
      dateTo,
      payFilter,
      statusFilter,
      receiptFilter,
      clientRefFilter,
      txIdFilter,
    });
  };

  const handleResetFilters = () => {
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setPayFilter('');
    setStatusFilter('');
    setReceiptFilter('');
    setClientRefFilter('');
    setTxIdFilter('');
    setAppliedFilters({
      dateFrom: '',
      dateTo: '',
      payFilter: '',
      statusFilter: '',
      receiptFilter: '',
      clientRefFilter: '',
      txIdFilter: '',
    });
  };

  const exportCsv = () => {
    const header = [
      'Date',
      'Amount GHS',
      'Payment Method',
      'Status',
      'Customer / Staff',
      'Receipt #',
      'Category',
      'Purpose',
      'Phone',
      'Branch',
    ];
    const rows = filteredRows.map((r) => [
      fmtCompactDateTime(r.dateIso),
      r.amount.toFixed(2),
      r.paymentMethod,
      r.status,
      `"${r.customerName.replace(/"/g, '""')}"`,
      r.receiptNo,
      r.categoryTag,
      `"${r.purpose.replace(/"/g, '""')}"`,
      r.phone,
      `"${r.branch.replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ais-transactions-${todayKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmitExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseFloat(amount);
    const cleanDesc = description.trim();
    if (cleanDesc.length < 2 || Number.isNaN(num) || num <= 0 || num > 50000000) return;
    const prefix = type === 'expense' ? 'EXP' : 'CSH';
    const yy = String(new Date().getFullYear()).slice(-2);
    const mm = String(new Date().getMonth() + 1).padStart(2, '0');
    const dd = String(new Date().getDate()).padStart(2, '0');
    const seq = String(entries.length + 1).padStart(2, '0');

    onAddEntry({
      id: generateSafeId('exp'),
      refNumber: `${prefix}-${yy}${mm}${dd}-${seq}`,
      type,
      category,
      description: cleanDesc.slice(0, 240),
      amount: num,
      paymentSource,
      status: type === 'expense' && num >= 200 ? 'pending' : 'approved',
      recordedBy: (cashierName || 'Cashier').trim().slice(0, 80),
      recordedAt: new Date().toISOString(),
    });
    setDescription('');
    setAmount('');
    setModalOpen(false);
  };

  const shiftIsOpen = activeShift?.status === 'open';
  const expectedDrawerCash = activeShift
    ? activeShift.openingFloat + activeShift.cashSales
    : 0;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#F8F9FA] overflow-y-auto p-3 sm:p-4 gap-3">
      {/* Top Title + Pill Tabs + Right Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 shrink-0">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-3 w-full xl:w-auto min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight whitespace-nowrap">
            All transactions
          </h1>
          <div className="flex items-center gap-1 bg-white border border-gray-200 rounded-full p-1 w-full sm:w-auto overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'all', label: 'All Transactions', icon: Wallet },
                { id: 'customer-work', label: 'Customer Daily Work', icon: Users },
                { id: 'drawer-report', label: 'Daily Cash Drawer Report', icon: Receipt },
                { id: 'reconciliation', label: 'Cash Reconciliation', icon: Scale },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-red-600 text-white'
                      : 'text-slate-600 hover:bg-gray-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.id === 'reconciliation' && (
                    <span
                      className={`font-mono tabular-nums px-1.5 rounded-full text-[10px] leading-4 ${
                        active ? 'bg-red-800 text-white' : 'bg-gray-200 text-slate-700'
                      }`}
                    >
                      {metrics.pendingCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('customer-work')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-red-700 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            Customer Daily Work
          </button>
          <button
            type="button"
            onClick={() => setSubTab('drawer-report')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
          >
            <Receipt className="w-3.5 h-3.5" />
            Daily Cash Drawer Report
          </button>
          <button
            type="button"
            onClick={() => setSubTab('reconciliation')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50/50 hover:bg-red-50 text-red-700 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
          >
            <Scale className="w-3.5 h-3.5" />
            Cash Reconciliation
          </button>
          {shiftIsOpen && activeShift ? (
            <button
              type="button"
              onClick={() => {
                setCountedCashInput(expectedDrawerCash.toFixed(2));
                setCloseShiftOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Close Shift ({activeShift.shiftCode})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStartShiftOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-600 bg-white hover:bg-red-50 text-red-700 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" />
              Start Shift
            </button>
          )}
          {shiftIsOpen && (
            <button
              type="button"
              disabled
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-gray-100 text-slate-400 text-[11px] font-semibold whitespace-nowrap cursor-not-allowed"
            >
              <Lock className="w-3 h-3" />
              Start Shift (Locked)
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setType('expense');
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Record Expense
          </button>
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3 shrink-0">
        <div className="bg-white border border-gray-200 rounded-xl p-3 sm:p-4 shadow-xs flex flex-col justify-between min-h-[96px] sm:min-h-[104px] min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold tracking-wide uppercase text-slate-500">
              Daily Amount of Money
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 text-[10px] font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-red-600" />
              Today
            </span>
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-slate-900 my-1 truncate">
            {metrics.todayNet < 0 ? '-' : ''}
            {fmtCedi(metrics.todayNet)}
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
            <span className="text-emerald-700 font-semibold">
              +{fmtCedi(metrics.todayIn)} in
            </span>
            <span className="text-red-600 font-semibold">
              -{fmtCedi(metrics.todayOut)} out
            </span>
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-3 sm:p-4 shadow-xs flex flex-col justify-between min-h-[96px] sm:min-h-[104px] min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold tracking-wide uppercase text-slate-500">
              Total Cash Money
            </span>
            <span className="text-[10px] font-semibold tracking-wide uppercase text-red-600">
              All Time
            </span>
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-red-700 my-1 truncate">
            {metrics.totalNet < 0 ? '-' : ''}
            {fmtCedi(metrics.totalNet)}
          </div>
          <div className="text-[11px] text-slate-500">
            Calculated across {allRows.length} transactions
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-3 sm:p-4 shadow-xs flex flex-col justify-between min-h-[96px] sm:min-h-[104px] min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold tracking-wide uppercase text-slate-500">
              Total Received (Inflow)
            </span>
            <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-emerald-700 my-1 truncate">
            +{fmtCedi(metrics.totalInflow)}
          </div>
          <div className="text-[11px] text-slate-500">
            Customer order payments &amp; cash-in collected
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-3 sm:p-4 shadow-xs flex flex-col justify-between min-h-[96px] sm:min-h-[104px] min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold tracking-wide uppercase text-slate-500">
              Total Expenses (Outflow)
            </span>
            <ArrowUpRight className="w-4 h-4 text-red-600" />
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-red-600 my-1 truncate">
            -{fmtCedi(metrics.totalOutflow)}
          </div>
          <div className="text-[11px] text-slate-500">
            Operational cash disbursements
          </div>
        </div>
      </div>

      {/* Customer Daily Work & Amount Breakdown Banner */}
      <div className="bg-white border-2 border-red-200 rounded-xl p-4 space-y-3 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
              <Users className="w-4.5 h-4.5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-900">
                  Customer Daily Work &amp; Amount Breakdown ({todayKey})
                </span>
                <span className="px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 text-[10px] font-semibold">
                  {metrics.uniqueTodayCustomers} Customers Served
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Detailed summary of every spare part, quantity, and amount charged per customer for the day
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('admin')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <span>Open Full Customer Ledger</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="bg-white border border-gray-200 rounded-lg px-3.5 py-2.5">
            <div className="text-[10px] font-semibold tracking-wide uppercase text-slate-500">
              Total Work Billed
            </div>
            <div className="font-mono text-sm font-bold tabular-nums text-slate-900 mt-0.5">
              {fmtCedi(metrics.todayBilled)}
            </div>
          </div>
          <div className="bg-white border border-gray-200 rounded-lg px-3.5 py-2.5">
            <div className="text-[10px] font-semibold tracking-wide uppercase text-emerald-700">
              Amount Paid Today
            </div>
            <div className="font-mono text-sm font-bold tabular-nums text-emerald-700 mt-0.5">
              +{fmtCedi(metrics.todayPaid)}
            </div>
          </div>
          <div className="bg-white border border-gray-200 rounded-lg px-3.5 py-2.5">
            <div className="text-[10px] font-semibold tracking-wide uppercase text-red-700">
              Balance Due
            </div>
            <div className="font-mono text-sm font-bold tabular-nums text-slate-900 mt-0.5">
              {fmtCedi(metrics.todayBalanceDue)}
            </div>
          </div>
          <div className="bg-white border border-gray-200 rounded-lg px-3.5 py-2.5">
            <div className="text-[10px] font-semibold tracking-wide uppercase text-slate-500">
              Invoices &amp; Items
            </div>
            <div className="text-sm font-bold tabular-nums text-slate-900 mt-0.5">
              {metrics.todayInvoicesCount} invoices ({metrics.todayItemsCount} items)
            </div>
          </div>
        </div>
      </div>

      {/* Sub-tab views */}
      {subTab === 'all' && (
        <>
          {/* Search + Toggle Filter */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative w-full sm:w-80">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search for payee or phone number"
                className="w-full pl-3.5 pr-9 py-2 bg-white border border-gray-300 rounded-lg text-xs text-slate-900"
              />
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border-2 border-red-600 bg-white hover:bg-red-50 text-red-700 text-[11px] font-bold tracking-wide uppercase cursor-pointer"
            >
              <span>{showFilters ? 'Hide Filter' : 'Show Filter'}</span>
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Expandable Filter Panel */}
          {showFilters && (
            <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3 shrink-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Date from
                  </label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Date to
                  </label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Payment method
                  </label>
                  <select
                    value={payFilter}
                    onChange={(e) => setPayFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
                  >
                    <option value="">Choose</option>
                    <option value="Cash Tender">Cash Tender</option>
                    <option value="MTN MoMo">MTN MoMo</option>
                    <option value="Telecel Cash">Telecel Cash</option>
                    <option value="AirtelTigo Money">AirtelTigo Money</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Split Tender">Split Tender</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Status
                  </label>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
                  >
                    <option value="">Choose</option>
                    <option value="Completed">Completed</option>
                    <option value="Pending">Pending</option>
                    <option value="Voided">Voided</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Receipt #
                  </label>
                  <input
                    type="text"
                    value={receiptFilter}
                    onChange={(e) => setReceiptFilter(e.target.value)}
                    placeholder="Receipt Number"
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Client reference
                  </label>
                  <input
                    type="text"
                    value={clientRefFilter}
                    onChange={(e) => setClientRefFilter(e.target.value)}
                    placeholder="Enter a Client reference"
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="w-full sm:w-56 text-xs">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Transaction ID
                  </label>
                  <input
                    type="text"
                    value={txIdFilter}
                    onChange={(e) => setTxIdFilter(e.target.value)}
                    placeholder="Enter a Transaction ID"
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="px-3.5 py-2 rounded-lg border border-red-600 bg-white hover:bg-red-50 text-red-700 text-[11px] font-bold tracking-wide uppercase cursor-pointer"
                  >
                    Reset Filters
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyFilters}
                    className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold tracking-wide uppercase cursor-pointer"
                  >
                    Apply
                  </button>
                  <button
                    type="button"
                    onClick={exportCsv}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-800 hover:bg-red-900 text-white text-[11px] font-bold tracking-wide uppercase cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Request Report
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Summary Strip Bar */}
          <div className="bg-red-50/40 border border-red-200 rounded-lg px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-800">
                Total Amount (All Transactions):
              </span>
              <span className="font-mono font-bold tabular-nums text-red-700">
                {metrics.filteredNet < 0 ? '-' : ''}
                {fmtCedi(metrics.filteredNet)}
              </span>
              <span className="text-slate-500">({filteredRows.length} total results)</span>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px] font-semibold tabular-nums">
              <span className="text-emerald-700">Inflow: +{fmtCedi(metrics.filteredInflow)}</span>
              <span className="text-red-600">Outflow: {fmtCedi(metrics.filteredOutflow)}</span>
            </div>
          </div>

          {/* Unified High-Density Transactions Table */}
          <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shrink-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left border-collapse text-xs">
                <thead className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="py-3 pl-4 pr-2 whitespace-nowrap">Date</th>
                    <th className="py-3 px-2 text-right whitespace-nowrap">Amount</th>
                    <th className="py-3 px-2 text-center whitespace-nowrap">Payment method</th>
                    <th className="py-3 px-2 text-center whitespace-nowrap">Status</th>
                    <th className="py-3 px-2">Customer</th>
                    <th className="py-3 px-2">Parts Rendered / Purpose</th>
                    <th className="py-3 px-2 whitespace-nowrap">Phone number</th>
                    <th className="py-3 px-2 whitespace-nowrap">Branch</th>
                    <th className="py-3 pl-2 pr-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-500">
                        No transactions match your current filter criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => {
                      const isPositive = row.amount > 0;
                      const isZero = row.amount === 0;
                      return (
                        <tr key={`${row.kind}-${row.id}`} className="hover:bg-red-50/20">
                          <td className="py-3 pl-4 pr-2 font-mono text-[11px] text-slate-600 whitespace-nowrap tabular-nums">
                            {fmtCompactDateTime(row.dateIso)}
                          </td>
                          <td
                            className={`py-3 px-2 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                              isZero
                                ? 'text-slate-400'
                                : isPositive
                                  ? 'text-slate-900'
                                  : 'text-red-600'
                            }`}
                          >
                            {isZero
                              ? fmtCedi(0)
                              : isPositive
                                ? `+${fmtCedi(row.amount)}`
                                : `-${fmtCedi(row.amount)}`}
                          </td>
                          <td className="py-3 px-2 text-center whitespace-nowrap">
                            <span className="inline-block px-2.5 py-0.5 rounded-full border border-amber-200 bg-amber-50/70 text-amber-800 text-[10px] font-semibold">
                              {row.paymentMethod}
                            </span>
                          </td>
                          <td className="py-3 px-2 text-center whitespace-nowrap">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full border text-[10px] font-semibold ${
                                row.status === 'Completed'
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                  : row.status === 'Pending'
                                    ? 'bg-amber-50 border-amber-200 text-amber-700'
                                    : 'bg-red-50 border-red-200 text-red-700'
                              }`}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td className="py-3 px-2">
                            <div className="font-semibold text-slate-900">{row.customerName}</div>
                            <div className="text-[10px] text-slate-500 font-mono">{row.refLabel}</div>
                          </td>
                          <td className="py-3 px-2 max-w-[320px]">
                            <div className="flex items-start gap-2">
                              <span
                                className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide border ${
                                  row.kind === 'sale'
                                    ? 'bg-red-50 border-red-200 text-red-700'
                                    : row.kind === 'cash-in'
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                      : 'bg-rose-50 border-rose-200 text-rose-700'
                                }`}
                              >
                                {row.categoryTag}
                              </span>
                              <span className="text-slate-700 line-clamp-2">{row.purpose}</span>
                            </div>
                          </td>
                          <td className="py-3 px-2 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                            {row.phone}
                          </td>
                          <td className="py-3 px-2 text-[10px] font-semibold text-slate-600 uppercase whitespace-nowrap">
                            {row.branch}
                          </td>
                          <td className="py-3 pl-2 pr-4 text-right whitespace-nowrap">
                            {row.rawExpense ? (
                              <div className="inline-flex items-center gap-1">
                                {row.rawExpense.status === 'pending' && (
                                  <button
                                    type="button"
                                    onClick={() => onApproveEntry(row.rawExpense!.id)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[10px] font-semibold cursor-pointer"
                                  >
                                    <Check className="w-3 h-3" />
                                    Approve
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onDeleteEntry(row.rawExpense!.id)}
                                  className="p-1 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                                  aria-label={`Delete ${row.receiptNo}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-300">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {subTab === 'customer-work' && (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shrink-0">
          <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900">
              Today&apos;s Customer Purchases &amp; Balances ({todayKey})
            </span>
            <span className="text-[11px] text-slate-500">
              {dailyCustomerBreakdown.length} active customers
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left border-collapse text-xs">
              <thead className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="py-2.5 pl-4 pr-2">Customer</th>
                  <th className="py-2.5 px-2">Phone</th>
                  <th className="py-2.5 px-2 text-center">Invoices</th>
                  <th className="py-2.5 px-2 text-center">Items</th>
                  <th className="py-2.5 px-2 text-right">Billed (GH₵)</th>
                  <th className="py-2.5 px-2 text-right">Paid (GH₵)</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">Balance Due (GH₵)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {dailyCustomerBreakdown.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      No customer sales recorded yet for {todayKey}.
                    </td>
                  </tr>
                ) : (
                  dailyCustomerBreakdown.map((c) => {
                    const due = Math.max(0, c.billed - c.paid);
                    return (
                      <tr key={c.name} className="hover:bg-red-50/20">
                        <td className="py-2.5 pl-4 pr-2 font-semibold text-slate-900">{c.name}</td>
                        <td className="py-2.5 px-2 font-mono text-slate-600">{c.phone}</td>
                        <td className="py-2.5 px-2 text-center font-mono tabular-nums">{c.invoices}</td>
                        <td className="py-2.5 px-2 text-center font-mono tabular-nums">{c.items}</td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums">
                          {fmtCedi(c.billed)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                          {fmtCedi(c.paid)}
                        </td>
                        <td
                          className={`py-2.5 pl-2 pr-4 text-right font-mono font-bold tabular-nums ${
                            due > 0 ? 'text-red-600' : 'text-slate-400'
                          }`}
                        >
                          {fmtCedi(due)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'drawer-report' && (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shrink-0">
          <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900">
              Shift &amp; Cash Drawer Summary History
            </span>
            <button
              type="button"
              onClick={() => onNavigate('shift-report')}
              className="text-xs font-semibold text-red-700 hover:underline cursor-pointer"
            >
              Open Full Daily Report →
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left border-collapse text-xs">
              <thead className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="py-2.5 pl-4 pr-2">Shift Code</th>
                  <th className="py-2.5 px-2">Cashier</th>
                  <th className="py-2.5 px-2 text-right">Opening Float</th>
                  <th className="py-2.5 px-2 text-right">Cash Sales</th>
                  <th className="py-2.5 px-2 text-right">MoMo + Bank</th>
                  <th className="py-2.5 px-2 text-right">Total Sales</th>
                  <th className="py-2.5 px-2 text-center">Status</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">Opened</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shifts.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      No shifts recorded yet.
                    </td>
                  </tr>
                ) : (
                  shifts.map((sh) => (
                    <tr key={sh.id} className="hover:bg-red-50/20">
                      <td className="py-2.5 pl-4 pr-2 font-mono font-bold text-slate-900">
                        {sh.shiftCode}
                      </td>
                      <td className="py-2.5 px-2 text-slate-700">{sh.cashierName}</td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                        {fmtCedi(sh.openingFloat)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                        {fmtCedi(sh.cashSales)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                        {fmtCedi(sh.momoSales + sh.telecelSales + sh.airtelTigoSales + sh.bankSales)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {fmtCedi(sh.totalSales)}
                      </td>
                      <td className="py-2.5 px-2 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${
                            sh.status === 'open'
                              ? 'bg-red-50 border-red-200 text-red-700'
                              : 'bg-gray-100 border-gray-200 text-slate-600'
                          }`}
                        >
                          {sh.status === 'open' ? 'Open' : 'Closed'}
                        </span>
                      </td>
                      <td className="py-2.5 pl-2 pr-4 text-right font-mono text-[11px] text-slate-500">
                        {formatShortDateTime(sh.openedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'reconciliation' && (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden shrink-0">
          <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900">
              Pending Expense Approvals &amp; Cash Reconciliation Queue
            </span>
            <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-semibold">
              {pendingEntries.length} pending
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left border-collapse text-xs">
              <thead className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="py-2.5 pl-4 pr-2">Ref #</th>
                  <th className="py-2.5 px-2">Category</th>
                  <th className="py-2.5 px-2">Description</th>
                  <th className="py-2.5 px-2">Source</th>
                  <th className="py-2.5 px-2 text-right">Amount</th>
                  <th className="py-2.5 px-2">Recorded By</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {pendingEntries.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      All cash movements and expenses are reconciled.
                    </td>
                  </tr>
                ) : (
                  pendingEntries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-red-50/20">
                      <td className="py-2.5 pl-4 pr-2 font-mono font-bold text-slate-900">
                        {entry.refNumber}
                      </td>
                      <td className="py-2.5 px-2 text-slate-700">{entry.category}</td>
                      <td className="py-2.5 px-2 text-slate-600">{entry.description}</td>
                      <td className="py-2.5 px-2 text-slate-600">{entry.paymentSource}</td>
                      <td className="py-2.5 px-2 text-right font-mono font-bold text-red-600 tabular-nums">
                        -{fmtCedi(entry.amount)}
                      </td>
                      <td className="py-2.5 px-2 text-slate-700">{entry.recordedBy}</td>
                      <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onApproveEntry(entry.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEntry(entry.id)}
                            className="px-2 py-1 rounded border border-gray-300 text-slate-600 hover:text-red-700 text-[11px] cursor-pointer"
                          >
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Record Expense Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-2.5 sm:p-4">
          <form
            onSubmit={handleSubmitExpense}
            className="bg-white border border-gray-200 rounded-xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[92dvh]"
          >
            <div className="bg-white border-b border-gray-200 text-slate-900 px-4 py-3 flex items-center justify-between shrink-0">
              <h2 className="text-sm font-bold">Record Expense / Cash Movement</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-1.5">
                {(['expense', 'cash-in', 'cash-out'] as ExpenseType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setType(t)}
                    className={`py-2 rounded-lg border font-semibold capitalize cursor-pointer ${
                      type === t
                        ? 'bg-red-50 border-red-400 text-red-700'
                        : 'bg-white border-gray-300 text-slate-700 hover:bg-gray-50'
                    }`}
                  >
                    {t === 'cash-in' ? 'Cash-In' : t === 'cash-out' ? 'Cash-Out' : 'Expense'}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Payment Source</label>
                  <select
                    value={paymentSource}
                    onChange={(e) =>
                      setPaymentSource(
                        e.target.value as 'Cash Drawer' | 'MTN MoMo' | 'Bank Account'
                      )
                    }
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
                  >
                    <option value="Cash Drawer">Cash Drawer</option>
                    <option value="MTN MoMo">MTN MoMo</option>
                    <option value="Bank Account">Bank Account</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Amount (GH₵) *</label>
                <input
                  type="number"
                  min={0.01}
                  max={50000000}
                  step="0.01"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Description *</label>
                <textarea
                  rows={2}
                  required
                  minLength={2}
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Purpose, recipient, or voucher reference..."
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg border border-gray-300 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Entry
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Close Shift Modal */}
      {closeShiftOpen && activeShift && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const num = parseFloat(countedCashInput);
              if (Number.isNaN(num) || num < 0) return;
              onCloseShift(activeShift.id, num);
              setCloseShiftOpen(false);
            }}
            className="bg-white border border-gray-200 rounded-xl shadow-xl w-full max-w-sm overflow-hidden"
          >
            <div className="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Close Shift · {activeShift.shiftCode}
              </h2>
              <button
                type="button"
                onClick={() => setCloseShiftOpen(false)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex justify-between items-center">
                <span className="text-red-800 font-medium">Expected Drawer Cash</span>
                <span className="font-mono font-bold text-red-900 tabular-nums">
                  {fmtCedi(expectedDrawerCash)}
                </span>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Counted Physical Cash (GH₵) *
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={countedCashInput}
                  onChange={(e) => setCountedCashInput(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-sm"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCloseShiftOpen(false)}
                className="px-3.5 py-1.5 rounded-lg border border-gray-300 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Close Shift
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Start Shift Modal */}
      {startShiftOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const num = parseFloat(openingFloatInput);
              if (Number.isNaN(num) || num < 0) return;
              onOpenNewShift(num);
              setStartShiftOpen(false);
            }}
            className="bg-white border border-gray-200 rounded-xl shadow-xl w-full max-w-sm overflow-hidden"
          >
            <div className="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Start New Shift</h2>
              <button
                type="button"
                onClick={() => setStartShiftOpen(false)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Opening Cash Float (GH₵) *
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={openingFloatInput}
                  onChange={(e) => setOpeningFloatInput(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-sm"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStartShiftOpen(false)}
                className="px-3.5 py-1.5 rounded-lg border border-gray-300 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Open Shift
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
