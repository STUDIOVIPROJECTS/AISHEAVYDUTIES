import { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Lock,
  MessageSquare,
  Play,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { formatGHS, formatShortDateTime, formatShortTime, round2 } from '../lib/pricing';
import type {
  AppView,
  AuditEntry,
  CustomerTransaction,
  ExpenseEntry,
  Quotation,
  Sale,
  Shift,
  SparePart,
} from '../types/pos';

interface DailyShiftReportViewProps {
  shifts: Shift[];
  activeShift: Shift | null;
  sales: Sale[];
  products: SparePart[];
  expenses: ExpenseEntry[];
  quotations: Quotation[];
  customerTransactions: CustomerTransaction[];
  auditLogs: AuditEntry[];
  branchName: string;
  onCloseShift: (shiftId: string, countedCash: number) => void;
  onOpenNewShift: (openingFloat: number) => void;
  onViewReceipt: (sale: Sale) => void;
  onNavigate?: (view: AppView) => void;
}

type ReportTab =
  | 'full'
  | 'payments'
  | 'categories'
  | 'debtors'
  | 'recovery'
  | 'deposits'
  | 'expenses';

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isoToLocalDateKey(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return toLocalDateKey(d);
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  return toLocalDateKey(dt);
}

function formatHeaderDate(dateKey: string, todayKey: string, yesterdayKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const formatted = dt.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  if (dateKey === todayKey) return `${formatted} · Today`;
  if (dateKey === yesterdayKey) return `${formatted} · Yesterday`;
  return formatted;
}

function formatCedi(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return `GH₵ ${safe.toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getSalePaid(sale: Sale): number {
  if (typeof sale.amountPaid === 'number' && Number.isFinite(sale.amountPaid)) {
    return Math.max(0, round2(sale.amountPaid));
  }
  const tenderedNet = round2(
    Math.max(0, sale.cashPaid - sale.changeDue) + sale.momoPaid + sale.bankPaid
  );
  return tenderedNet > 0 ? Math.min(sale.total, tenderedNet) : sale.total;
}

function getSaleBalanceDue(sale: Sale): number {
  if (sale.status === 'voided') return 0;
  if (typeof sale.balanceDue === 'number' && Number.isFinite(sale.balanceDue)) {
    return Math.max(0, round2(sale.balanceDue));
  }
  return Math.max(0, round2(sale.total - getSalePaid(sale)));
}

function csvCell(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function DailyShiftReportView({
  shifts,
  activeShift,
  sales,
  products,
  expenses,
  quotations,
  customerTransactions,
  auditLogs,
  branchName,
  onCloseShift,
  onOpenNewShift,
  onViewReceipt,
  onNavigate,
}: DailyShiftReportViewProps) {
  const todayKey = toLocalDateKey(new Date());
  const yesterdayKey = shiftDateKey(todayKey, -1);

  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [activeTab, setActiveTab] = useState<ReportTab>('full');
  const [filterQuery, setFilterQuery] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Shift drawer controls
  const [selectedShiftId, setSelectedShiftId] = useState<string>(
    activeShift?.id ?? shifts[0]?.id ?? ''
  );
  const [countedCashInput, setCountedCashInput] = useState('');
  const [newFloatInput, setNewFloatInput] = useState('1500');

  // WhatsApp modal
  const [whatsappOpen, setWhatsappOpen] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);

  const productCategoryMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      map.set(p.id, p.category || 'Spare Parts');
    }
    return map;
  }, [products]);

  const needle = filterQuery.trim().toLowerCase();

  // Filter records strictly for the selected calendar date
  const daySalesAll = useMemo(
    () => sales.filter((s) => isoToLocalDateKey(s.recordedAt) === selectedDate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sales, selectedDate, refreshTick]
  );

  const daySales = useMemo(() => {
    if (!needle) return daySalesAll;
    return daySalesAll.filter(
      (s) =>
        s.customerName.toLowerCase().includes(needle) ||
        s.invoiceNumber.toLowerCase().includes(needle) ||
        s.paymentMethod.toLowerCase().includes(needle) ||
        s.items.some((it) => {
          const cat = productCategoryMap.get(it.productId) ?? 'Service';
          return (
            it.name.toLowerCase().includes(needle) ||
            it.sku.toLowerCase().includes(needle) ||
            cat.toLowerCase().includes(needle)
          );
        })
    );
  }, [daySalesAll, needle, productCategoryMap]);

  const completedDaySales = useMemo(
    () => daySales.filter((s) => s.status === 'completed'),
    [daySales]
  );

  const dayExpenses = useMemo(() => {
    return expenses
      .filter((e) => isoToLocalDateKey(e.recordedAt) === selectedDate)
      .filter((e) =>
        !needle
          ? true
          : e.category.toLowerCase().includes(needle) ||
            e.description.toLowerCase().includes(needle) ||
            e.refNumber.toLowerCase().includes(needle) ||
            e.recordedBy.toLowerCase().includes(needle)
      );
  }, [expenses, selectedDate, needle]);

  const dayCustomerTx = useMemo(() => {
    return customerTransactions
      .filter((t) => isoToLocalDateKey(t.recordedAt) === selectedDate)
      .filter((t) =>
        !needle
          ? true
          : t.customerName.toLowerCase().includes(needle) ||
            t.refNumber.toLowerCase().includes(needle) ||
            (t.invoiceNumber ?? '').toLowerCase().includes(needle) ||
            t.note.toLowerCase().includes(needle)
      );
  }, [customerTransactions, selectedDate, needle]);

  const dayRecoveries = useMemo(
    () => dayCustomerTx.filter((t) => t.type === 'debt_recovery'),
    [dayCustomerTx]
  );

  const dayDeposits = useMemo(
    () => dayCustomerTx.filter((t) => t.type === 'deposit'),
    [dayCustomerTx]
  );

  const dayDebtors = useMemo(
    () => completedDaySales.filter((s) => getSaleBalanceDue(s) > 0.009),
    [completedDaySales]
  );

  const dayQuotations = useMemo(() => {
    return quotations
      .filter((q) => isoToLocalDateKey(q.createdAtIso) === selectedDate)
      .filter((q) =>
        !needle
          ? true
          : q.customerName.toLowerCase().includes(needle) ||
            q.quoteNumber.toLowerCase().includes(needle)
      );
  }, [quotations, selectedDate, needle]);

  const dayAudits = useMemo(() => {
    return auditLogs
      .filter((a) => isoToLocalDateKey(a.timestamp) === selectedDate)
      .filter((a) =>
        !needle
          ? true
          : a.action.toLowerCase().includes(needle) ||
            a.details.toLowerCase().includes(needle) ||
            a.actor.toLowerCase().includes(needle) ||
            a.module.toLowerCase().includes(needle)
      );
  }, [auditLogs, selectedDate, needle]);

  // Works / Items by Category
  const categoryBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { category: string; qty: number; orders: Set<string>; total: number; items: string[] }
    >();
    for (const s of completedDaySales) {
      for (const it of s.items) {
        const cat =
          it.batchNumber === 'SERVICE'
            ? 'Workshop Services'
            : productCategoryMap.get(it.productId) ?? 'Spare Parts';
        if (
          needle &&
          !cat.toLowerCase().includes(needle) &&
          !it.name.toLowerCase().includes(needle) &&
          !s.customerName.toLowerCase().includes(needle) &&
          !s.invoiceNumber.toLowerCase().includes(needle)
        ) {
          continue;
        }
        const curr = map.get(cat) ?? {
          category: cat,
          qty: 0,
          orders: new Set<string>(),
          total: 0,
          items: [],
        };
        curr.qty += it.qty;
        curr.orders.add(s.id);
        curr.total = round2(curr.total + it.lineTotal);
        if (!curr.items.includes(it.name) && curr.items.length < 4) {
          curr.items.push(it.name);
        }
        map.set(cat, curr);
      }
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [completedDaySales, productCategoryMap, needle]);

  // Payment Modes Breakdown (Sales tenders + Debt Recoveries + Deposits)
  const paymentSummary = useMemo(() => {
    const buckets: Record<
      string,
      { label: string; fromSales: number; fromRecovery: number; fromDeposits: number; count: number }
    > = {
      cash: { label: 'Cash', fromSales: 0, fromRecovery: 0, fromDeposits: 0, count: 0 },
      mtn: { label: 'MTN MoMo', fromSales: 0, fromRecovery: 0, fromDeposits: 0, count: 0 },
      telecel: { label: 'Telecel Cash', fromSales: 0, fromRecovery: 0, fromDeposits: 0, count: 0 },
      airtel: { label: 'AirtelTigo Money', fromSales: 0, fromRecovery: 0, fromDeposits: 0, count: 0 },
      bank: { label: 'Bank Transfer', fromSales: 0, fromRecovery: 0, fromDeposits: 0, count: 0 },
    };

    const tenderReceipts: Array<{
      id: string;
      time: string;
      ref: string;
      source: string;
      party: string;
      mode: string;
      amount: number;
    }> = [];

    for (const s of completedDaySales) {
      const netCash = round2(Math.max(0, s.cashPaid - s.changeDue));
      if (netCash > 0) {
        buckets.cash.fromSales = round2(buckets.cash.fromSales + netCash);
        buckets.cash.count += 1;
        tenderReceipts.push({
          id: `${s.id}-cash`,
          time: s.recordedAt,
          ref: s.invoiceNumber,
          source: 'Sale',
          party: s.customerName,
          mode: 'Cash',
          amount: netCash,
        });
      }
      if (s.momoPaid > 0) {
        const key =
          s.momoProvider === 'Telecel Cash'
            ? 'telecel'
            : s.momoProvider === 'AirtelTigo Money'
              ? 'airtel'
              : 'mtn';
        buckets[key].fromSales = round2(buckets[key].fromSales + s.momoPaid);
        buckets[key].count += 1;
        tenderReceipts.push({
          id: `${s.id}-momo`,
          time: s.recordedAt,
          ref: s.momoRef || s.invoiceNumber,
          source: 'Sale',
          party: s.customerName,
          mode: s.momoProvider || 'MTN MoMo',
          amount: s.momoPaid,
        });
      }
      if (s.bankPaid > 0) {
        buckets.bank.fromSales = round2(buckets.bank.fromSales + s.bankPaid);
        buckets.bank.count += 1;
        tenderReceipts.push({
          id: `${s.id}-bank`,
          time: s.recordedAt,
          ref: s.momoRef || s.invoiceNumber,
          source: 'Sale',
          party: s.customerName,
          mode: 'Bank Transfer',
          amount: s.bankPaid,
        });
      }
    }

    for (const tx of dayCustomerTx) {
      const key =
        tx.paymentMethod === 'cash'
          ? 'cash'
          : tx.paymentMethod === 'bank'
            ? 'bank'
            : tx.momoProvider === 'Telecel Cash'
              ? 'telecel'
              : tx.momoProvider === 'AirtelTigo Money'
                ? 'airtel'
                : 'mtn';
      if (tx.type === 'debt_recovery') {
        buckets[key].fromRecovery = round2(buckets[key].fromRecovery + tx.amount);
      } else {
        buckets[key].fromDeposits = round2(buckets[key].fromDeposits + tx.amount);
      }
      buckets[key].count += 1;
      tenderReceipts.push({
        id: tx.id,
        time: tx.recordedAt,
        ref: tx.reference || tx.refNumber,
        source: tx.type === 'debt_recovery' ? 'Debt Recovery' : 'Deposit',
        party: tx.customerName,
        mode: buckets[key].label,
        amount: tx.amount,
      });
    }

    const rows = Object.entries(buckets).map(([key, b]) => ({
      key,
      ...b,
      total: round2(b.fromSales + b.fromRecovery + b.fromDeposits),
    }));

    return {
      rows,
      activeCount: rows.filter((r) => r.total > 0).length,
      tenderReceipts: tenderReceipts.sort((a, b) => (a.time < b.time ? 1 : -1)),
    };
  }, [completedDaySales, dayCustomerTx]);

  // Unified KPI Summary Metrics
  const kpis = useMemo(() => {
    const worksBilled = completedDaySales.reduce((acc, s) => acc + s.total, 0);
    const totalWorks = completedDaySales.reduce(
      (acc, s) => acc + s.items.reduce((q, it) => q + it.qty, 0),
      0
    );
    const salesPaid = completedDaySales.reduce((acc, s) => acc + getSalePaid(s), 0);
    const debtorsAmount = dayDebtors.reduce((acc, s) => acc + getSaleBalanceDue(s), 0);
    const recoveryAmount = dayRecoveries.reduce((acc, t) => acc + t.amount, 0);
    const depositsAmount = dayDeposits.reduce((acc, t) => acc + t.amount, 0);
    const moneyReceived = round2(salesPaid + recoveryAmount + depositsAmount);
    const totalExpenses = dayExpenses
      .filter((e) => e.type === 'expense' || e.type === 'cash-out')
      .reduce((acc, e) => acc + e.amount, 0);
    const netCashFlow = round2(moneyReceived - totalExpenses);
    const tenderReceiptCount = paymentSummary.tenderReceipts.length;

    return {
      worksBilled: round2(worksBilled),
      totalWorks,
      ordersCount: completedDaySales.length,
      moneyReceived,
      tenderReceiptCount,
      debtorsAmount: round2(debtorsAmount),
      debtorsCount: dayDebtors.length,
      recoveryAmount: round2(recoveryAmount),
      recoveryCount: dayRecoveries.length,
      depositsAmount: round2(depositsAmount),
      depositsCount: dayDeposits.length,
      totalExpenses: round2(totalExpenses),
      expensesCount: dayExpenses.filter((e) => e.type === 'expense' || e.type === 'cash-out').length,
      netCashFlow,
    };
  }, [completedDaySales, dayDebtors, dayRecoveries, dayDeposits, dayExpenses, paymentSummary.tenderReceipts.length]);

  // Combined chronological activity feed for the selected day
  const dayActivities = useMemo(() => {
    const list: Array<{
      id: string;
      time: string;
      category: string;
      description: string;
      actor: string;
      amountLabel: string;
      tone: 'neutral' | 'positive' | 'negative' | 'warning';
    }> = [];

    for (const s of daySales) {
      list.push({
        id: `act-s-${s.id}`,
        time: s.recordedAt,
        category: s.status === 'voided' ? 'Voided Sale' : 'Sale',
        description: `${s.invoiceNumber} — ${s.customerName} (${s.items.length} item${s.items.length === 1 ? '' : 's'}, ${s.paymentMethod.toUpperCase()})`,
        actor: s.cashierName,
        amountLabel: formatCedi(s.total),
        tone: s.status === 'voided' ? 'negative' : 'positive',
      });
    }
    for (const t of dayCustomerTx) {
      list.push({
        id: `act-t-${t.id}`,
        time: t.recordedAt,
        category: t.type === 'debt_recovery' ? 'Debt Recovery' : 'Deposit',
        description: `${t.refNumber} — ${t.customerName} (${t.paymentMethod.toUpperCase()})`,
        actor: t.recordedBy,
        amountLabel: formatCedi(t.amount),
        tone: 'positive',
      });
    }
    for (const e of dayExpenses) {
      list.push({
        id: `act-e-${e.id}`,
        time: e.recordedAt,
        category: e.type === 'cash-in' ? 'Cash-In' : 'Expense',
        description: `${e.refNumber} — ${e.category}: ${e.description}`,
        actor: e.recordedBy,
        amountLabel: e.type === 'cash-in' ? `+${formatCedi(e.amount)}` : `−${formatCedi(e.amount)}`,
        tone: e.type === 'cash-in' ? 'positive' : 'negative',
      });
    }
    for (const q of dayQuotations) {
      list.push({
        id: `act-q-${q.id}`,
        time: q.createdAtIso,
        category: 'Quotation',
        description: `${q.quoteNumber} — ${q.customerName} (${q.status})`,
        actor: q.createdBy,
        amountLabel: formatCedi(q.total),
        tone: 'neutral',
      });
    }
    for (const a of dayAudits) {
      if (a.module === 'POS' && a.action === 'Sale Completed') continue;
      if (a.module === 'Expenses') continue;
      list.push({
        id: `act-a-${a.id}`,
        time: a.timestamp,
        category: a.module,
        description: `${a.action}: ${a.details}`,
        actor: a.actor,
        amountLabel: '—',
        tone: a.severity === 'critical' ? 'negative' : a.severity === 'warning' ? 'warning' : 'neutral',
      });
    }

    return list.sort((a, b) => (a.time < b.time ? 1 : -1));
  }, [daySales, dayCustomerTx, dayExpenses, dayQuotations, dayAudits]);

  // Viewed shift for drawer reconciliation
  const viewedShift = useMemo(() => {
    return (
      shifts.find((s) => s.id === selectedShiftId) ??
      activeShift ??
      shifts[0] ??
      null
    );
  }, [shifts, selectedShiftId, activeShift]);

  const countedCashNum = parseFloat(countedCashInput);
  const liveVariance =
    viewedShift && !Number.isNaN(countedCashNum)
      ? round2(countedCashNum - viewedShift.expectedCash)
      : null;

  const headerDateText = formatHeaderDate(selectedDate, todayKey, yesterdayKey);

  const handleRefresh = () => {
    setIsRefreshing(true);
    setRefreshTick((t) => t + 1);
    window.setTimeout(() => setIsRefreshing(false), 350);
  };

  const handleExportCsv = () => {
    const lines: Array<Array<string | number>> = [
      ['Daily Report', selectedDate, branchName],
      [],
      ['SUMMARY METRIC', 'AMOUNT (GHS)', 'DETAILS'],
      ['Works Billed', kpis.worksBilled.toFixed(2), `${kpis.totalWorks} works · ${kpis.ordersCount} orders`],
      ['Money Received', kpis.moneyReceived.toFixed(2), `${kpis.tenderReceiptCount} tender receipts`],
      ['Debtors for Day', kpis.debtorsAmount.toFixed(2), `${kpis.debtorsCount} unpaid / partial`],
      ['Debt Recovery', kpis.recoveryAmount.toFixed(2), `${kpis.recoveryCount} settlements`],
      ['Deposits', kpis.depositsAmount.toFixed(2), `${kpis.depositsCount} deposits`],
      ['Expenses', kpis.totalExpenses.toFixed(2), `${kpis.expensesCount} expenses`],
      ['Net Cash Flow', kpis.netCashFlow.toFixed(2), 'Received - Expenses'],
      [],
      ['SALES INVOICES'],
      ['Invoice #', 'Time', 'Customer', 'Status', 'Payment Mode', 'Total (GHS)', 'Paid (GHS)', 'Balance Due (GHS)'],
      ...daySales.map((s) => [
        s.invoiceNumber,
        formatShortDateTime(s.recordedAt),
        s.customerName,
        s.status,
        s.paymentMethod.toUpperCase(),
        s.total.toFixed(2),
        getSalePaid(s).toFixed(2),
        getSaleBalanceDue(s).toFixed(2),
      ]),
      [],
      ['PAYMENT MODES'],
      ['Mode', 'From Sales (GHS)', 'Debt Recovery (GHS)', 'Deposits (GHS)', 'Total (GHS)'],
      ...paymentSummary.rows.map((r) => [
        r.label,
        r.fromSales.toFixed(2),
        r.fromRecovery.toFixed(2),
        r.fromDeposits.toFixed(2),
        r.total.toFixed(2),
      ]),
      [],
      ['EXPENSES'],
      ['Ref #', 'Time', 'Type', 'Category', 'Description', 'Source', 'Amount (GHS)'],
      ...dayExpenses.map((e) => [
        e.refNumber,
        formatShortDateTime(e.recordedAt),
        e.type,
        e.category,
        e.description,
        e.paymentSource,
        e.amount.toFixed(2),
      ]),
    ];

    const csv = lines.map((r) => r.map(csvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `daily-report-${selectedDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const whatsappMessage = useMemo(() => {
    const modeLines = paymentSummary.rows
      .filter((r) => r.total > 0)
      .map((r) => `  • ${r.label}: ${formatCedi(r.total)}`)
      .join('\n');
    return [
      `*${branchName} — Daily Report*`,
      `Date: ${headerDateText}`,
      ``,
      `Works Billed: ${formatCedi(kpis.worksBilled)} (${kpis.totalWorks} works · ${kpis.ordersCount} orders)`,
      `Money Received: ${formatCedi(kpis.moneyReceived)} (${kpis.tenderReceiptCount} receipts)`,
      `Debtors for Day: ${formatCedi(kpis.debtorsAmount)} (${kpis.debtorsCount} unpaid/partial)`,
      `Debt Recovery: ${formatCedi(kpis.recoveryAmount)} (${kpis.recoveryCount} settlements)`,
      `Deposits: ${formatCedi(kpis.depositsAmount)} (${kpis.depositsCount} deposits)`,
      `Expenses: ${formatCedi(kpis.totalExpenses)} (${kpis.expensesCount} entries)`,
      `*Net Cash Flow: ${formatCedi(kpis.netCashFlow)}*`,
      modeLines ? `\n*Payment Modes:*\n${modeLines}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }, [branchName, headerDateText, kpis, paymentSummary.rows]);

  const handleCopyWhatsapp = () => {
    void navigator.clipboard?.writeText(whatsappMessage).then(() => {
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2000);
    });
  };

  const tabs: Array<{ id: ReportTab; label: string; count?: number }> = [
    { id: 'full', label: 'Full Day Report' },
    { id: 'payments', label: 'Payment Modes', count: paymentSummary.activeCount },
    { id: 'categories', label: 'Works by Category', count: categoryBreakdown.length },
    { id: 'debtors', label: 'Debtors', count: dayDebtors.length },
    { id: 'recovery', label: 'Debt Recovery', count: dayRecoveries.length },
    { id: 'deposits', label: 'Deposits', count: dayDeposits.length },
    { id: 'expenses', label: 'Expenses', count: dayExpenses.length },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#FFFFFF] sm:bg-[#F8F9FA] overflow-y-auto px-3 py-4 sm:px-6 sm:py-5 gap-4">
      {/* Row 1: Exact Header Matching Uploaded Screenshot */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h1 className="text-2xl sm:text-[26px] font-bold text-slate-900 tracking-tight leading-tight">
              Daily Report
            </h1>
            <span className="text-xs sm:text-[13px] font-medium text-slate-500">
              {headerDateText}
            </span>
          </div>
          <p className="text-xs sm:text-[13px] text-slate-500 mt-1">
            Closeout ledger for category works, debtors, debt recovery, deposits, expenses &amp; all payment modes
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={handleRefresh}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Save PDF</span>
          </button>
          <button
            type="button"
            onClick={() => setWhatsappOpen(true)}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Send via WhatsApp</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Row 2: Bordered Date Stepper + Quick Day Buttons + Search Bar */}
      <div className="bg-white border border-gray-200 rounded-2xl px-3.5 py-2.5 flex flex-col md:flex-row md:items-center md:justify-between gap-2.5 shrink-0 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center h-9 rounded-xl border border-gray-200 bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setSelectedDate((d) => shiftDateKey(d, -1))}
              aria-label="Previous day"
              className="w-9 h-full flex items-center justify-center text-slate-600 hover:bg-gray-50 border-r border-gray-200 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <label className="relative inline-flex items-center h-full px-3 gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0 pointer-events-none" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                aria-label="Report date"
                className="bg-transparent font-mono text-xs font-semibold text-slate-900 focus:outline-none cursor-pointer"
              />
            </label>
            <button
              type="button"
              onClick={() => setSelectedDate((d) => shiftDateKey(d, 1))}
              aria-label="Next day"
              className="w-9 h-full flex items-center justify-center text-slate-600 hover:bg-gray-50 border-l border-gray-200 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSelectedDate(todayKey)}
            className={`h-9 px-4 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              selectedDate === todayKey
                ? 'bg-[#0F172A] text-white'
                : 'bg-white border border-gray-200 text-slate-700 hover:bg-gray-50'
            }`}
          >
            Today
          </button>

          <button
            type="button"
            onClick={() => setSelectedDate(yesterdayKey)}
            className={`h-9 px-4 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              selectedDate === yesterdayKey
                ? 'bg-[#0F172A] text-white'
                : 'bg-white border border-gray-200 text-slate-700 hover:bg-gray-50'
            }`}
          >
            Yesterday
          </button>
        </div>

        <div className="relative w-full md:w-72 lg:w-80 shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Filter customer, order #, category, item..."
            aria-label="Filter daily report"
            className="w-full h-9 pl-9 pr-3 rounded-xl border border-gray-200 bg-white text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
          />
        </div>
      </div>

      {/* Row 3: Clean Underline Tabs */}
      <div className="border-b border-gray-200 flex items-center gap-5 sm:gap-7 overflow-x-auto no-scrollbar shrink-0 no-print">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`pb-3 text-xs sm:text-[13px] whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                isActive
                  ? 'border-slate-900 text-slate-900 font-bold'
                  : 'border-transparent text-slate-500 hover:text-slate-800 font-medium'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span className="ml-1.5 text-slate-400 font-normal tabular-nums">
                  ({tab.count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Row 4: Unified 7-Column KPI Summary Strip */}
      <div className="bg-white border border-gray-200 rounded-2xl grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 divide-y sm:divide-y-0 xl:divide-x divide-gray-100 overflow-hidden shrink-0">
        <div className="p-4">
          <div className="text-[10px] sm:text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Works Billed
          </div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 mt-1.5 whitespace-nowrap">
            {formatCedi(kpis.worksBilled)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {kpis.totalWorks} works · {kpis.ordersCount} order{kpis.ordersCount === 1 ? '' : 's'}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[10px] sm:text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Money Received
          </div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1.5 whitespace-nowrap">
            {formatCedi(kpis.moneyReceived)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {kpis.tenderReceiptCount} tender receipt{kpis.tenderReceiptCount === 1 ? '' : 's'}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[10px] sm:text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Debtors for Day
          </div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-amber-700 mt-1.5 whitespace-nowrap">
            {formatCedi(kpis.debtorsAmount)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {kpis.debtorsCount} unpaid / partial
          </div>
        </div>

        <div className="p-4">
          <div className="text-[10px] sm:text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Debt Recovery
          </div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1.5 whitespace-nowrap">
            {formatCedi(kpis.recoveryAmount)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {kpis.recoveryCount} settlement{kpis.recoveryCount === 1 ? '' : 's'}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[10px] sm:text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Deposits
          </div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 mt-1.5 whitespace-nowrap">
            {formatCedi(kpis.depositsAmount)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {kpis.depositsCount} deposit{kpis.depositsCount === 1 ? '' : 's'}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[10px] sm:text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Expenses
          </div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-red-700 mt-1.5 whitespace-nowrap">
            {formatCedi(kpis.totalExpenses)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 tabular-nums">
            {kpis.expensesCount} expense{kpis.expensesCount === 1 ? '' : 's'}
          </div>
        </div>

        <div className="p-4 col-span-2 sm:col-span-4 xl:col-span-1">
          <div className="text-[10px] sm:text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
            Net Cash Flow
          </div>
          <div
            className={`text-lg sm:text-xl font-bold font-mono tabular-nums mt-1.5 whitespace-nowrap ${
              kpis.netCashFlow < 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {formatCedi(kpis.netCashFlow)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Received − Expenses
          </div>
        </div>
      </div>

      {/* Tab Content */}
      {activeTab === 'full' && (
        <div className="space-y-4 pb-4">
          {/* Sales & Invoices of the Day */}
          <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">
                Sales &amp; Orders ({daySales.length})
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                Total Billed: <strong className="text-slate-900 font-mono">{formatCedi(kpis.worksBilled)}</strong>
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-gray-50/80 border-b border-gray-100 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 pl-4 pr-3">Invoice #</th>
                    <th className="py-2.5 px-3">Time</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3">Items</th>
                    <th className="py-2.5 px-3">Payment Mode</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                    <th className="py-2.5 px-3 text-right">Paid</th>
                    <th className="py-2.5 px-3 text-right">Balance</th>
                    <th className="py-2.5 pl-3 pr-4 text-right no-print">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {daySales.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-400">
                        No sales recorded for {headerDateText}.
                      </td>
                    </tr>
                  ) : (
                    daySales.map((sale) => {
                      const paid = getSalePaid(sale);
                      const due = getSaleBalanceDue(sale);
                      return (
                        <tr key={sale.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 pl-4 pr-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {sale.invoiceNumber}
                            {sale.status === 'voided' && (
                              <span className="ml-2 font-sans text-[10px] font-semibold text-red-600">
                                Voided
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                            {formatShortTime(sale.recordedAt)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-800 truncate max-w-[180px]">
                            {sale.customerName}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                            {sale.items.reduce((acc, i) => acc + i.qty, 0)} unit(s)
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                            {sale.paymentMethod.toUpperCase()}
                            {sale.momoProvider ? ` · ${sale.momoProvider}` : ''}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                            {formatGHS(sale.total, false)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                            {formatGHS(paid, false)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                              due > 0.009 ? 'text-amber-700' : 'text-slate-400'
                            }`}
                          >
                            {formatGHS(due, false)}
                          </td>
                          <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap no-print">
                            <button
                              type="button"
                              onClick={() => onViewReceipt(sale)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-slate-700 text-[11px] font-medium cursor-pointer"
                            >
                              <Printer className="w-3 h-3" />
                              View
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* 2-Column Breakdown: Payment Modes + Shift Drawer Reconciliation */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-gray-100 pb-2.5">
                <h2 className="text-sm font-bold text-slate-900">Payment Mode Summary</h2>
                <span className="text-xs font-mono font-semibold text-emerald-700 tabular-nums">
                  {formatCedi(kpis.moneyReceived)}
                </span>
              </div>
              <div className="space-y-2.5">
                {paymentSummary.rows.map((row) => {
                  const pct = kpis.moneyReceived > 0 ? (row.total / kpis.moneyReceived) * 100 : 0;
                  return (
                    <div key={row.key} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700">{row.label}</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatCedi(row.total)}{' '}
                          <span className="text-[11px] font-normal text-slate-400">
                            ({pct.toFixed(1)}%)
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-900 rounded-full transition-all"
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Shift & Cash Drawer Reconciliation */}
            <section className="bg-white border border-gray-200 rounded-2xl p-4 flex flex-col justify-between gap-3">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-2.5">
                  <h2 className="text-sm font-bold text-slate-900">Shift &amp; Cash Drawer</h2>
                  {shifts.length > 0 && (
                    <select
                      value={viewedShift?.id ?? ''}
                      onChange={(e) => setSelectedShiftId(e.target.value)}
                      aria-label="Select shift"
                      className="px-2.5 py-1 border border-gray-200 rounded-lg bg-white text-[11px] font-mono font-semibold text-slate-700"
                    >
                      {shifts.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.shiftCode} ({s.status.toUpperCase()})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {!viewedShift ? (
                  <div className="py-3 space-y-3 text-xs">
                    <p className="text-slate-500">
                      No register shift is open yet. Open a shift to begin ringing up sales in POS Billing and reconcile the cash drawer.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        value={newFloatInput}
                        onChange={(e) => setNewFloatInput(e.target.value)}
                        aria-label="Opening float GHS"
                        placeholder="Opening float"
                        className="w-32 h-9 px-3 border border-gray-200 rounded-xl font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => onOpenNewShift(Math.max(0, parseFloat(newFloatInput) || 0))}
                        className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Open New Shift
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="bg-slate-50 border border-gray-100 rounded-xl p-2.5">
                        <div className="text-[10px] text-slate-500">Opening Float</div>
                        <div className="font-mono font-bold tabular-nums text-slate-900 mt-0.5">
                          {formatGHS(viewedShift.openingFloat, false)}
                        </div>
                      </div>
                      <div className="bg-slate-50 border border-gray-100 rounded-xl p-2.5">
                        <div className="text-[10px] text-slate-500">Cash Sales</div>
                        <div className="font-mono font-bold tabular-nums text-slate-900 mt-0.5">
                          {formatGHS(viewedShift.cashSales, false)}
                        </div>
                      </div>
                      <div className="bg-red-50/70 border border-red-100 rounded-xl p-2.5 text-red-950">
                        <div className="text-[10px] text-red-700 font-medium">Expected Cash</div>
                        <div className="font-mono font-bold tabular-nums mt-0.5">
                          {formatGHS(viewedShift.expectedCash, false)}
                        </div>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap justify-between gap-2">
                      <span>{viewedShift.shiftCode} · {viewedShift.cashierName}</span>
                      <span>
                        {viewedShift.status === 'open'
                          ? `Opened ${formatShortDateTime(viewedShift.openedAt)}`
                          : `Closed ${formatShortDateTime(viewedShift.closedAt)}`}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {viewedShift && (
                viewedShift.status === 'open' ? (
                  <div className="pt-2.5 border-t border-gray-100 space-y-2 no-print">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={countedCashInput}
                        onChange={(e) => setCountedCashInput(e.target.value)}
                        placeholder="Physical counted cash (GH₵)"
                        className="flex-1 h-9 px-3 border border-gray-200 rounded-xl font-mono text-xs tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const cash = Number.isNaN(countedCashNum)
                            ? viewedShift.expectedCash
                            : Math.max(0, countedCashNum);
                          onCloseShift(viewedShift.id, cash);
                          setCountedCashInput('');
                        }}
                        className="h-9 inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        Close Shift
                      </button>
                    </div>
                    {liveVariance !== null && (
                      <div
                        className={`text-xs font-mono font-semibold tabular-nums ${
                          Math.abs(liveVariance) < 0.01
                            ? 'text-emerald-700'
                            : liveVariance > 0
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        Variance:{' '}
                        {Math.abs(liveVariance) < 0.01
                          ? 'Balanced (GH₵ 0.00)'
                          : `${liveVariance > 0 ? '+' : ''}${formatCedi(liveVariance)}`}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="pt-2.5 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 text-slate-700">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span className="font-mono tabular-nums">
                        Counted: {formatCedi(viewedShift.countedCash)} · Variance: {formatCedi(viewedShift.variance)}
                      </span>
                    </div>
                    {!activeShift && (
                      <div className="flex items-center gap-1.5 no-print">
                        <input
                          type="number"
                          min={0}
                          value={newFloatInput}
                          onChange={(e) => setNewFloatInput(e.target.value)}
                          className="w-24 h-8 px-2 border border-gray-200 rounded-lg font-mono text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => onOpenNewShift(Math.max(0, parseFloat(newFloatInput) || 0))}
                          className="h-8 inline-flex items-center gap-1 px-3 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          Open Shift
                        </button>
                      </div>
                    )}
                  </div>
                )
              )}
            </section>
          </div>

          {/* All Activities of the Day Log */}
          <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Daily Activity Ledger ({dayActivities.length})
              </h2>
              <span className="text-[11px] text-slate-400">
                Sales, debt recoveries, deposits, expenses, quotes &amp; audit events
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-gray-50/80 border-b border-gray-100 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 pl-4 pr-3">Time</th>
                    <th className="py-2.5 px-3">Activity</th>
                    <th className="py-2.5 px-3">Details</th>
                    <th className="py-2.5 px-3">Recorded By</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {dayActivities.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-400">
                        No activities recorded on this day yet.
                      </td>
                    </tr>
                  ) : (
                    dayActivities.map((act) => (
                      <tr key={act.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5 pl-4 pr-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {formatShortTime(act.time)}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-800 whitespace-nowrap">
                          {act.category}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 truncate max-w-[360px]">
                          {act.description}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                          {act.actor}
                        </td>
                        <td
                          className={`py-2.5 pl-3 pr-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            act.tone === 'positive'
                              ? 'text-emerald-700'
                              : act.tone === 'negative'
                                ? 'text-red-700'
                                : act.tone === 'warning'
                                  ? 'text-amber-700'
                                  : 'text-slate-600'
                          }`}
                        >
                          {act.amountLabel}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'payments' && (
        <div className="space-y-4 pb-4">
          <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 text-sm font-bold text-slate-900">
              Collections by Payment Mode
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-gray-50/80 border-b border-gray-100 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 pl-4 pr-3">Payment Mode</th>
                    <th className="py-2.5 px-3 text-right">Receipts</th>
                    <th className="py-2.5 px-3 text-right">From Sales</th>
                    <th className="py-2.5 px-3 text-right">Debt Recovery</th>
                    <th className="py-2.5 px-3 text-right">Deposits</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">Total Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {paymentSummary.rows.map((r) => (
                    <tr key={r.key} className="hover:bg-slate-50/60">
                      <td className="py-3 pl-4 pr-3 font-semibold text-slate-900">{r.label}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">{r.count}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">{formatCedi(r.fromSales)}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700">{formatCedi(r.fromRecovery)}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">{formatCedi(r.fromDeposits)}</td>
                      <td className="py-3 pl-3 pr-4 text-right font-mono font-bold tabular-nums text-slate-900">{formatCedi(r.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 text-sm font-bold text-slate-900">
              Tender Receipts ({paymentSummary.tenderReceipts.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-gray-50/80 border-b border-gray-100 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 pl-4 pr-3">Time</th>
                    <th className="py-2.5 px-3">Ref / Invoice</th>
                    <th className="py-2.5 px-3">Source</th>
                    <th className="py-2.5 px-3">Customer</th>
                    <th className="py-2.5 px-3">Mode</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {paymentSummary.tenderReceipts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400">
                        No payment receipts recorded for {headerDateText}.
                      </td>
                    </tr>
                  ) : (
                    paymentSummary.tenderReceipts.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/60">
                        <td className="py-2.5 pl-4 pr-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">{formatShortTime(t.time)}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">{t.ref}</td>
                        <td className="py-2.5 px-3 text-slate-600">{t.source}</td>
                        <td className="py-2.5 px-3 text-slate-800">{t.party}</td>
                        <td className="py-2.5 px-3 text-slate-700">{t.mode}</td>
                        <td className="py-2.5 pl-3 pr-4 text-right font-mono font-semibold tabular-nums text-emerald-700 whitespace-nowrap">{formatCedi(t.amount)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'categories' && (
        <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-gray-100 text-sm font-bold text-slate-900">
            Works &amp; Sales by Category ({categoryBreakdown.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gray-50/80 border-b border-gray-100 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 pl-4 pr-3">Category</th>
                  <th className="py-2.5 px-3">Sample Items</th>
                  <th className="py-2.5 px-3 text-right">Orders</th>
                  <th className="py-2.5 px-3 text-right">Units Sold</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Billed Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {categoryBreakdown.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-400">
                      No category sales recorded for {headerDateText}.
                    </td>
                  </tr>
                ) : (
                  categoryBreakdown.map((c) => (
                    <tr key={c.category} className="hover:bg-slate-50/60">
                      <td className="py-3 pl-4 pr-3 font-semibold text-slate-900">{c.category}</td>
                      <td className="py-3 px-3 text-slate-500 truncate max-w-[300px]">{c.items.join(', ')}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">{c.orders.size}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">{c.qty}</td>
                      <td className="py-3 pl-3 pr-4 text-right font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">{formatCedi(c.total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'debtors' && (
        <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Debtors for Day ({dayDebtors.length})
            </h2>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('customers')}
                className="text-xs font-semibold text-red-700 hover:underline cursor-pointer no-print"
              >
                Manage in Customers →
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gray-50/80 border-b border-gray-100 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 pl-4 pr-3">Invoice #</th>
                  <th className="py-2.5 px-3">Customer</th>
                  <th className="py-2.5 px-3 text-right">Billed</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Balance Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {dayDebtors.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-400">
                      No unpaid or partial credit sales on {headerDateText}.
                    </td>
                  </tr>
                ) : (
                  dayDebtors.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/60">
                      <td className="py-3 pl-4 pr-3 font-mono font-semibold text-slate-900">{s.invoiceNumber}</td>
                      <td className="py-3 px-3 text-slate-800">{s.customerName}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">{formatCedi(s.total)}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700">{formatCedi(getSalePaid(s))}</td>
                      <td className="py-3 pl-3 pr-4 text-right font-mono font-bold tabular-nums text-amber-700">{formatCedi(getSaleBalanceDue(s))}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'recovery' && (
        <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Debt Recovery Settlements ({dayRecoveries.length})
            </h2>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('customers')}
                className="text-xs font-semibold text-red-700 hover:underline cursor-pointer no-print"
              >
                Record Payment →
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gray-50/80 border-b border-gray-100 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 pl-4 pr-3">Ref #</th>
                  <th className="py-2.5 px-3">Time</th>
                  <th className="py-2.5 px-3">Customer</th>
                  <th className="py-2.5 px-3">Invoice / Note</th>
                  <th className="py-2.5 px-3">Mode</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {dayRecoveries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      No debt recovery settlements recorded on {headerDateText}.
                    </td>
                  </tr>
                ) : (
                  dayRecoveries.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/60">
                      <td className="py-3 pl-4 pr-3 font-mono font-semibold text-slate-900">{t.refNumber}</td>
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-500">{formatShortTime(t.recordedAt)}</td>
                      <td className="py-3 px-3 text-slate-800">{t.customerName}</td>
                      <td className="py-3 px-3 text-slate-500">{t.invoiceNumber || t.note || '—'}</td>
                      <td className="py-3 px-3 text-slate-700 uppercase">{t.paymentMethod}</td>
                      <td className="py-3 pl-3 pr-4 text-right font-mono font-bold tabular-nums text-emerald-700">{formatCedi(t.amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'deposits' && (
        <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Customer Deposits ({dayDeposits.length})
            </h2>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('customers')}
                className="text-xs font-semibold text-red-700 hover:underline cursor-pointer no-print"
              >
                Record Deposit →
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gray-50/80 border-b border-gray-100 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 pl-4 pr-3">Ref #</th>
                  <th className="py-2.5 px-3">Time</th>
                  <th className="py-2.5 px-3">Customer</th>
                  <th className="py-2.5 px-3">Note</th>
                  <th className="py-2.5 px-3">Mode</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {dayDeposits.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      No customer deposits recorded on {headerDateText}.
                    </td>
                  </tr>
                ) : (
                  dayDeposits.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/60">
                      <td className="py-3 pl-4 pr-3 font-mono font-semibold text-slate-900">{t.refNumber}</td>
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-500">{formatShortTime(t.recordedAt)}</td>
                      <td className="py-3 px-3 text-slate-800">{t.customerName}</td>
                      <td className="py-3 px-3 text-slate-500">{t.note || '—'}</td>
                      <td className="py-3 px-3 text-slate-700 uppercase">{t.paymentMethod}</td>
                      <td className="py-3 pl-3 pr-4 text-right font-mono font-bold tabular-nums text-slate-900">{formatCedi(t.amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'expenses' && (
        <section className="bg-white border border-gray-200 rounded-2xl overflow-hidden mb-4">
          <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Expenses &amp; Cash Entries ({dayExpenses.length})
            </h2>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('expenses')}
                className="text-xs font-semibold text-red-700 hover:underline cursor-pointer no-print"
              >
                Open Expenses &amp; Cash →
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left border-collapse text-xs">
              <thead>
                <tr className="bg-gray-50/80 border-b border-gray-100 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 pl-4 pr-3">Ref #</th>
                  <th className="py-2.5 px-3">Time</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Description</th>
                  <th className="py-2.5 px-3">Source</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {dayExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      No expenses or cash entries recorded on {headerDateText}.
                    </td>
                  </tr>
                ) : (
                  dayExpenses.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/60">
                      <td className="py-3 pl-4 pr-3 font-mono font-semibold text-slate-900">{e.refNumber}</td>
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-500">{formatShortTime(e.recordedAt)}</td>
                      <td className="py-3 px-3 text-slate-800">{e.category}</td>
                      <td className="py-3 px-3 text-slate-600 truncate max-w-[260px]">{e.description}</td>
                      <td className="py-3 px-3 text-slate-500">{e.paymentSource}</td>
                      <td
                        className={`py-3 pl-3 pr-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                          e.type === 'cash-in' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {e.type === 'cash-in' ? '+' : '−'}{formatCedi(e.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* WhatsApp Share Modal */}
      {whatsappOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-3 sm:p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Send daily report via WhatsApp"
        >
          <div className="bg-white border border-gray-200 rounded-2xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#16A34A]" />
                <h2 className="text-base font-bold text-slate-900">Send via WhatsApp</h2>
              </div>
              <button
                type="button"
                onClick={() => setWhatsappOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-gray-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-500">
                Review the daily closeout summary below, then copy or open WhatsApp to send it.
              </p>
              <pre className="p-3.5 rounded-xl bg-slate-50 border border-gray-200 text-xs text-slate-800 whitespace-pre-wrap font-mono leading-relaxed max-h-72 overflow-y-auto">
                {whatsappMessage}
              </pre>
            </div>
            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCopyWhatsapp}
                className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                {copiedReport ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedReport ? 'Copied' : 'Copy Text'}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(whatsappMessage)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 inline-flex items-center gap-1.5 px-4 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-white text-xs font-semibold"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Open WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
