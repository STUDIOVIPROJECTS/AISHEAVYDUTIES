import { useMemo, useState } from 'react';
import {
  BarChart2,
  Download,
  FileDown,
  Search,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';
import type { Customer, ExpenseEntry, Quotation, Sale, SparePart } from '../types/pos';

interface ReportsAnalyticsViewProps {
  sales: Sale[];
  products: SparePart[];
  expenses: ExpenseEntry[];
  quotations: Quotation[];
  customers: Customer[];
}

function fmtCedi(val: number, decimals = 2): string {
  const safe = Number.isFinite(val) ? val : 0;
  return `GH₵${safe.toLocaleString('en-GH', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function fmtAxisCedi(val: number): string {
  if (val >= 1000) {
    const k = val / 1000;
    return `GH₵${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return `GH₵${Math.round(val)}`;
}

// Smooth cubic bezier SVG path generator
function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

export function ReportsAnalyticsView({
  sales,
  products,
  expenses,
  customers,
}: ReportsAnalyticsViewProps) {
  const [showFilters, setShowFilters] = useState(true);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [payFilter, setPayFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [receiptFilter, setReceiptFilter] = useState('');
  const [clientRefFilter, setClientRefFilter] = useState('');
  const [txIdFilter, setTxIdFilter] = useState('');
  const [applied, setApplied] = useState({
    dateFrom: '',
    dateTo: '',
    payFilter: '',
    statusFilter: '',
    receiptFilter: '',
    clientRefFilter: '',
    txIdFilter: '',
  });

  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [hoveredBarDay, setHoveredBarDay] = useState<number | null>(null);

  const customerPhoneMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of customers) map.set(c.id, c.phone || '');
    return map;
  }, [customers]);

  const filteredSales = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter((s) => {
      const phone = customerPhoneMap.get(s.customerId) || '';
      const methodLabel =
        s.paymentMethod === 'momo'
          ? s.momoProvider || 'MTN MoMo'
          : s.paymentMethod === 'bank'
            ? 'Bank Transfer'
            : s.paymentMethod === 'split'
              ? 'Split Tender'
              : 'Cash Tender';
      const statusLabel = s.status === 'completed' ? 'Completed' : 'Voided';

      if (q) {
        const hay = `${s.customerName} ${phone} ${s.invoiceNumber}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (applied.dateFrom && s.recordedAt.slice(0, 10) < applied.dateFrom) return false;
      if (applied.dateTo && s.recordedAt.slice(0, 10) > applied.dateTo) return false;
      if (applied.payFilter && methodLabel !== applied.payFilter) return false;
      if (applied.statusFilter && statusLabel !== applied.statusFilter) return false;
      if (
        applied.receiptFilter &&
        !s.invoiceNumber.toLowerCase().includes(applied.receiptFilter.trim().toLowerCase())
      ) {
        return false;
      }
      if (
        applied.clientRefFilter &&
        !`${s.momoRef} ${s.customerName}`
          .toLowerCase()
          .includes(applied.clientRefFilter.trim().toLowerCase())
      ) {
        return false;
      }
      if (
        applied.txIdFilter &&
        !s.id.toLowerCase().includes(applied.txIdFilter.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [sales, search, applied, customerPhoneMap]);

  const analytics = useMemo(() => {
    const completed = filteredSales.filter((s) => s.status === 'completed');
    const grossInvoiced = completed.reduce((s, x) => s + x.total, 0);
    const collected = completed.reduce(
      (s, x) => s + Math.max(0, x.cashPaid - x.changeDue) + x.momoPaid + x.bankPaid,
      0
    );
    const balanceDue = Math.max(0, grossInvoiced - collected);

    const productMap = new Map(products.map((p) => [p.id, p]));
    let estimatedCogs = 0;
    for (const sale of completed) {
      for (const item of sale.items) {
        const part = productMap.get(item.productId);
        if (part) {
          estimatedCogs += part.costPrice * item.piecesDeducted;
        }
      }
    }
    const grossProfit = Math.max(0, grossInvoiced - estimatedCogs);
    const marginPct = grossInvoiced > 0 ? Math.round((grossProfit / grossInvoiced) * 100) : 0;

    const filteredExpenses = expenses.filter((e) => {
      if (e.type !== 'expense' && e.type !== 'cash-out') return false;
      if (applied.dateFrom && e.recordedAt.slice(0, 10) < applied.dateFrom) return false;
      if (applied.dateTo && e.recordedAt.slice(0, 10) > applied.dateTo) return false;
      return true;
    });
    const operatingExpenses = filteredExpenses.reduce((s, e) => s + e.amount, 0);
    const netProfit = grossProfit - operatingExpenses;

    // Rolling 30 days series ending today
    const now = new Date();
    const last30: Array<{
      key: string;
      label: string;
      invoiced: number;
      collected: number;
    }> = [];
    for (let i = 29; i >= 0; i -= 1) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
      const daySales = completed.filter((s) => s.recordedAt.slice(0, 10) === key);
      const invoiced = daySales.reduce((s, x) => s + x.total, 0);
      const dayCollected = daySales.reduce(
        (s, x) => s + Math.max(0, x.cashPaid - x.changeDue) + x.momoPaid + x.bankPaid,
        0
      );
      last30.push({ key, label, invoiced, collected: dayCollected });
    }
    const rev30 = last30.reduce((s, d) => s + d.invoiced, 0);
    const avg30 = rev30 / 30;
    const peak30 = last30.reduce(
      (best, cur) => (cur.invoiced > best.invoiced ? cur : best),
      last30[0] ?? { key: '', label: '—', invoiced: 0, collected: 0 }
    );

    // Current month daily bars (1..daysInMonth)
    const year = now.getFullYear();
    const month = now.getMonth();
    const monthLabel = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const monthDays: Array<{ day: number; invoiced: number; collected: number }> = [];
    for (let day = 1; day <= daysInMonth; day += 1) {
      const mm = String(month + 1).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      const key = `${year}-${mm}-${dd}`;
      const daySales = completed.filter((s) => s.recordedAt.slice(0, 10) === key);
      monthDays.push({
        day,
        invoiced: daySales.reduce((s, x) => s + x.total, 0),
        collected: daySales.reduce(
          (s, x) => s + Math.max(0, x.cashPaid - x.changeDue) + x.momoPaid + x.bankPaid,
          0
        ),
      });
    }
    const monthInvoiced = monthDays.reduce((s, d) => s + d.invoiced, 0);
    const elapsedDays = Math.max(1, now.getDate());
    const monthAvg = monthInvoiced / elapsedDays;
    const peakMonthDay = monthDays.reduce(
      (best, cur) => (cur.invoiced > best.invoiced ? cur : best),
      monthDays[0] ?? { day: 1, invoiced: 0, collected: 0 }
    );

    return {
      grossInvoiced,
      collected,
      balanceDue,
      grossProfit,
      marginPct,
      operatingExpenses,
      netProfit,
      orderCount: completed.length,
      last30,
      rev30,
      avg30,
      peak30,
      monthLabel,
      monthDays,
      monthInvoiced,
      monthAvg,
      peakMonthDay,
    };
  }, [filteredSales, products, expenses, applied]);

  const handleApply = () => {
    setApplied({
      dateFrom,
      dateTo,
      payFilter,
      statusFilter,
      receiptFilter,
      clientRefFilter,
      txIdFilter,
    });
  };

  const handleReset = () => {
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setPayFilter('');
    setStatusFilter('');
    setReceiptFilter('');
    setClientRefFilter('');
    setTxIdFilter('');
    setApplied({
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
      'Invoice #',
      'Date',
      'Customer',
      'Payment',
      'Subtotal GHS',
      'Tax GHS',
      'Total GHS',
      'Status',
    ];
    const rows = filteredSales.map((s) => [
      s.invoiceNumber,
      s.recordedAt,
      `"${s.customerName.replace(/"/g, '""')}"`,
      s.paymentMethod,
      s.subtotal.toFixed(2),
      s.totalTax.toFixed(2),
      s.total.toFixed(2),
      s.status,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ais-analytics-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    window.print();
  };

  // Line chart geometry
  const lineW = 1120;
  const lineH = 260;
  const padL = 62;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const plotW = lineW - padL - padR;
  const plotH = lineH - padT - padB;
  const maxLineVal = Math.max(
    1000,
    ...analytics.last30.map((d) => Math.max(d.invoiced, d.collected))
  );
  const niceLineMax = Math.max(2500, Math.ceil(maxLineVal / 2500) * 2500);
  const lineTicks = Array.from(new Set([0, 0.25, 0.5, 0.75, 1].map((f) => niceLineMax * f)));

  const invoicedPts = analytics.last30.map((d, i) => ({
    x: padL + (i / Math.max(1, analytics.last30.length - 1)) * plotW,
    y: padT + plotH - (d.invoiced / niceLineMax) * plotH,
    data: d,
  }));
  const collectedPts = analytics.last30.map((d, i) => ({
    x: padL + (i / Math.max(1, analytics.last30.length - 1)) * plotW,
    y: padT + plotH - (d.collected / niceLineMax) * plotH,
    data: d,
  }));
  const invoicedPath = buildSmoothPath(invoicedPts);
  const collectedPath = buildSmoothPath(collectedPts);

  // Bar chart geometry
  const barW = 1120;
  const barH = 240;
  const barPadL = 62;
  const barPadR = 18;
  const barPadT = 20;
  const barPadB = 30;
  const barPlotW = barW - barPadL - barPadR;
  const barPlotH = barH - barPadT - barPadB;
  const maxBarVal = Math.max(
    1000,
    ...analytics.monthDays.map((d) => Math.max(d.invoiced, d.collected))
  );
  const niceBarMax = Math.max(1000, Math.ceil(maxBarVal / 1000) * 1000);
  const barTicks = Array.from(new Set([0, 0.25, 0.5, 0.75, 1].map((f) => niceBarMax * f)));
  const slotW = barPlotW / Math.max(1, analytics.monthDays.length);
  const singleBarW = Math.min(12, Math.max(4, slotW * 0.33));

  return (
    <div className="flex-1 flex flex-col min-h-0 p-3 sm:p-4 gap-3 bg-[#F8F9FA] overflow-y-auto">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-red-50 border border-red-200 flex items-center justify-center shrink-0 mt-0.5">
            <TrendingUp className="w-4 h-4 text-red-600" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight leading-tight">
              Reports &amp; Analytics
            </h1>
            <p className="text-xs text-slate-500">
              Financial statements, spare parts metrics, and cash flow analytics
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 no-print">
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-gray-50 border border-gray-300 text-slate-800 text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export Filtered PDF
          </button>
        </div>
      </div>

      {/* Search + Toggle Filter */}
      <div className="flex flex-wrap items-center gap-2 shrink-0 no-print">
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

      {/* Collapsible Filter Panel */}
      {showFilters && (
        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-3 shrink-0 no-print">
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
                placeholder="Receipt #"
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
                placeholder="Client ref"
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
                onClick={handleReset}
                className="px-3.5 py-2 rounded-lg border border-red-600 bg-white hover:bg-red-50 text-red-700 text-[11px] font-bold tracking-wide uppercase cursor-pointer"
              >
                Reset Filters
              </button>
              <button
                type="button"
                onClick={handleApply}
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
              <button
                type="button"
                onClick={handleExportPdf}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-[11px] font-bold tracking-wide uppercase cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                Export PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Summary Strip Bar */}
      <div className="bg-red-50/40 border border-red-200 rounded-lg px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold text-slate-800">All Sales Total:</span>
          <span className="font-mono font-bold tabular-nums text-red-700">
            {fmtCedi(analytics.grossInvoiced)}
          </span>
          <span className="text-slate-500">({analytics.orderCount} orders)</span>
        </div>
        <div className="flex items-center gap-4 font-mono text-[11px] font-semibold tabular-nums">
          <span className="text-emerald-700">Collected: {fmtCedi(analytics.collected)}</span>
          <span className="text-red-600">Balance Due: {fmtCedi(analytics.balanceDue)}</span>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3 shrink-0">
        <div className="bg-white border border-gray-200 rounded-xl p-3 sm:p-4 shadow-xs min-w-0">
          <div className="text-[10px] font-semibold tracking-wide uppercase text-slate-500 truncate">
            Gross Invoiced
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-slate-900 mt-1.5 truncate">
            {fmtCedi(analytics.grossInvoiced)}
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 mt-1">
            {analytics.orderCount} sales orders in range
          </div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-3 sm:p-4 shadow-xs min-w-0">
          <div className="text-[10px] font-semibold tracking-wide uppercase text-slate-500 truncate">
            Est. Gross Profit
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-emerald-700 mt-1.5 truncate">
            {fmtCedi(analytics.grossProfit)}
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 mt-1">
            ~{analytics.marginPct}% gross parts margin
          </div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-3 sm:p-4 shadow-xs min-w-0">
          <div className="text-[10px] font-semibold tracking-wide uppercase text-slate-500 truncate">
            Operating Expenses
          </div>
          <div className="font-mono text-lg sm:text-2xl font-bold tabular-nums text-red-600 mt-1.5 truncate">
            {fmtCedi(analytics.operatingExpenses)}
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 mt-1">
            Utilities, maintenance &amp; fuel
          </div>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-3 sm:p-4 shadow-xs min-w-0">
          <div className="text-[10px] font-semibold tracking-wide uppercase text-slate-500 truncate">
            Net Business Profit
          </div>
          <div
            className={`font-mono text-lg sm:text-2xl font-bold tabular-nums mt-1.5 truncate ${
              analytics.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {analytics.netProfit < 0 ? '-' : ''}
            {fmtCedi(Math.abs(analytics.netProfit))}
          </div>
          <div className="text-[10px] sm:text-[11px] text-slate-500 mt-1">
            Bottom line operating profit
          </div>
        </div>
      </div>

      {/* Chart 1: Daily Sales Revenue (Last 30 Days) — Smooth Spline Line Chart */}
      <div className="bg-white border border-gray-200 rounded-xl p-3.5 sm:p-5 space-y-3 shrink-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-red-600 shrink-0" />
              <h2 className="text-sm font-bold text-slate-900">
                Daily Sales Revenue (Last 30 Days)
              </h2>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Rolling 30-day trajectory of daily invoiced sales revenue and cash collections
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 sm:gap-5 text-left sm:text-right">
            <div>
              <div className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                30-Day Revenue
              </div>
              <div className="font-mono text-xs font-bold tabular-nums text-slate-900">
                {fmtCedi(analytics.rev30)}
              </div>
            </div>
            <div>
              <div className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                30-Day Daily Avg
              </div>
              <div className="font-mono text-xs font-bold tabular-nums text-red-600">
                {fmtCedi(analytics.avg30)}
              </div>
            </div>
            <div>
              <div className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                30-Day Peak
              </div>
              <div className="font-mono text-xs font-bold tabular-nums text-slate-700">
                {analytics.peak30.label} ({fmtCedi(analytics.peak30.invoiced)})
              </div>
            </div>
          </div>
        </div>

        {/* Legend */}
        <div className="flex items-center justify-end gap-4 text-[11px] font-medium">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="w-4 border-t-2 border-dashed border-slate-500" />
            Cash Collected
          </span>
          <span className="inline-flex items-center gap-1.5 text-red-700">
            <span className="w-4 border-t-2 border-red-600" />
            Daily Sales Revenue
          </span>
        </div>

        {/* Responsive SVG Line Chart */}
        <p className="sm:hidden text-[10px] text-slate-400">Swipe chart sideways to view all 30 days</p>
        <div className="w-full overflow-x-auto relative">
          <svg
            viewBox={`0 0 ${lineW} ${lineH}`}
            className="w-full min-w-[600px] h-auto select-none"
          >
            {/* Horizontal grid lines */}
            {lineTicks.map((t) => {
              const y = padT + plotH - (t / niceLineMax) * plotH;
              return (
                <g key={t}>
                  <line
                    x1={padL}
                    x2={lineW - padR}
                    y1={y}
                    y2={y}
                    stroke="#f1f5f9"
                    strokeWidth={1}
                  />
                  <text
                    x={padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize={10}
                    fill="#94a3b8"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {fmtAxisCedi(t)}
                  </text>
                </g>
              );
            })}

            {/* Dashed Cash Collected line */}
            <path
              d={collectedPath}
              fill="none"
              stroke="#475569"
              strokeWidth={1.75}
              strokeDasharray="4 4"
            />
            {/* Solid Daily Sales Revenue line (Red) */}
            <path
              d={invoicedPath}
              fill="none"
              stroke="#dc2626"
              strokeWidth={2.2}
            />

            {/* Data dots & hover targets */}
            {invoicedPts.map((pt, i) => {
              const cPt = collectedPts[i];
              const isHover = hoveredDayIdx === i;
              return (
                <g
                  key={pt.data.key}
                  onMouseEnter={() => setHoveredDayIdx(i)}
                  onMouseLeave={() => setHoveredDayIdx(null)}
                >
                  <rect
                    x={pt.x - plotW / 60}
                    y={padT}
                    width={plotW / 30}
                    height={plotH}
                    fill="transparent"
                  />
                  {isHover && (
                    <line
                      x1={pt.x}
                      x2={pt.x}
                      y1={padT}
                      y2={padT + plotH}
                      stroke="#fecaca"
                      strokeWidth={1.5}
                    />
                  )}
                  <circle
                    cx={cPt.x}
                    cy={cPt.y}
                    r={isHover ? 4 : 2.2}
                    fill="#475569"
                    stroke="#ffffff"
                    strokeWidth={1}
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isHover ? 4.5 : 2.6}
                    fill="#dc2626"
                    stroke="#ffffff"
                    strokeWidth={1}
                  />
                  {(i === 0 || i % 3 === 0 || i === invoicedPts.length - 1) && (
                    <text
                      x={pt.x}
                      y={lineH - 10}
                      textAnchor="middle"
                      fontSize={9.5}
                      fill="#94a3b8"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      {pt.data.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {hoveredDayIdx !== null && invoicedPts[hoveredDayIdx] && (
            <div
              className="absolute top-2 right-4 bg-white border border-red-200 shadow-md rounded-lg px-3 py-2 text-[11px] pointer-events-none"
            >
              <div className="font-bold text-slate-900 mb-0.5">
                {invoicedPts[hoveredDayIdx].data.label}
              </div>
              <div className="font-mono text-red-700 font-semibold">
                Invoiced: {fmtCedi(invoicedPts[hoveredDayIdx].data.invoiced)}
              </div>
              <div className="font-mono text-slate-600">
                Collected: {fmtCedi(invoicedPts[hoveredDayIdx].data.collected)}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Chart 2: Daily Revenue Trends — Current Month Grouped Bar Chart */}
      <div className="bg-white border border-gray-200 rounded-xl p-3.5 sm:p-5 space-y-3 shrink-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart2 className="w-4 h-4 text-red-600 shrink-0" />
              <h2 className="text-sm font-bold text-slate-900">
                Daily Revenue Trends — {analytics.monthLabel}
              </h2>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Daily heavy-duty spare parts invoiced sales vs. cash collections
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 sm:gap-5 text-left sm:text-right">
            <div>
              <div className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                Month Invoiced
              </div>
              <div className="font-mono text-xs font-bold tabular-nums text-slate-900">
                {fmtCedi(analytics.monthInvoiced)}
              </div>
            </div>
            <div>
              <div className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                Daily Average
              </div>
              <div className="font-mono text-xs font-bold tabular-nums text-slate-700">
                {fmtCedi(analytics.monthAvg)}
              </div>
            </div>
            <div>
              <div className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                Peak Sales Day
              </div>
              <div className="font-mono text-xs font-bold tabular-nums text-red-600">
                Day {analytics.peakMonthDay.day} ({fmtCedi(analytics.peakMonthDay.invoiced, 0)})
              </div>
            </div>
          </div>
        </div>

        {/* Legend */}
        <div className="flex items-center justify-end gap-4 text-[11px] font-medium">
          <span className="inline-flex items-center gap-1.5 text-slate-700">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-600 inline-block" />
            Collected Cash
          </span>
          <span className="inline-flex items-center gap-1.5 text-red-700">
            <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
            Invoiced Revenue
          </span>
        </div>

        {/* Responsive SVG Grouped Bar Chart */}
        <p className="sm:hidden text-[10px] text-slate-400">Swipe chart sideways to view all days</p>
        <div className="w-full overflow-x-auto relative">
          <svg
            viewBox={`0 0 ${barW} ${barH}`}
            className="w-full min-w-[600px] h-auto select-none"
          >
            {barTicks.map((t) => {
              const y = barPadT + barPlotH - (t / niceBarMax) * barPlotH;
              return (
                <g key={t}>
                  <line
                    x1={barPadL}
                    x2={barW - barPadR}
                    y1={y}
                    y2={y}
                    stroke="#f1f5f9"
                    strokeWidth={1}
                  />
                  <text
                    x={barPadL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize={10}
                    fill="#94a3b8"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {fmtAxisCedi(t)}
                  </text>
                </g>
              );
            })}

            {analytics.monthDays.map((d, i) => {
              const cx = barPadL + i * slotW + slotW / 2;
              const invH = (d.invoiced / niceBarMax) * barPlotH;
              const colH = (d.collected / niceBarMax) * barPlotH;
              const isHover = hoveredBarDay === d.day;
              return (
                <g
                  key={d.day}
                  onMouseEnter={() => setHoveredBarDay(d.day)}
                  onMouseLeave={() => setHoveredBarDay(null)}
                >
                  <rect
                    x={barPadL + i * slotW}
                    y={barPadT}
                    width={slotW}
                    height={barPlotH}
                    fill={isHover ? '#fef2f2' : 'transparent'}
                  />
                  {d.invoiced > 0 && (
                    <rect
                      x={cx - singleBarW - 1}
                      y={barPadT + barPlotH - invH}
                      width={singleBarW}
                      height={invH}
                      rx={2}
                      fill="#dc2626"
                    />
                  )}
                  {d.collected > 0 && (
                    <rect
                      x={cx + 1}
                      y={barPadT + barPlotH - colH}
                      width={singleBarW}
                      height={colH}
                      rx={2}
                      fill="#475569"
                    />
                  )}
                  <text
                    x={cx}
                    y={barH - 10}
                    textAnchor="middle"
                    fontSize={9.5}
                    fill={isHover ? '#dc2626' : '#94a3b8'}
                    fontWeight={isHover ? 700 : 400}
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {d.day}
                  </text>
                </g>
              );
            })}
          </svg>

          {hoveredBarDay !== null && (
            (() => {
              const match = analytics.monthDays.find((d) => d.day === hoveredBarDay);
              if (!match) return null;
              return (
                <div className="absolute top-2 right-4 bg-white border border-red-200 shadow-md rounded-lg px-3 py-2 text-[11px] pointer-events-none">
                  <div className="font-bold text-slate-900 mb-0.5">
                    Day {match.day} · {analytics.monthLabel}
                  </div>
                  <div className="font-mono text-red-700 font-semibold">
                    Invoiced: {fmtCedi(match.invoiced)}
                  </div>
                  <div className="font-mono text-slate-600">
                    Collected: {fmtCedi(match.collected)}
                  </div>
                </div>
              );
            })()
          )}
        </div>
      </div>
    </div>
  );
}
