import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  PackagePlus,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { formatGHS, generateSafeId, isExpiringSoon } from '../lib/pricing';
import type { SparePart } from '../types/pos';
import type { NotifyFn } from './ToastContainer';

interface InventoryViewProps {
  products: SparePart[];
  onSaveProduct: (product: SparePart, isNew: boolean) => void;
  onQuickRestock: (productId: string, addPieces: number, newBatch?: string) => void;
  onNotify?: NotifyFn;
}

type StockFilter = 'all' | 'low' | 'out' | 'expiring';

const EMPTY_PART: Omit<SparePart, 'id'> = {
  sku: '',
  name: '',
  category: 'Filters',
  brand: '',
  fitment: '',
  unitLabel: 'Pc',
  packUnitLabel: 'Box',
  packSize: 6,
  retailPrice: 0,
  wholesalePrice: 0,
  fleetPrice: 0,
  distributorPrice: 0,
  costPrice: 0,
  batchNumber: '',
  binLocation: '',
  stockPieces: 0,
  lowStockThreshold: 8,
  expiryDate: '',
  isQuickPick: false,
};

export function InventoryView({
  products,
  onSaveProduct,
  onQuickRestock,
  onNotify,
}: InventoryViewProps) {
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [sortBy, setSortBy] = useState<'name' | 'stock' | 'price'>('stock');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [restockTarget, setRestockTarget] = useState<SparePart | null>(null);
  const [restockQty, setRestockQty] = useState('12');
  const [restockBatch, setRestockBatch] = useState('');

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<Omit<SparePart, 'id'>>(EMPTY_PART);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(products.map((p) => p.category))).sort();
    return ['All', ...cats];
  }, [products]);

  const counts = useMemo(() => {
    const low = products.filter((p) => p.stockPieces > 0 && p.stockPieces <= p.lowStockThreshold).length;
    const out = products.filter((p) => p.stockPieces <= 0).length;
    const expiring = products.filter((p) => isExpiringSoon(p.expiryDate)).length;
    return { all: products.length, low, out, expiring, totalAlerts: low + out };
  }, [products]);

  const lastAlertToastRef = useRef<string>('');
  useEffect(() => {
    if (!onNotify || counts.totalAlerts === 0) {
      lastAlertToastRef.current = '';
      return;
    }
    const key = `${counts.out}-${counts.low}`;
    if (lastAlertToastRef.current === key) return;
    lastAlertToastRef.current = key;
    onNotify(
      `${counts.totalAlerts} item${counts.totalAlerts === 1 ? '' : 's'} require reorder attention (${counts.out} out of stock, ${counts.low} below threshold).`,
      'warning',
      {
        title: 'Low Stock Alert',
        dedupeKey: 'inventory-low-stock',
        durationMs: 7000,
        action: {
          label: 'View Low-Stock Alerts',
          onClick: () => setStockFilter('low'),
        },
      }
    );
  }, [counts.totalAlerts, counts.out, counts.low, onNotify]);

  const stockTotals = useMemo(() => {
    let totalQty = 0;
    let totalCostValue = 0;
    let totalRetailValue = 0;
    for (const p of products) {
      const qty = Math.max(0, p.stockPieces);
      totalQty += qty;
      totalCostValue += qty * p.costPrice;
      totalRetailValue += qty * p.retailPrice;
    }
    const totalProfit = totalRetailValue - totalCostValue;
    const marginPct = totalRetailValue > 0 ? (totalProfit / totalRetailValue) * 100 : 0;
    return { totalQty, totalCostValue, totalRetailValue, totalProfit, marginPct };
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
        if (stockFilter === 'low' && !(p.stockPieces <= p.lowStockThreshold)) return false;
        if (stockFilter === 'out' && p.stockPieces > 0) return false;
        if (stockFilter === 'expiring' && !isExpiringSoon(p.expiryDate)) return false;
        if (!q) return true;
        return (
          p.sku.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.batchNumber.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.fitment.toLowerCase().includes(q) ||
          p.binLocation.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortBy === 'name') cmp = a.name.localeCompare(b.name);
        else if (sortBy === 'stock') cmp = a.stockPieces - b.stockPieces;
        else cmp = a.retailPrice - b.retailPrice;
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [products, search, categoryFilter, stockFilter, sortBy, sortDir]);

  const filteredTotals = useMemo(() => {
    let qty = 0;
    let profit = 0;
    for (const p of filtered) {
      const pieces = Math.max(0, p.stockPieces);
      qty += pieces;
      profit += pieces * (p.retailPrice - p.costPrice);
    }
    return { qty, profit };
  }, [filtered]);
  const isFilteredView = filtered.length !== products.length;

  const toggleSort = (col: 'name' | 'stock' | 'price') => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir('asc');
    }
  };

  const openAddModal = () => {
    setEditingId(null);
    setFormState(EMPTY_PART);
    setEditModalOpen(true);
  };

  const openEditModal = (part: SparePart) => {
    setEditingId(part.id);
    const { id: _ignored, ...rest } = part;
    setFormState(rest);
    setEditModalOpen(true);
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSku = formState.sku.trim().toUpperCase().slice(0, 40);
    const cleanName = formState.name.trim().slice(0, 140);
    const cleanBatch = formState.batchNumber.trim().toUpperCase().slice(0, 40);
    if (cleanSku.length < 2) {
      onNotify?.('SKU must be at least 2 characters.', 'error');
      return;
    }
    if (cleanName.length < 2) {
      onNotify?.('Part name must be at least 2 characters.', 'error');
      return;
    }
    if (!cleanBatch) {
      onNotify?.('Batch / Lot number is required.', 'error');
      return;
    }
    const cleanCategory = (formState.category.trim().length >= 2 ? formState.category.trim() : 'General').slice(0, 60);
    const product: SparePart = {
      id: editingId ?? generateSafeId('part'),
      ...formState,
      sku: cleanSku,
      name: cleanName,
      category: cleanCategory,
      brand: (formState.brand.trim() || 'OEM').slice(0, 60),
      fitment: formState.fitment.trim().slice(0, 120),
      unitLabel: (formState.unitLabel.trim() || 'Pc').slice(0, 24),
      packUnitLabel: (formState.packUnitLabel.trim() || 'Box').slice(0, 24),
      packSize: Math.min(1000, Math.max(1, Math.round(Number(formState.packSize) || 1))),
      retailPrice: Math.max(0, Number(formState.retailPrice) || 0),
      wholesalePrice: Math.max(0, Number(formState.wholesalePrice) || 0),
      fleetPrice: Math.max(0, Number(formState.fleetPrice) || 0),
      distributorPrice: Math.max(0, Number(formState.distributorPrice) || 0),
      costPrice: Math.max(0, Number(formState.costPrice) || 0),
      batchNumber: cleanBatch,
      binLocation: formState.binLocation.trim().slice(0, 30),
      stockPieces: Math.min(1000000, Math.max(0, Math.round(Number(formState.stockPieces) || 0))),
      lowStockThreshold: Math.min(100000, Math.max(0, Math.round(Number(formState.lowStockThreshold) || 0))),
      expiryDate: formState.expiryDate.trim().slice(0, 20),
    };
    onSaveProduct(product, !editingId);
    setEditModalOpen(false);
  };

  const handleConfirmRestock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockTarget) return;
    const qty = parseInt(restockQty, 10);
    if (Number.isNaN(qty) || qty <= 0) return;
    if (restockTarget.stockPieces + qty > 1000000) {
      onNotify?.('Total stock cannot exceed 1,000,000 pieces.', 'error');
      return;
    }
    onQuickRestock(restockTarget.id, qty, restockBatch.trim().slice(0, 40) || undefined);
    setRestockTarget(null);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 p-3 sm:p-4 gap-3 bg-[#F3F4F6] overflow-hidden">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">
            Spare Part Inventory &amp; Batch Ledger
          </h1>
          <p className="text-xs text-slate-500">
            Track piece stock counts, batch/lot numbers, bin locations, and low-stock reorder thresholds.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add Spare Part
        </button>
      </div>

      {/* Stock Totals & Profit KPI Strip */}
      <div className="shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-white border border-gray-200 rounded px-3.5 py-2.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
            Total Stock Quantity
          </div>
          <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
            {stockTotals.totalQty.toLocaleString('en-GH')}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {products.length.toLocaleString('en-GH')} SKU{products.length === 1 ? '' : 's'}
            {isFilteredView ? ` · ${filteredTotals.qty.toLocaleString('en-GH')} shown` : ' in stock'}
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded px-3.5 py-2.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
            Stock Cost Value
          </div>
          <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatGHS(stockTotals.totalCostValue)}
          </div>
          <div className="text-[11px] text-slate-500">At unit cost price</div>
        </div>

        <div className="bg-white border border-gray-200 rounded px-3.5 py-2.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
            Retail Stock Value
          </div>
          <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatGHS(stockTotals.totalRetailValue)}
          </div>
          <div className="text-[11px] text-slate-500">Potential gross sales</div>
        </div>

        <div className="bg-white border border-gray-200 rounded px-3.5 py-2.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
            Total Profit (Based on Stock)
          </div>
          <div
            className={`text-lg sm:text-xl font-extrabold font-mono tabular-nums mt-0.5 ${
              stockTotals.totalProfit < 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {formatGHS(stockTotals.totalProfit)}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {stockTotals.marginPct.toFixed(1)}% margin
            {isFilteredView ? ` · ${formatGHS(filteredTotals.profit)} shown` : ''}
          </div>
        </div>
      </div>

      {/* Search & Filter Controls */}
      <div className="shrink-0 bg-white border border-gray-200 rounded p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU, part name, batch #, brand, bin..."
              className="w-full pl-8 pr-3 py-1.5 border border-gray-300 rounded text-xs text-slate-900"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="px-2.5 py-1.5 border border-gray-300 rounded text-xs bg-white text-slate-800"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Categories' : c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded border border-gray-200 w-full sm:w-auto overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'low', label: `Low Stock (${counts.totalAlerts})` },
              { id: 'out', label: `Out (${counts.out})` },
              { id: 'expiring', label: `Expiring (${counts.expiring})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStockFilter(tab.id)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                stockFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs border border-gray-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* High-Density Inventory Table */}
      <div className="flex-1 min-h-0 bg-white border border-gray-200 rounded overflow-hidden flex flex-col">
        <div className="flex-1 overflow-auto">
          <table className="w-full min-w-[880px] text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
              <tr>
                <th className="py-2.5 pl-3 pr-2 whitespace-nowrap">SKU</th>
                <th className="py-2.5 px-2">
                  <button
                    type="button"
                    onClick={() => toggleSort('name')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Spare Part &amp; Fitment
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-2 whitespace-nowrap">Batch / Lot #</th>
                <th className="py-2.5 px-2 whitespace-nowrap">Bin</th>
                <th className="py-2.5 px-2 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('stock')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Piece Stock
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-2 text-right whitespace-nowrap">Threshold</th>
                <th className="py-2.5 px-2 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('price')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    Retail (GHS)
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-2.5 px-2 text-right whitespace-nowrap">Wholesale</th>
                <th className="py-2.5 px-2 text-right whitespace-nowrap">Est. Profit</th>
                <th className="py-2.5 px-2 whitespace-nowrap">Status</th>
                <th className="py-2.5 pl-2 pr-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-slate-500">
                    No spare parts match your current search or stock filter.
                  </td>
                </tr>
              ) : (
                filtered.map((part) => {
                  const isOut = part.stockPieces <= 0;
                  const isCritical = !isOut && part.stockPieces <= Math.max(2, Math.floor(part.lowStockThreshold / 2));
                  const isLow = !isOut && part.stockPieces <= part.lowStockThreshold;
                  const expiring = isExpiringSoon(part.expiryDate);

                  return (
                    <tr
                      key={part.id}
                      className={`hover:bg-gray-50 transition-colors ${
                        isOut ? 'bg-red-50/40' : isLow ? 'bg-amber-50/30' : ''
                      }`}
                    >
                      <td className="py-2 pl-3 pr-2 font-mono text-[11px] font-semibold text-slate-800 whitespace-nowrap">
                        {part.sku}
                      </td>
                      <td className="py-2 px-2">
                        <div className="font-semibold text-slate-900">{part.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {part.brand} · {part.category}
                          {part.fitment ? ` · ${part.fitment}` : ''}
                          {part.expiryDate && (
                            <span className={expiring ? 'text-red-700 font-medium' : ''}>
                              {' '}· Exp: {part.expiryDate}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] text-slate-800 whitespace-nowrap">
                        {part.batchNumber}
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {part.binLocation || '—'}
                      </td>
                      <td className="py-2 px-2 text-right whitespace-nowrap">
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            isOut || isLow ? 'text-red-700' : 'text-slate-900'
                          }`}
                        >
                          {part.stockPieces}
                        </span>{' '}
                        <span className="text-[11px] text-slate-500">{part.unitLabel}s</span>
                        <div className="text-[10px] text-slate-400">
                          1 {part.packUnitLabel} = {part.packSize}x
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {part.lowStockThreshold}
                      </td>
                      <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatGHS(part.retailPrice, false)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatGHS(part.wholesalePrice, false)}
                      </td>
                      <td
                        className={`py-2 px-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          part.retailPrice - part.costPrice < 0
                            ? 'text-red-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {formatGHS(Math.max(0, part.stockPieces) * (part.retailPrice - part.costPrice), false)}
                      </td>
                      <td className="py-2 px-2 whitespace-nowrap text-[11px] font-semibold">
                        {isOut ? (
                          <span className="text-red-700">Out of Stock</span>
                        ) : isCritical ? (
                          <span className="text-red-700">Critical Low</span>
                        ) : isLow ? (
                          <span className="text-amber-700">Low Stock</span>
                        ) : (
                          <span className="text-emerald-700">In Stock</span>
                        )}
                      </td>
                      <td className="py-2 pl-2 pr-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRestockTarget(part);
                              setRestockQty(String(Math.max(part.packSize, 10)));
                              setRestockBatch(part.batchNumber);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-50 hover:bg-red-100 border border-red-200 text-red-800 text-[11px] font-medium cursor-pointer"
                          >
                            <PackagePlus className="w-3 h-3" />
                            Restock
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(part)}
                            className="px-2 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 text-slate-700 text-[11px] font-medium cursor-pointer"
                          >
                            Edit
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

      {/* Restock Modal */}
      {restockTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-2.5 sm:p-4">
          <form
            onSubmit={handleConfirmRestock}
            className="bg-white border border-gray-200 rounded-md shadow-xl w-full max-w-sm overflow-hidden max-h-[92dvh] flex flex-col"
          >
            <div className="bg-white border-b border-gray-200 text-slate-900 px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Restock Batch</h2>
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <div className="font-semibold text-slate-900">{restockTarget.name}</div>
                <div className="text-slate-500 font-mono">
                  {restockTarget.sku} · Current: {restockTarget.stockPieces} {restockTarget.unitLabel}s
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Quantity to Add ({restockTarget.unitLabel}s)
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={restockQty}
                  onChange={(e) => setRestockQty(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded font-mono text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Batch / Lot Number
                </label>
                <input
                  type="text"
                  required
                  value={restockBatch}
                  onChange={(e) => setRestockBatch(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded font-mono text-xs"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="px-3 py-1.5 rounded border border-gray-300 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Restock
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Spare Part Modal */}
      {editModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-2.5 sm:p-4">
          <form
            onSubmit={handleSaveForm}
            className="bg-white border border-gray-200 rounded-md shadow-xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[92dvh]"
          >
            <div className="bg-white border-b border-gray-200 text-slate-900 px-4 py-3 flex items-center justify-between shrink-0">
              <h2 className="text-sm font-semibold">
                {editingId ? 'Edit Spare Part' : 'Add New Spare Part'}
              </h2>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">SKU *</label>
                <input
                  required
                  minLength={2}
                  maxLength={40}
                  value={formState.sku}
                  onChange={(e) => setFormState({ ...formState, sku: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Batch / Lot # *</label>
                <input
                  required
                  minLength={1}
                  maxLength={40}
                  value={formState.batchNumber}
                  onChange={(e) => setFormState({ ...formState, batchNumber: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Part Name *</label>
                <input
                  required
                  minLength={2}
                  maxLength={140}
                  value={formState.name}
                  onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Brand</label>
                <input
                  maxLength={60}
                  value={formState.brand}
                  onChange={(e) => setFormState({ ...formState, brand: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Category</label>
                <input
                  minLength={2}
                  maxLength={60}
                  value={formState.category}
                  onChange={(e) => setFormState({ ...formState, category: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Vehicle / Machine Fitment</label>
                <input
                  maxLength={120}
                  value={formState.fitment}
                  onChange={(e) => setFormState({ ...formState, fitment: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Single Unit Label</label>
                <input
                  maxLength={24}
                  value={formState.unitLabel}
                  onChange={(e) => setFormState({ ...formState, unitLabel: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Pack Label</label>
                  <input
                    maxLength={24}
                    value={formState.packUnitLabel}
                    onChange={(e) => setFormState({ ...formState, packUnitLabel: e.target.value })}
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Pack Size</label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={formState.packSize}
                    onChange={(e) =>
                      setFormState({ ...formState, packSize: Math.min(1000, Math.max(1, parseInt(e.target.value, 10) || 1)) })
                    }
                    className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Retail Price (GHS)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formState.retailPrice}
                  onChange={(e) => setFormState({ ...formState, retailPrice: parseFloat(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Wholesale Price (GHS)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formState.wholesalePrice}
                  onChange={(e) => setFormState({ ...formState, wholesalePrice: parseFloat(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Fleet Price (GHS)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formState.fleetPrice}
                  onChange={(e) => setFormState({ ...formState, fleetPrice: parseFloat(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Distributor Price (GHS)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formState.distributorPrice}
                  onChange={(e) => setFormState({ ...formState, distributorPrice: parseFloat(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Piece Stock Count</label>
                <input
                  type="number"
                  min={0}
                  max={1000000}
                  value={formState.stockPieces}
                  onChange={(e) => setFormState({ ...formState, stockPieces: Math.min(1000000, Math.max(0, parseInt(e.target.value, 10) || 0)) })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Low-Stock Threshold</label>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  value={formState.lowStockThreshold}
                  onChange={(e) =>
                    setFormState({ ...formState, lowStockThreshold: Math.min(100000, Math.max(0, parseInt(e.target.value, 10) || 0)) })
                  }
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Cost Price (GHS)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formState.costPrice}
                  onChange={(e) => setFormState({ ...formState, costPrice: parseFloat(e.target.value) || 0 })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Bin Location</label>
                <input
                  maxLength={30}
                  value={formState.binLocation}
                  onChange={(e) => setFormState({ ...formState, binLocation: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Expiry Date (optional)</label>
                <input
                  type="date"
                  value={formState.expiryDate}
                  onChange={(e) => setFormState({ ...formState, expiryDate: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded font-mono"
                />
              </div>
              <div className="flex items-center gap-2 pt-5">
                <input
                  id="quick-pick-check"
                  type="checkbox"
                  checked={formState.isQuickPick}
                  onChange={(e) => setFormState({ ...formState, isQuickPick: e.target.checked })}
                />
                <label htmlFor="quick-pick-check" className="font-medium text-slate-700">
                  Show in POS Quick-Pick Grid
                </label>
              </div>
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="px-3.5 py-1.5 rounded border border-gray-300 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Spare Part
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
