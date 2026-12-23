import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { APP_CONFIG } from '../config/app.config';
import {
  calculateGhanaTaxes,
  formatGHS,
  formatShortDateTime,
  generateSafeId,
  getTierLabel,
  getUnitPrice,
  round2,
} from '../lib/pricing';
import { useAnimatedNumber } from '../hooks/useAnimatedNumber';
import type {
  Customer,
  ExtendedCompanyProfile,
  Quotation,
  QuotationItem,
  QuotationStatus,
  SparePart,
  StoreSettings,
  TaxMode,
} from '../types/pos';

interface QuotationsViewProps {
  quotations: Quotation[];
  customers: Customer[];
  products: SparePart[];
  settings: StoreSettings;
  companyProfile?: ExtendedCompanyProfile;
  cashierName: string;
  onCreateQuotation: (q: Quotation) => void;
  onUpdateStatus: (id: string, status: QuotationStatus) => void;
  onDeleteQuotation: (id: string) => void;
  onConvertToPos: (q: Quotation) => void;
}

const STATUS_STYLE: Record<QuotationStatus, string> = {
  draft: 'text-slate-600',
  sent: 'text-blue-700',
  approved: 'text-emerald-700',
  converted: 'text-emerald-800',
  expired: 'text-red-700',
};

export function QuotationsView({
  quotations,
  customers,
  products,
  settings,
  companyProfile,
  cashierName,
  onCreateQuotation,
  onUpdateStatus,
  onDeleteQuotation,
  onConvertToPos,
}: QuotationsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | QuotationStatus>('all');
  const [previewQuote, setPreviewQuote] = useState<Quotation | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Create quote builder state
  const [customerId, setCustomerId] = useState(customers[1]?.id ?? customers[0]?.id ?? 'cust-walkin');
  const [validDays, setValidDays] = useState('7');
  const [taxMode, setTaxMode] = useState<TaxMode>(settings.taxMode);
  const [notes, setNotes] = useState('');
  const [selectedPartId, setSelectedPartId] = useState(products[0]?.id ?? '');
  const [draftQty, setDraftQty] = useState('1');
  const [draftItems, setDraftItems] = useState<QuotationItem[]>([]);

  const selectedCustomer = customers.find((c) => c.id === customerId) ?? customers[0];

  const stats = useMemo(() => {
    const open = quotations.filter((q) => q.status === 'draft' || q.status === 'sent' || q.status === 'approved');
    const approvedVal = quotations
      .filter((q) => q.status === 'approved')
      .reduce((sum, q) => sum + q.total, 0);
    const totalPipeline = open.reduce((sum, q) => sum + q.total, 0);
    const convertedCount = quotations.filter((q) => q.status === 'converted').length;
    return { total: quotations.length, openCount: open.length, approvedVal, totalPipeline, convertedCount };
  }, [quotations]);

  const animPipeline = useAnimatedNumber(stats.totalPipeline);
  const animApprovedVal = useAnimatedNumber(stats.approvedVal);
  const animConverted = useAnimatedNumber(stats.convertedCount, { decimals: 0 });
  const animTotalQuotes = useAnimatedNumber(stats.total, { decimals: 0 });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return quotations.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.quoteNumber.toLowerCase().includes(q) ||
        item.customerName.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q)
      );
    });
  }, [quotations, search, statusFilter]);

  const addDraftItem = () => {
    const part = products.find((p) => p.id === selectedPartId);
    if (!part || !selectedCustomer) return;
    const qty = Math.max(1, parseInt(draftQty, 10) || 1);
    const unitPrice = getUnitPrice(part, selectedCustomer.tier, 'single');
    setDraftItems((prev) => {
      const idx = prev.findIndex((i) => i.productId === part.id);
      if (idx >= 0) {
        return prev.map((it, i) =>
          i === idx ? { ...it, qty: it.qty + qty, lineTotal: round2((it.qty + qty) * unitPrice) } : it
        );
      }
      if (prev.length >= 50) return prev;
      return [
        ...prev,
        {
          productId: part.id,
          sku: part.sku,
          name: part.name,
          batchNumber: part.batchNumber,
          unitMode: 'single',
          unitLabel: part.unitLabel,
          packUnitLabel: part.packUnitLabel,
          packSize: part.packSize,
          qty,
          unitPrice,
          lineTotal: round2(qty * unitPrice),
        },
      ];
    });
    setDraftQty('1');
  };

  const draftSubtotal = useMemo(
    () => draftItems.reduce((sum, i) => sum + i.lineTotal, 0),
    [draftItems]
  );
  const draftTax = useMemo(
    () => calculateGhanaTaxes(draftSubtotal, 'amount', 0, taxMode, settings),
    [draftSubtotal, taxMode, settings]
  );

  const handleSubmitQuote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || draftItems.length === 0) return;
    const validUntilDate = new Date();
    validUntilDate.setDate(validUntilDate.getDate() + Math.max(1, parseInt(validDays, 10) || 7));
    const yy = String(new Date().getFullYear()).slice(-2);
    const mm = String(new Date().getMonth() + 1).padStart(2, '0');
    const dd = String(new Date().getDate()).padStart(2, '0');
    const seq = String(101 + quotations.length).padStart(4, '0');

    const quote: Quotation = {
      id: generateSafeId('quote'),
      quoteNumber: `QT-${yy}${mm}${dd}-${seq}`,
      customerId: selectedCustomer.id,
      customerName:
        selectedCustomer.company && selectedCustomer.id !== 'cust-walkin'
          ? `${selectedCustomer.name} — ${selectedCustomer.company}`.slice(0, 120)
          : selectedCustomer.name.slice(0, 120),
      customerTier: selectedCustomer.tier,
      items: draftItems.slice(0, 50),
      taxMode,
      subtotal: draftTax.subtotal,
      totalTax: draftTax.totalTax,
      total: draftTax.total,
      validUntil: validUntilDate.toISOString().slice(0, 10),
      status: 'draft',
      notes: notes.trim().slice(0, 300),
      createdBy: (cashierName || 'Cashier').trim().slice(0, 80),
      createdAtIso: new Date().toISOString(),
    };
    onCreateQuotation(quote);
    setDraftItems([]);
    setNotes('');
    setCreateOpen(false);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 p-3 sm:p-4 gap-3 bg-[#F3F4F6] overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">
            Quotations &amp; Proforma Invoices
          </h1>
          <p className="text-xs text-slate-500">
            Prepare fleet and wholesale proforma quotes in GHS and convert approved quotes straight into POS Billing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setDraftItems([]);
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New Quotation
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 shrink-0">
        <div className="bg-white border border-gray-200 rounded p-3">
          <div className="text-[11px] text-slate-500">Open Pipeline Value</div>
          <div className="font-mono text-base font-bold tabular-nums text-slate-900 mt-1">
            {formatGHS(animPipeline)}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
            {stats.openCount} active quotation{stats.openCount === 1 ? '' : 's'}
          </div>
        </div>
        <div className="bg-white border border-gray-200 rounded p-3">
          <div className="text-[11px] text-slate-500">Approved (Ready to Bill)</div>
          <div className="font-mono text-base font-bold tabular-nums text-red-700 mt-1">
            {formatGHS(animApprovedVal)}
          </div>
        </div>
        <div className="bg-white border border-gray-200 rounded p-3">
          <div className="text-[11px] text-slate-500">Converted to Invoices</div>
          <div className="font-mono text-base font-bold tabular-nums text-slate-900 mt-1">
            {animConverted.toLocaleString('en-GH')}
          </div>
        </div>
        <div className="bg-white border border-gray-200 rounded p-3">
          <div className="text-[11px] text-slate-500">Total Quotations</div>
          <div className="font-mono text-base font-bold tabular-nums text-slate-900 mt-1">
            {animTotalQuotes.toLocaleString('en-GH')}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="shrink-0 bg-white border border-gray-200 rounded p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search quote #, customer, or notes..."
            className="w-full pl-8 pr-3 py-1.5 border border-gray-300 rounded text-xs"
          />
        </div>
        <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded border border-gray-200 w-full sm:w-auto overflow-x-auto no-scrollbar">
          {(['all', 'draft', 'sent', 'approved', 'converted', 'expired'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium capitalize whitespace-nowrap cursor-pointer ${
                statusFilter === st
                  ? 'bg-white text-slate-900 border border-gray-200 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 min-h-0 bg-white border border-gray-200 rounded overflow-hidden flex flex-col">
        <div className="flex-1 overflow-auto">
          <table className="w-full min-w-[680px] text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="py-2.5 pl-3 pr-2">Quote #</th>
                <th className="py-2.5 px-2">Customer &amp; Tier</th>
                <th className="py-2.5 px-2 text-center">Lines</th>
                <th className="py-2.5 px-2">Valid Until</th>
                <th className="py-2.5 px-2 text-right">Total (GHS)</th>
                <th className="py-2.5 px-2">Status</th>
                <th className="py-2.5 pl-2 pr-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    No quotations match your current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((q) => (
                  <tr key={q.id} className="hover:bg-gray-50">
                    <td className="py-2 pl-3 pr-2 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900">{q.quoteNumber}</div>
                      <div className="text-[10px] text-slate-500">
                        {formatShortDateTime(q.createdAtIso)}
                      </div>
                    </td>
                    <td className="py-2 px-2">
                      <div className="font-semibold text-slate-900">{q.customerName}</div>
                      <div className="text-[11px] text-slate-500">
                        {getTierLabel(q.customerTier)} · By {q.createdBy}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-center font-mono tabular-nums text-slate-700">
                      {q.items.length}
                    </td>
                    <td className="py-2 px-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                      {q.validUntil}
                    </td>
                    <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatGHS(q.total, false)}
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap">
                      <select
                        value={q.status}
                        disabled={q.status === 'converted'}
                        onChange={(e) => onUpdateStatus(q.id, e.target.value as QuotationStatus)}
                        aria-label={`Status for ${q.quoteNumber}`}
                        className={`text-[11px] font-semibold bg-white border border-gray-300 rounded px-1.5 py-0.5 capitalize ${STATUS_STYLE[q.status]}`}
                      >
                        <option value="draft">Draft</option>
                        <option value="sent">Sent</option>
                        <option value="approved">Approved</option>
                        <option value="converted">Converted</option>
                        <option value="expired">Expired</option>
                      </select>
                    </td>
                    <td className="py-2 pl-2 pr-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewQuote(q)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 text-slate-700 text-[11px] cursor-pointer"
                        >
                          <FileText className="w-3 h-3" />
                          View
                        </button>
                        {q.status !== 'converted' && (
                          <button
                            type="button"
                            onClick={() => onConvertToPos(q)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Bill
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteQuotation(q.id)}
                          className="p-1 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                          aria-label={`Delete ${q.quoteNumber}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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

      {/* Create Quotation Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-2.5 sm:p-4 no-print">
          <form
            onSubmit={handleSubmitQuote}
            className="bg-white border border-gray-200 rounded-md shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[92dvh]"
          >
            <div className="bg-white border-b border-gray-200 text-slate-900 px-4 py-3 flex items-center justify-between shrink-0">
              <h2 className="text-sm font-semibold">Create Proforma Quotation</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-700 mb-1">Customer Account</label>
                  <select
                    value={customerId}
                    onChange={(e) => {
                      setCustomerId(e.target.value);
                      setDraftItems([]);
                    }}
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded bg-white"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.company && c.id !== 'cust-walkin' ? `— ${c.company}` : ''} ({getTierLabel(c.tier)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Valid (Days)</label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={validDays}
                    onChange={(e) => setValidDays(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                  />
                </div>
              </div>

              {/* Item Picker */}
              <div className="bg-gray-50 border border-gray-200 rounded p-2.5 flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[200px]">
                  <label className="block font-medium text-slate-700 mb-1">Add Spare Part</label>
                  <select
                    value={selectedPartId}
                    onChange={(e) => setSelectedPartId(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded bg-white"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name} ({formatGHS(getUnitPrice(p, selectedCustomer?.tier ?? 'retail', 'single'))})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="w-20">
                  <label className="block font-medium text-slate-700 mb-1">Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={draftQty}
                    onChange={(e) => setDraftQty(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                  />
                </div>
                <button
                  type="button"
                  onClick={addDraftItem}
                  className="px-3 py-1.5 rounded bg-white border border-gray-300 hover:bg-gray-50 text-slate-800 font-semibold cursor-pointer"
                >
                  Add Line
                </button>
              </div>

              {/* Draft Lines */}
              <div className="border border-gray-200 rounded overflow-x-auto">
                <table className="w-full min-w-[440px] text-left border-collapse text-xs">
                  <thead className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="py-1.5 px-2.5">Item</th>
                      <th className="py-1.5 px-2 text-center">Qty</th>
                      <th className="py-1.5 px-2 text-right">Unit Price</th>
                      <th className="py-1.5 px-2 text-right">Line Total</th>
                      <th className="py-1.5 px-2 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {draftItems.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-slate-400">
                          No parts added to this quotation yet.
                        </td>
                      </tr>
                    ) : (
                      draftItems.map((it, idx) => (
                        <tr key={it.productId}>
                          <td className="py-1.5 px-2.5">
                            <span className="font-mono text-[10px] text-slate-500 mr-1.5">{it.sku}</span>
                            <span className="font-medium text-slate-900">{it.name}</span>
                          </td>
                          <td className="py-1.5 px-2 text-center font-mono tabular-nums">
                            {it.qty} {it.unitLabel}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                            {formatGHS(it.unitPrice, false)}
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono font-semibold tabular-nums">
                            {formatGHS(it.lineTotal, false)}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => setDraftItems((prev) => prev.filter((_, i) => i !== idx))}
                              className="text-slate-400 hover:text-red-700 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Tax Treatment</label>
                  <select
                    value={taxMode}
                    onChange={(e) => setTaxMode(e.target.value as TaxMode)}
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded bg-white"
                  >
                    <option value="exclusive">Exclusive (Add NHIL/GETFund/VAT)</option>
                    <option value="inclusive">Inclusive</option>
                    <option value="exempt">Exempt</option>
                  </select>
                </div>
                <div className="bg-red-50 border border-red-200 text-red-950 rounded p-2.5 flex items-center justify-between">
                  <span className="text-[11px] text-red-800 font-medium">Quote Total (GHS)</span>
                  <span className="font-mono text-base font-bold tabular-nums">
                    {formatGHS(draftTax.total)}
                  </span>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Notes / Delivery Terms</label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional payment terms, pickup deadline, or vehicle reference..."
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-3.5 py-1.5 rounded border border-gray-300 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={draftItems.length === 0}
                className="px-4 py-1.5 rounded bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white text-xs font-semibold cursor-pointer"
              >
                Save Quotation
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Preview Quotation Modal */}
      {previewQuote && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-white border border-gray-200 rounded-md shadow-xl w-full max-w-xl overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-white border-b border-gray-200 text-slate-900 px-4 py-3 flex items-center justify-between no-print">
              <h2 className="text-sm font-semibold">
                Proforma Quotation · {previewQuote.quoteNumber}
              </h2>
              <button
                type="button"
                onClick={() => setPreviewQuote(null)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div id="thermal-receipt-print-area" className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs text-slate-800">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 border-b border-gray-300 pb-3">
                <div className="flex items-start gap-3">
                  <img
                    src={companyProfile?.logoUrl || companyProfile?.logoDataUrl || APP_CONFIG.brandLogoUrl}
                    alt={settings.branchName}
                    className="w-14 h-14 object-contain rounded bg-white shrink-0"
                  />
                  <div>
                    <div className="text-base font-bold text-slate-900">{settings.branchName}</div>
                    <div className="text-[11px] text-slate-600">{settings.address}</div>
                    <div className="text-[11px] text-slate-600">
                      Tel: {settings.phone} {settings.tin ? `· TIN: ${settings.tin}` : ''}
                    </div>
                  </div>
                </div>
                <div className="sm:text-right font-mono">
                  <div className="text-xs font-bold text-slate-900">PROFORMA QUOTE</div>
                  <div className="text-[11px] text-slate-700">{previewQuote.quoteNumber}</div>
                  <div className="text-[10px] text-slate-500">Valid until: {previewQuote.validUntil}</div>
                </div>
              </div>
              <div className="text-[11px]">
                <span className="text-slate-500">Prepared for:</span>{' '}
                <strong className="text-slate-900">{previewQuote.customerName}</strong> (
                {getTierLabel(previewQuote.customerTier)} Tier)
              </div>
              <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left border-collapse border border-gray-200 text-[11px]">
                <thead className="bg-gray-50 border-b border-gray-200">
                  <tr>
                    <th className="py-1.5 px-2">SKU</th>
                    <th className="py-1.5 px-2">Description</th>
                    <th className="py-1.5 px-2 text-center">Qty</th>
                    <th className="py-1.5 px-2 text-right">Rate</th>
                    <th className="py-1.5 px-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {previewQuote.items.map((it, idx) => (
                    <tr key={`${it.productId}-${idx}`}>
                      <td className="py-1.5 px-2 font-mono">{it.sku}</td>
                      <td className="py-1.5 px-2 font-medium">{it.name}</td>
                      <td className="py-1.5 px-2 text-center font-mono tabular-nums">
                        {it.qty} {it.unitMode === 'pack' ? it.packUnitLabel : it.unitLabel}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                        {formatGHS(it.unitPrice, false)}
                      </td>
                      <td className="py-1.5 px-2 text-right font-mono font-semibold tabular-nums">
                        {formatGHS(it.lineTotal, false)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              <div className="flex justify-end">
                <div className="w-60 space-y-1 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Subtotal:</span>
                    <span className="font-mono tabular-nums">{formatGHS(previewQuote.subtotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Taxes ({previewQuote.taxMode}):</span>
                    <span className="font-mono tabular-nums">{formatGHS(previewQuote.totalTax)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm border-t border-gray-800 pt-1">
                    <span>TOTAL:</span>
                    <span className="font-mono tabular-nums">{formatGHS(previewQuote.total)}</span>
                  </div>
                </div>
              </div>
              {previewQuote.notes && (
                <div className="bg-gray-50 border border-gray-200 rounded p-2 text-[11px] text-slate-600">
                  <strong>Notes:</strong> {previewQuote.notes}
                </div>
              )}
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-gray-300 bg-white text-xs font-medium text-slate-700 hover:bg-gray-100 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Quote
              </button>
              {previewQuote.status !== 'converted' ? (
                <button
                  type="button"
                  onClick={() => {
                    onConvertToPos(previewQuote);
                    setPreviewQuote(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Convert to POS Cart
                </button>
              ) : (
                <span className="text-xs font-semibold text-emerald-700">Already converted</span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
