import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart2,
  Briefcase,
  ChevronDown,
  Package,
  Users,
} from 'lucide-react';
import type {
  AppView,
  Customer,
  Quotation,
  Sale,
  SparePart,
} from '../types/pos';

interface DashboardViewProps {
  sales: Sale[];
  products: SparePart[];
  customers: Customer[];
  quotations: Quotation[];
  onViewReceipt: (sale: Sale) => void;
  onNavigate: (view: AppView) => void;
}

type RangeKey = '7d' | '30d' | 'month' | 'all';
type SummaryTypeFilter = 'all' | 'invoice' | 'quote' | 'stock';
type SummaryStatusFilter = 'all' | 'Completed' | 'On going' | 'At risk' | 'Delayed';

interface SummaryRow {
  id: string;
  name: string;
  dateLabel: string;
  status: 'Completed' | 'On going' | 'At risk' | 'Delayed';
  type: 'invoice' | 'quote' | 'stock';
  sale?: Sale;
  targetView?: AppView;
}

function fmtShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso || '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  return `${dd}.${mm}.${yy}`;
}

function fmtCompactCedi(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return `GH₵${safe.toLocaleString('en-GH', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

const STATUS_BADGE: Record<SummaryRow['status'], string> = {
  Completed: 'bg-emerald-50 text-emerald-700',
  'On going': 'bg-amber-50 text-amber-700',
  'At risk': 'bg-red-50 text-red-700',
  Delayed: 'bg-slate-100 text-slate-600',
};

export function DashboardView({
  sales,
  products,
  customers,
  quotations,
  onViewReceipt,
  onNavigate,
}: DashboardViewProps) {
  const [range, setRange] = useState<RangeKey>('30d');
  const [typeFilter, setTypeFilter] = useState<SummaryTypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<SummaryStatusFilter>('all');

  const scopedSales = useMemo(() => {
    const now = Date.now();
    return sales.filter((s) => {
      if (range === 'all') return true;
      const t = new Date(s.recordedAt).getTime();
      if (Number.isNaN(t)) return true;
      if (range === '7d') return now - t <= 7 * 86400000;
      if (range === '30d') return now - t <= 30 * 86400000;
      const d = new Date(s.recordedAt);
      const curr = new Date();
      return d.getMonth() === curr.getMonth() && d.getFullYear() === curr.getFullYear();
    });
  }, [sales, range]);

  const kpis = useMemo(() => {
    const completed = scopedSales.filter((s) => s.status === 'completed');
    const totalRevenue = completed.reduce((acc, s) => acc + s.total, 0);
    const totalOrders = scopedSales.length;
    const orderTarget = Math.max(20, Math.ceil((totalOrders + 5) / 10) * 10);

    const totalStockPieces = products.reduce((acc, p) => acc + p.stockPieces, 0);
    const healthyCount = products.filter((p) => p.stockPieces > p.lowStockThreshold).length;
    const stockCapacity = Math.max(totalStockPieces, products.reduce((acc, p) => acc + Math.max(p.stockPieces, p.lowStockThreshold * 4), 0));

    const activeCustomers = customers.length;
    const customerTarget = Math.max(20, Math.ceil((activeCustomers + 5) / 10) * 10);

    const voidedCount = scopedSales.filter((s) => s.status === 'voided').length;
    const openQuotes = quotations.filter((q) => q.status === 'draft' || q.status === 'sent').length;
    const lowStockCount = products.filter((p) => p.stockPieces <= p.lowStockThreshold).length;

    return {
      totalRevenue,
      completedCount: completed.length,
      totalOrders,
      orderTarget,
      totalStockPieces,
      healthyCount,
      stockCapacity,
      activeCustomers,
      customerTarget,
      voidedCount,
      openQuotes,
      lowStockCount,
    };
  }, [scopedSales, products, customers, quotations]);

  const summaryRows = useMemo<SummaryRow[]>(() => {
    const saleItems: SummaryRow[] = sales.slice(0, 6).map((s) => ({
      id: `sale-${s.id}`,
      name: `${s.customerName} (${s.invoiceNumber})`,
      dateLabel: fmtShortDate(s.recordedAt),
      status: s.status === 'completed' ? 'Completed' : 'At risk',
      type: 'invoice',
      sale: s,
    }));

    const quoteItems: SummaryRow[] = quotations.slice(0, 4).map((q) => ({
      id: `quote-${q.id}`,
      name: `${q.customerName} — ${q.quoteNumber}`,
      dateLabel: fmtShortDate(q.createdAtIso),
      status:
        q.status === 'converted' || q.status === 'approved'
          ? 'Completed'
          : q.status === 'expired'
            ? 'Delayed'
            : 'On going',
      type: 'quote',
      targetView: 'quotations',
    }));

    const alertItems: SummaryRow[] = products
      .filter((p) => p.stockPieces <= p.lowStockThreshold)
      .slice(0, 3)
      .map((p) => ({
        id: `stk-${p.id}`,
        name: `${p.name} (${p.stockPieces} left)`,
        dateLabel: p.expiryDate ? fmtShortDate(p.expiryDate) : 'Reorder',
        status: p.stockPieces <= 0 ? 'At risk' : 'Delayed',
        type: 'stock',
        targetView: 'inventory',
      }));

    const combined = [...saleItems, ...quoteItems, ...alertItems];
    return combined
      .filter((r) => (typeFilter === 'all' ? true : r.type === typeFilter))
      .filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter))
      .slice(0, 6);
  }, [sales, quotations, products, typeFilter, statusFilter]);

  const stockPct = Math.round((kpis.healthyCount / Math.max(1, products.length)) * 100);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#F8F9FA] overflow-y-auto px-3 py-4 sm:px-5 sm:py-5 gap-4 sm:gap-5">
      {/* Overview Header Row */}
      <div className="flex items-center justify-between gap-3 shrink-0">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">Overview</h1>

        <div className="relative">
          <select
            value={range}
            onChange={(e) => setRange(e.target.value as RangeKey)}
            aria-label="Date range"
            className="appearance-none pl-4 pr-9 py-2 rounded-full bg-white border border-gray-200 text-xs font-semibold text-slate-700 hover:bg-gray-50 cursor-pointer"
          >
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="month">This month</option>
            <option value="all">All time</option>
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </div>

      {/* 4 Overview KPI Cards */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 shrink-0">
        {/* Card 1 */}
        <button
          type="button"
          tabIndex={-1}
          aria-disabled="true"
          className="text-left bg-white border border-gray-200/80 rounded-2xl p-3.5 sm:p-5 flex flex-col justify-between gap-3.5 sm:gap-5 cursor-default pointer-events-none min-w-0"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-gray-200 bg-white flex items-center justify-center text-slate-700 shrink-0">
              <BarChart2 className="w-4 h-4 sm:w-4.5 sm:h-4.5 animate-kpi-svg" />
            </div>
            <span className="inline-flex items-center gap-0.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-emerald-50 text-emerald-700 text-[10px] sm:text-[11px] font-semibold tabular-nums shrink-0">
              <ArrowUpRight className="w-3 h-3" />
              12%
            </span>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] sm:text-xs text-slate-500 font-medium mb-1 truncate">Total revenue</div>
            <div className="text-xl sm:text-[28px] leading-tight font-bold text-slate-900 tracking-tight tabular-nums truncate">
              {fmtCompactCedi(kpis.totalRevenue)}
            </div>
          </div>
        </button>

        {/* Card 2 */}
        <button
          type="button"
          tabIndex={-1}
          aria-disabled="true"
          className="text-left bg-white border border-gray-200/80 rounded-2xl p-3.5 sm:p-5 flex flex-col justify-between gap-3.5 sm:gap-5 cursor-default pointer-events-none min-w-0"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-gray-200 bg-white flex items-center justify-center text-slate-700 shrink-0">
              <Briefcase className="w-4 h-4 sm:w-4.5 sm:h-4.5 animate-kpi-svg [animation-delay:350ms]" />
            </div>
            <span className="inline-flex items-center gap-0.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-red-50 text-red-700 text-[10px] sm:text-[11px] font-semibold tabular-nums shrink-0">
              {kpis.voidedCount > 0 ? (
                <ArrowDownRight className="w-3 h-3" />
              ) : (
                <ArrowUpRight className="w-3 h-3" />
              )}
              {kpis.voidedCount > 0 ? `${Math.min(99, kpis.voidedCount * 5)}%` : '6%'}
            </span>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] sm:text-xs text-slate-500 font-medium mb-1 truncate">Sales orders</div>
            <div className="text-xl sm:text-[28px] leading-tight font-bold text-slate-900 tracking-tight tabular-nums truncate">
              {kpis.completedCount}
              <span className="text-xs sm:text-base font-medium text-slate-400 ml-1">
                /{kpis.orderTarget}
              </span>
            </div>
          </div>
        </button>

        {/* Card 3 */}
        <button
          type="button"
          tabIndex={-1}
          aria-disabled="true"
          className="text-left bg-white border border-gray-200/80 rounded-2xl p-3.5 sm:p-5 flex flex-col justify-between gap-3.5 sm:gap-5 cursor-default pointer-events-none min-w-0"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-gray-200 bg-white flex items-center justify-center text-slate-700 shrink-0">
              <Package className="w-4 h-4 sm:w-4.5 sm:h-4.5 animate-kpi-svg [animation-delay:700ms]" />
            </div>
            <span className="inline-flex items-center gap-0.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-emerald-50 text-emerald-700 text-[10px] sm:text-[11px] font-semibold tabular-nums shrink-0">
              <ArrowUpRight className="w-3 h-3" />
              {stockPct}%
            </span>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] sm:text-xs text-slate-500 font-medium mb-1 truncate">Inventory stock</div>
            <div className="text-xl sm:text-[28px] leading-tight font-bold text-slate-900 tracking-tight tabular-nums truncate">
              {kpis.totalStockPieces}
              <span className="text-xs sm:text-base font-medium text-slate-400 ml-1">
                /{kpis.stockCapacity}
              </span>
            </div>
          </div>
        </button>

        {/* Card 4 */}
        <button
          type="button"
          tabIndex={-1}
          aria-disabled="true"
          className="text-left bg-white border border-gray-200/80 rounded-2xl p-3.5 sm:p-5 flex flex-col justify-between gap-3.5 sm:gap-5 cursor-default pointer-events-none min-w-0"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-gray-200 bg-white flex items-center justify-center text-slate-700 shrink-0">
              <Users className="w-4 h-4 sm:w-4.5 sm:h-4.5 animate-kpi-svg [animation-delay:1050ms]" />
            </div>
            <span className="inline-flex items-center gap-0.5 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-emerald-50 text-emerald-700 text-[10px] sm:text-[11px] font-semibold tabular-nums shrink-0">
              <ArrowUpRight className="w-3 h-3" />
              2%
            </span>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] sm:text-xs text-slate-500 font-medium mb-1 truncate">Active customers</div>
            <div className="text-xl sm:text-[28px] leading-tight font-bold text-slate-900 tracking-tight tabular-nums truncate">
              {kpis.activeCustomers}
              <span className="text-xs sm:text-base font-medium text-slate-400 ml-1">
                /{kpis.customerTarget}
              </span>
            </div>
          </div>
        </button>
      </div>

      {/* Order summary */}
      <div className="shrink-0 pb-2">
        {/* Order summary card */}
        <section className="w-full bg-white border border-gray-200/80 rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Order summary
            </h2>
            <div className="flex items-center gap-2">
              <div className="relative">
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as SummaryTypeFilter)}
                  aria-label="Filter type"
                  className="appearance-none pl-3 pr-7 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200/70 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  <option value="all">All items</option>
                  <option value="invoice">Invoices</option>
                  <option value="quote">Quotes</option>
                  <option value="stock">Low stock</option>
                </select>
                <ChevronDown className="w-3 h-3 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
              <div className="relative">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as SummaryStatusFilter)}
                  aria-label="Filter status"
                  className="appearance-none pl-3 pr-7 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200/70 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  <option value="all">Status</option>
                  <option value="Completed">Completed</option>
                  <option value="On going">On going</option>
                  <option value="At risk">At risk</option>
                  <option value="Delayed">Delayed</option>
                </select>
                <ChevronDown className="w-3 h-3 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="text-[11px] font-semibold text-slate-400 border-b border-gray-100">
                  <th className="py-2.5 pr-3">Name</th>
                  <th className="py-2.5 px-2 whitespace-nowrap">Date</th>
                  <th className="py-2.5 pl-2 text-right whitespace-nowrap">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100/80">
                {summaryRows.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-10 text-center text-slate-400">
                      No matching orders or alerts for this filter.
                    </td>
                  </tr>
                ) : (
                  summaryRows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => {
                        if (row.sale) onViewReceipt(row.sale);
                        else if (row.targetView) onNavigate(row.targetView);
                      }}
                      className="hover:bg-red-50/30 transition-colors cursor-pointer"
                    >
                      <td className="py-3 pr-3 font-medium text-slate-800 truncate max-w-[150px] sm:max-w-[240px]">
                        {row.name}
                      </td>
                      <td className="py-3 px-2 text-slate-500 tabular-nums whitespace-nowrap">
                        {row.dateLabel}
                      </td>
                      <td className="py-3 pl-2 text-right whitespace-nowrap">
                        <span
                          className={`inline-block px-2.5 sm:px-3 py-1 rounded-full text-[10px] sm:text-[11px] font-semibold ${STATUS_BADGE[row.status]}`}
                        >
                          {row.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
