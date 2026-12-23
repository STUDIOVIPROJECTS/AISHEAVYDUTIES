import { type KeyboardEvent, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Minus,
  PauseCircle,
  Percent,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import {
  calculateGhanaTaxes,
  formatGHS,
  getEffectivePieces,
  getTierLabel,
  getUnitPrice,
  isExpiringSoon,
} from '../lib/pricing';
import type {
  CartItem,
  Customer,
  DiscountMode,
  SparePart,
  StoreSettings,
  TaxMode,
} from '../types/pos';

interface PosBillingViewProps {
  products: SparePart[];
  customers: Customer[];
  selectedCustomer: Customer;
  cart: CartItem[];
  discountMode: DiscountMode;
  discountValue: number;
  taxMode: TaxMode;
  settings: StoreSettings;
  searchInputRef: RefObject<HTMLInputElement | null>;
  discountInputRef: RefObject<HTMLInputElement | null>;
  onSelectCustomer: (customerId: string) => void;
  onAddProduct: (product: SparePart, unitMode?: 'single' | 'pack') => void;
  onUpdateQty: (index: number, qty: number) => void;
  onUpdateUnitPrice: (index: number, unitPrice: number) => void;
  onToggleUnit: (index: number) => void;
  onSelectBatch: (index: number, batchNumber: string) => void;
  onRemoveItem: (index: number) => void;
  onChangeDiscountMode: (mode: DiscountMode) => void;
  onChangeDiscountValue: (value: number) => void;
  onChangeTaxMode: (mode: TaxMode) => void;
  onHoldCart: () => void;
  onOpenCheckout: () => void;
  onClearCart: () => void;
  clearConfirmPending: boolean;
}

export function PosBillingView({
  products,
  customers,
  selectedCustomer,
  cart,
  discountMode,
  discountValue,
  taxMode,
  settings,
  searchInputRef,
  discountInputRef,
  onSelectCustomer,
  onAddProduct,
  onUpdateQty,
  onUpdateUnitPrice,
  onToggleUnit,
  onSelectBatch,
  onRemoveItem,
  onChangeDiscountMode,
  onChangeDiscountValue,
  onChangeTaxMode,
  onHoldCart,
  onOpenCheckout,
  onClearCart,
  clearConfirmPending,
}: PosBillingViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showTaxDetails, setShowTaxDetails] = useState(true);
  const [quickPickFilter, setQuickPickFilter] = useState<string>('All');
  const [mobilePane, setMobilePane] = useState<'cart' | 'checkout'>('cart');
  const [editingPriceKey, setEditingPriceKey] = useState<string | null>(null);
  const [editingPriceDraft, setEditingPriceDraft] = useState<string>('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches) {
      searchInputRef.current?.focus();
    }
  }, [searchInputRef]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter(
        (p) =>
          p.sku.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          p.batchNumber.toLowerCase().includes(q) ||
          p.fitment.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [products, searchQuery]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(products.filter((p) => p.isQuickPick).map((p) => p.category)));
    return ['All', ...cats];
  }, [products]);

  const quickPickProducts = useMemo(() => {
    const base = products.filter((p) => p.isQuickPick);
    const filtered =
      quickPickFilter === 'All'
        ? base
        : base.filter((p) => p.category === quickPickFilter);
    return filtered.slice(0, 10);
  }, [products, quickPickFilter]);

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.lineTotal, 0),
    [cart]
  );

  const totalPiecesInCart = useMemo(
    () => cart.reduce((sum, item) => sum + getEffectivePieces(item), 0),
    [cart]
  );

  const taxBreakdown = useMemo(
    () => calculateGhanaTaxes(subtotal, discountMode, discountValue, taxMode, settings),
    [subtotal, discountMode, discountValue, taxMode, settings]
  );

  const handleSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!searchResults.length) {
      if (e.key === 'Enter' && searchQuery.trim()) {
        const exact = products.find(
          (p) => p.sku.toLowerCase() === searchQuery.trim().toLowerCase()
        );
        if (exact) {
          onAddProduct(exact);
          setSearchQuery('');
          setShowDropdown(false);
        }
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setShowDropdown(true);
      setHighlightIndex((prev) => (prev + 1) % searchResults.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((prev) => (prev - 1 + searchResults.length) % searchResults.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const q = searchQuery.trim().toLowerCase();
      const exactMatch = products.find((p) => p.sku.toLowerCase() === q);
      const chosen = exactMatch ?? searchResults[highlightIndex] ?? searchResults[0];
      if (chosen) {
        onAddProduct(chosen);
        setSearchQuery('');
        setShowDropdown(false);
        setHighlightIndex(0);
      }
    } else if (e.key === 'Escape') {
      setShowDropdown(false);
    }
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col lg:flex-row overflow-hidden bg-[#F3F4F6]">
      {/* Mobile / Portrait Tablet Pane Switcher (< lg) */}
      <div className="lg:hidden shrink-0 bg-white border-b border-gray-200 px-3 py-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setMobilePane('cart')}
          className={`flex-1 h-10 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            mobilePane === 'cart'
              ? 'bg-red-600 text-white'
              : 'bg-gray-100 text-slate-700 hover:bg-gray-200'
          }`}
        >
          Parts &amp; Cart ({cart.length})
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('checkout')}
          className={`flex-1 h-10 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
            mobilePane === 'checkout'
              ? 'bg-red-600 text-white'
              : 'bg-gray-100 text-slate-700 hover:bg-gray-200'
          }`}
        >
          Summary · {formatGHS(taxBreakdown.total)}
        </button>
      </div>

      {/* LEFT / CENTER MAIN ZONE (70% on lg+) */}
      <section
        className={`${
          mobilePane === 'cart' ? 'flex' : 'hidden'
        } lg:flex flex-1 min-w-0 lg:basis-[70%] flex-col p-2.5 sm:p-3 gap-2.5 overflow-y-auto lg:overflow-hidden`}
      >
        {/* Top SKU / Product Search Bar */}
        <div className="relative shrink-0" ref={dropdownRef}>
          <div className="flex items-center bg-white border border-gray-300 rounded focus-within:border-red-600 focus-within:ring-1 focus-within:ring-red-600 transition-colors">
            <Search className="w-4 h-4 text-slate-400 ml-3 shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setHighlightIndex(0);
                setShowDropdown(true);
              }}
              onFocus={() => searchQuery.trim() && setShowDropdown(true)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Scan barcode or search SKU, part name, brand, fitment, or batch # (Enter to add)..."
              className="w-full px-3 py-2.5 text-sm bg-transparent text-slate-900 placeholder:text-slate-400 focus:outline-none"
              autoComplete="off"
              spellCheck={false}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setShowDropdown(false);
                  searchInputRef.current?.focus();
                }}
                className="p-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <div className="hidden sm:flex items-center gap-1 pr-3 pl-2 border-l border-gray-200 text-[11px] font-mono text-slate-500 whitespace-nowrap">
              <span>Enter</span>
              <span>to add</span>
            </div>
          </div>

          {/* Search dropdown results */}
          {showDropdown && searchQuery.trim() && (
            <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-300 rounded shadow-lg max-h-[300px] overflow-y-auto">
              {searchResults.length === 0 ? (
                <div className="px-4 py-3 text-sm text-slate-500">
                  No spare part matches &ldquo;{searchQuery}&rdquo;. Check SKU or batch number.
                </div>
              ) : (
                searchResults.map((part, idx) => {
                  const tierPrice = getUnitPrice(part, selectedCustomer.tier, 'single');
                  const isLow = part.stockPieces <= part.lowStockThreshold;
                  const out = part.stockPieces <= 0;
                  return (
                    <button
                      key={part.id}
                      type="button"
                      onMouseEnter={() => setHighlightIndex(idx)}
                      onClick={() => {
                        onAddProduct(part);
                        setSearchQuery('');
                        setShowDropdown(false);
                        searchInputRef.current?.focus();
                      }}
                      className={`w-full px-3 py-2 flex items-center justify-between gap-3 text-left border-b last:border-b-0 border-gray-100 transition-colors cursor-pointer ${
                        idx === highlightIndex ? 'bg-red-50' : 'hover:bg-gray-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-700">
                            {part.sku}
                          </span>
                          <span className="text-sm font-medium text-slate-900 truncate">
                            {part.name}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                          <span>{part.brand}</span>
                          <span aria-hidden="true">·</span>
                          <span>Batch: {part.batchNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span>Bin: {part.binLocation}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-medium tabular-nums ${
                              out || isLow ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {out
                              ? 'Out of stock'
                              : `In Stock: ${part.stockPieces} ${part.unitLabel}s`}
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {formatGHS(tierPrice)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          per {part.unitLabel} ({part.packUnitLabel}: {part.packSize}x)
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* High-Density Cart Data Table */}
        <div className="flex-1 min-h-[210px] bg-white border border-gray-200 rounded flex flex-col overflow-hidden">
          <div className="px-3 py-1.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between text-xs text-slate-600 shrink-0">
            <span className="font-semibold text-slate-800">Active Billing Cart</span>
            <div className="flex items-center gap-2 font-mono tabular-nums text-[11px]">
              <span>{cart.length} lines</span>
              <span aria-hidden="true">·</span>
              <span>{totalPiecesInCart} total pcs</span>
              <span aria-hidden="true">·</span>
              <span className="text-red-700 font-medium">
                {getTierLabel(selectedCustomer.tier)} Tier
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-auto">
            <table className="w-full min-w-[660px] text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="py-2 pl-3 pr-2 w-8">#</th>
                  <th className="py-2 px-2">Item Name &amp; SKU</th>
                  <th className="py-2 px-2 w-[170px]">Batch / Unit Toggle</th>
                  <th className="py-2 px-2 w-[112px] text-center">Qty</th>
                  <th className="py-2 px-2 w-[112px] text-right">Unit Price</th>
                  <th className="py-2 px-2 w-[118px] text-right">Line Total</th>
                  <th className="py-2 pl-1 pr-3 w-9 text-center">Del</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 text-xs">
                {cart.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 px-4 text-center">
                      <div className="text-sm font-medium text-slate-700 mb-1">
                        Cart is empty
                      </div>
                      <p className="text-xs text-slate-500">
                        Scan a barcode, search a SKU above and press{' '}
                        <kbd className="px-1.5 py-0.5 bg-gray-100 border border-gray-300 rounded font-mono text-[10px]">
                          Enter
                        </kbd>
                        , or click a fast-moving spare part tile below.
                      </p>
                    </td>
                  </tr>
                ) : (
                  cart.map((item, idx) => {
                    const livePart = products.find((p) => p.id === item.productId);
                    const liveStock = livePart?.stockPieces ?? item.availableStockPieces;
                    const effectivePieces = getEffectivePieces(item);
                    const overStock = effectivePieces > liveStock;
                    const lowStock = liveStock <= item.lowStockThreshold;
                    const expiring = isExpiringSoon(item.expiryDate);
                    const batchOptions = Array.from(
                      new Set([item.batchNumber, `${item.batchNumber}-A`, `${item.batchNumber}-RES`])
                    );

                    return (
                      <tr
                        key={`${item.productId}-${idx}`}
                        className={`hover:bg-gray-50/80 transition-colors ${
                          overStock ? 'bg-red-50/50' : ''
                        }`}
                      >
                        <td className="py-2 pl-3 pr-2 font-mono text-slate-500 tabular-nums align-top">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-2 align-top">
                          <div className="flex items-baseline gap-2">
                            <span className="font-semibold text-slate-900 leading-snug">
                              {item.name}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 shrink-0">
                              {item.sku}
                            </span>
                          </div>
                          {/* Inline Stock Helper directly beneath item name */}
                          <div
                            className={`text-[11px] mt-0.5 flex flex-wrap items-center gap-x-1.5 tabular-nums ${
                              overStock || lowStock ? 'text-red-700 font-medium' : 'text-slate-500'
                            }`}
                          >
                            {(overStock || lowStock) && (
                              <AlertCircle className="w-3 h-3 shrink-0 inline" />
                            )}
                            <span>
                              In Stock: {liveStock} {item.unitLabel}s
                            </span>
                            <span aria-hidden="true">|</span>
                            <span>Batch: {item.batchNumber}</span>
                            <span aria-hidden="true">|</span>
                            <span>Bin: {item.binLocation}</span>
                            {item.unitMode === 'pack' && (
                              <>
                                <span aria-hidden="true">|</span>
                                <span className="text-slate-700 font-medium">
                                  Deducts {effectivePieces} {item.unitLabel}s
                                </span>
                              </>
                            )}
                            {expiring && item.expiryDate && (
                              <>
                                <span aria-hidden="true">|</span>
                                <span className="text-red-700 font-medium">
                                  Exp: {item.expiryDate}
                                </span>
                              </>
                            )}
                            {overStock && (
                              <span className="text-red-700 font-semibold">
                                — Exceeds stock!
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 align-top">
                          <div className="flex items-center gap-1.5">
                            <select
                              value={item.batchNumber}
                              onChange={(e) => onSelectBatch(idx, e.target.value)}
                              aria-label={`Batch for ${item.name}`}
                              className="font-mono text-[11px] bg-white border border-gray-300 rounded px-1.5 py-1 text-slate-800 max-w-[82px]"
                            >
                              {batchOptions.map((batch) => (
                                <option key={batch} value={batch}>
                                  {batch}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => onToggleUnit(idx)}
                              title={`Switch between single ${item.unitLabel} and ${item.packUnitLabel} (${item.packSize} ${item.unitLabel}s)`}
                              className={`px-2 py-1 rounded text-[11px] font-medium border whitespace-nowrap transition-colors cursor-pointer ${
                                item.unitMode === 'pack'
                                  ? 'bg-red-600 border-red-600 text-white'
                                  : 'bg-gray-100 border-gray-300 text-slate-700 hover:bg-gray-200'
                              }`}
                            >
                              {item.unitMode === 'single'
                                ? item.unitLabel
                                : `${item.packUnitLabel} ×${item.packSize}`}
                            </button>
                          </div>
                        </td>
                        <td className="py-2 px-2 align-top">
                          <div className="inline-flex items-center border border-gray-300 rounded bg-white">
                            <button
                              type="button"
                              onClick={() => onUpdateQty(idx, item.qty - 1)}
                              className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-gray-100 hover:text-slate-900 cursor-pointer"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={9999}
                              value={item.qty}
                              onChange={(e) => {
                                const val = parseInt(e.target.value, 10);
                                if (!Number.isNaN(val) && val >= 1) {
                                  onUpdateQty(idx, val);
                                }
                              }}
                              className="w-11 h-7 text-center font-mono text-xs font-semibold text-slate-900 border-x border-gray-200 focus:outline-none tabular-nums"
                              aria-label={`Quantity for ${item.name}`}
                            />
                            <button
                              type="button"
                              onClick={() => onUpdateQty(idx, item.qty + 1)}
                              className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-gray-100 hover:text-slate-900 cursor-pointer"
                              aria-label="Increase quantity"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right align-top">
                          {(() => {
                            const rowKey = `${item.productId}-${idx}`;
                            const isEditing = editingPriceKey === rowKey;
                            const hasOverride =
                              typeof item.originalUnitPrice === 'number' &&
                              Math.abs(item.unitPrice - item.originalUnitPrice) >= 0.005;
                            const isLower =
                              hasOverride && item.unitPrice < (item.originalUnitPrice ?? 0);
                            return (
                              <div className="flex flex-col items-end gap-0.5">
                                <input
                                  type="number"
                                  min={0}
                                  max={50000000}
                                  step="0.01"
                                  value={isEditing ? editingPriceDraft : item.unitPrice}
                                  onFocus={() => {
                                    setEditingPriceKey(rowKey);
                                    setEditingPriceDraft(String(item.unitPrice));
                                  }}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setEditingPriceDraft(raw);
                                    const parsed = parseFloat(raw);
                                    if (!Number.isNaN(parsed) && parsed >= 0) {
                                      onUpdateUnitPrice(idx, parsed);
                                    }
                                  }}
                                  onBlur={() => {
                                    const parsed = parseFloat(editingPriceDraft);
                                    if (!Number.isNaN(parsed) && parsed >= 0) {
                                      onUpdateUnitPrice(idx, parsed);
                                    }
                                    setEditingPriceKey(null);
                                  }}
                                  aria-label={`Unit price for ${item.name}`}
                                  className={`w-[88px] h-7 px-1.5 text-right font-mono text-xs font-semibold tabular-nums rounded border bg-white focus:outline-none focus:ring-1 ${
                                    hasOverride
                                      ? isLower
                                        ? 'border-amber-400 text-amber-900 bg-amber-50/40 focus:border-amber-500 focus:ring-amber-400'
                                        : 'border-emerald-400 text-emerald-900 bg-emerald-50/40 focus:border-emerald-500 focus:ring-emerald-400'
                                      : 'border-gray-300 text-slate-800 focus:border-red-600 focus:ring-red-600'
                                  }`}
                                />
                                {hasOverride && item.originalUnitPrice !== undefined && (
                                  <div className="inline-flex items-center gap-1 text-[10px] font-mono tabular-nums whitespace-nowrap">
                                    <span
                                      className={
                                        isLower ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'
                                      }
                                    >
                                      Std {formatGHS(item.originalUnitPrice, false)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => onUpdateUnitPrice(idx, item.originalUnitPrice!)}
                                      title="Reset to standard price"
                                      aria-label={`Reset price for ${item.name}`}
                                      className="p-0.5 text-slate-400 hover:text-slate-800 cursor-pointer"
                                    >
                                      <RotateCcw className="w-2.5 h-2.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums text-slate-900 align-top pt-3">
                          {formatGHS(item.lineTotal, false)}
                        </td>
                        <td className="py-2 pl-1 pr-3 text-center align-top pt-2">
                          <button
                            type="button"
                            onClick={() => onRemoveItem(idx)}
                            className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded transition-colors cursor-pointer"
                            aria-label={`Remove ${item.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Bottom Quick-Pick Grid (10 fast-moving heavy-duty spare parts) */}
        <div className="shrink-0 bg-white border border-gray-200 rounded p-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 mb-2">
            <span className="text-xs font-semibold text-slate-800 whitespace-nowrap">
              Fast-Moving Quick Picks
            </span>
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setQuickPickFilter(cat)}
                  className={`px-2.5 py-1.5 sm:px-2 sm:py-0.5 rounded text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                    quickPickFilter === cat
                      ? 'bg-red-600 text-white'
                      : 'bg-gray-100 text-slate-600 hover:bg-gray-200 hover:text-slate-900'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
            {quickPickProducts.map((part) => {
              const tierPrice = getUnitPrice(part, selectedCustomer.tier, 'single');
              const isOut = part.stockPieces <= 0;
              const isLow = part.stockPieces <= part.lowStockThreshold;
              const expiring = isExpiringSoon(part.expiryDate);

              return (
                <button
                  key={part.id}
                  type="button"
                  disabled={isOut}
                  onClick={() => onAddProduct(part)}
                  className={`p-2 rounded border text-left transition-colors flex flex-col justify-between min-h-[72px] cursor-pointer ${
                    isOut
                      ? 'bg-gray-50 border-gray-200 text-slate-400 cursor-not-allowed'
                      : isLow
                        ? 'bg-white border-red-200 hover:border-red-400 hover:bg-red-50/40'
                        : 'bg-white border-gray-200 hover:border-red-600 hover:bg-red-50/40'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[10px] text-slate-500 truncate">
                        {part.sku}
                      </span>
                      <span
                        className={`font-mono text-[10px] tabular-nums font-medium shrink-0 ${
                          isOut || isLow ? 'text-red-700' : 'text-slate-500'
                        }`}
                      >
                        {isOut ? '0' : part.stockPieces} {part.unitLabel}
                      </span>
                    </div>
                    <div className="text-[11px] font-semibold text-slate-900 leading-tight mt-1 line-clamp-2">
                      {part.name}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-1 mt-1.5 pt-1 border-t border-gray-100">
                    <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {formatGHS(tierPrice)}
                    </span>
                    {isLow && !isOut && (
                      <span className="text-[10px] font-semibold text-red-700">Low</span>
                    )}
                    {!isLow && expiring && (
                      <span className="text-[10px] font-semibold text-amber-700">Exp</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
        {/* Mobile/Tablet Quick Pay Bar on Cart Pane (< lg) */}
        {cart.length > 0 && (
          <div className="lg:hidden sticky bottom-0 pt-1 shrink-0">
            <button
              type="button"
              onClick={() => setMobilePane('checkout')}
              className="w-full h-12 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm flex items-center justify-between shadow-md cursor-pointer"
            >
              <span>Review &amp; Pay ({totalPiecesInCart} pcs)</span>
              <span className="font-mono tabular-nums">{formatGHS(taxBreakdown.total)}</span>
            </button>
          </div>
        )}
      </section>

      {/* RIGHT CHECKOUT & TOTALS PANEL (30% width on lg+, full pane on < lg) */}
      <aside
        className={`${
          mobilePane === 'checkout' ? 'flex' : 'hidden'
        } lg:flex w-full lg:w-[330px] xl:w-[380px] flex-1 lg:flex-initial shrink-0 bg-white border-t-0 lg:border-l border-gray-200 text-slate-900 flex-col justify-between p-3.5 gap-3 overflow-y-auto`}
      >
        <div className="space-y-3">
          {/* Customer Selector */}
          <div className="bg-gray-50 border border-gray-200 rounded p-2.5">
            <label
              htmlFor="pos-customer-select"
              className="flex items-center justify-between text-[11px] font-medium text-slate-600 mb-1.5"
            >
              <span className="inline-flex items-center gap-1.5">
                <UserRound className="w-3.5 h-3.5 text-slate-500" />
                Customer Account
              </span>
              <span className="font-mono text-[10px] text-red-700 font-semibold">
                {getTierLabel(selectedCustomer.tier)} Pricing
              </span>
            </label>
            <select
              id="pos-customer-select"
              value={selectedCustomer.id}
              onChange={(e) => onSelectCustomer(e.target.value)}
              className="w-full bg-white border border-gray-300 rounded px-2.5 py-2 text-xs text-slate-900 font-medium focus:border-red-600"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.company && c.id !== 'cust-walkin' ? ` — ${c.company}` : ''} ({getTierLabel(c.tier)})
                </option>
              ))}
            </select>
            {selectedCustomer.id !== 'cust-walkin' && (
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                <span className="truncate">{selectedCustomer.location}</span>
                {selectedCustomer.tin && (
                  <span className="font-mono shrink-0 ml-2">TIN: {selectedCustomer.tin}</span>
                )}
              </div>
            )}
          </div>

          {/* Financial Summary */}
          <div className="bg-gray-50 border border-gray-200 rounded p-3 space-y-2.5">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Subtotal ({totalPiecesInCart} pcs)</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatGHS(taxBreakdown.subtotal)}
              </span>
            </div>

            {/* Discount input */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs text-slate-600">
                <Percent className="w-3.5 h-3.5 text-slate-400" />
                <span>Discount</span>
                <span className="font-mono text-[10px] text-slate-400">[F4]</span>
              </div>
              <div className="flex items-center">
                <div className="flex border border-gray-300 rounded-l overflow-hidden">
                  <button
                    type="button"
                    onClick={() => onChangeDiscountMode('amount')}
                    className={`px-2 py-1 text-[10px] font-mono font-semibold cursor-pointer ${
                      discountMode === 'amount'
                        ? 'bg-red-600 text-white'
                        : 'bg-white text-slate-600 hover:bg-gray-100'
                    }`}
                  >
                    GHS
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeDiscountMode('percent')}
                    className={`px-2 py-1 text-[10px] font-mono font-semibold cursor-pointer ${
                      discountMode === 'percent'
                        ? 'bg-red-600 text-white'
                        : 'bg-white text-slate-600 hover:bg-gray-100'
                    }`}
                  >
                    %
                  </button>
                </div>
                <input
                  ref={discountInputRef}
                  type="number"
                  min={0}
                  step="0.01"
                  value={discountValue || ''}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    onChangeDiscountValue(Number.isNaN(v) ? 0 : Math.max(0, v));
                  }}
                  placeholder="0.00"
                  className="w-[74px] bg-white border-y border-r border-gray-300 rounded-r px-2 py-1 text-right font-mono text-xs text-slate-900 tabular-nums"
                  aria-label="Discount value"
                />
              </div>
            </div>

            {taxBreakdown.discountAmount > 0 && (
              <div className="flex items-center justify-between text-xs text-amber-700 font-medium">
                <span>Discount Applied</span>
                <span className="font-mono tabular-nums">
                  -{formatGHS(taxBreakdown.discountAmount)}
                </span>
              </div>
            )}

            {/* NHIL / GETFund / VAT Breakdown Toggle */}
            <div className="pt-2 border-t border-gray-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowTaxDetails((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-800 hover:text-slate-950 cursor-pointer"
                >
                  <span>NHIL / GETFund / VAT</span>
                  {showTaxDetails ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                  )}
                </button>
                <span className="font-mono text-xs tabular-nums font-medium text-slate-800">
                  {formatGHS(taxBreakdown.totalTax)}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1 bg-white p-0.5 rounded border border-gray-200">
                {(['exclusive', 'inclusive', 'exempt'] as TaxMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onChangeTaxMode(mode)}
                    className={`py-1 rounded text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                      taxMode === mode
                        ? 'bg-red-600 text-white'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-gray-100'
                    }`}
                  >
                    {mode === 'exclusive' ? 'Add Tax' : mode === 'inclusive' ? 'Inclusive' : 'Exempt'}
                  </button>
                ))}
              </div>

              {showTaxDetails && taxMode !== 'exempt' && (
                <div className="space-y-1 text-[11px] text-slate-500 pt-1">
                  <div className="flex justify-between">
                    <span>NHIL ({settings.nhilRate}%)</span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {formatGHS(taxBreakdown.nhilAmount, false)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>GETFund ({settings.getfundRate}%)</span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {formatGHS(taxBreakdown.getfundAmount, false)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>COVID-19 Levy ({settings.covidRate}%)</span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {formatGHS(taxBreakdown.covidAmount, false)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>VAT ({settings.vatRate}%)</span>
                    <span className="font-mono tabular-nums text-slate-700">
                      {formatGHS(taxBreakdown.vatAmount, false)}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Grand Total */}
            <div className="pt-3 border-t border-gray-200">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold text-slate-600 tracking-wide">
                  TOTAL PAYABLE
                </span>
                <span className="text-[11px] text-slate-500 font-mono">GHS</span>
              </div>
              <div className="text-3xl font-bold font-mono tabular-nums text-slate-900 tracking-tight text-right mt-0.5">
                {formatGHS(taxBreakdown.total)}
              </div>
            </div>
          </div>
        </div>

        {/* Keyboard Shortcut Action Buttons */}
        <div className="space-y-2 shrink-0">
          <button
            type="button"
            disabled={cart.length === 0}
            onClick={onOpenCheckout}
            className="w-full py-3.5 px-4 rounded bg-red-600 hover:bg-red-700 disabled:bg-gray-200 disabled:text-gray-400 text-white font-semibold text-sm flex items-center justify-between transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <span className="inline-flex items-center gap-2">
              <CreditCard className="w-4 h-4" />
              <span>Checkout / Pay</span>
            </span>
            <kbd className="hidden lg:inline-block font-mono text-[11px] px-1.5 py-0.5 rounded bg-red-700/80 border border-red-400/40 text-red-50">
              F8
            </kbd>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={cart.length === 0}
              onClick={onHoldCart}
              className="py-2.5 px-3 rounded bg-amber-500 hover:bg-amber-600 disabled:bg-gray-200 disabled:text-gray-400 text-white font-medium text-xs flex items-center justify-between transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <span className="inline-flex items-center gap-1.5">
                <PauseCircle className="w-3.5 h-3.5" />
                <span>Hold Cart</span>
              </span>
              <kbd className="hidden lg:inline-block font-mono text-[10px] px-1.5 py-0.5 rounded bg-amber-600/80 text-white">
                F2
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => discountInputRef.current?.focus()}
              className="py-2.5 px-3 rounded bg-white hover:bg-gray-100 border border-gray-300 text-slate-800 font-medium text-xs flex items-center justify-between transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Percent className="w-3.5 h-3.5 text-slate-500" />
                <span>Discount</span>
              </span>
              <kbd className="hidden lg:inline-block font-mono text-[10px] px-1.5 py-0.5 rounded bg-gray-100 border border-gray-200 text-slate-600">
                F4
              </kbd>
            </button>
          </div>

          <button
            type="button"
            disabled={cart.length === 0}
            onClick={onClearCart}
            className={`w-full py-2 px-3 rounded text-xs font-medium flex items-center justify-between border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              clearConfirmPending
                ? 'bg-red-600 border-red-600 text-white hover:bg-red-700'
                : 'bg-white border-gray-300 text-slate-600 hover:bg-red-50 hover:border-red-300 hover:text-red-700'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              {clearConfirmPending ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
              <span>{clearConfirmPending ? 'Press again to clear cart' : 'Clear Cart'}</span>
            </span>
            <kbd className="hidden lg:inline-block font-mono text-[10px] px-1.5 py-0.5 rounded bg-gray-100 border border-gray-200 text-slate-500">
              Esc
            </kbd>
          </button>
        </div>
      </aside>
    </div>
  );
}
