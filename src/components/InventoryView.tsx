import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Download,
  FileSpreadsheet,
  FileText,
  History,
  PackagePlus,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  downloadInventoryTemplateExcel,
  exportInventoryToExcel,
  exportInventoryToPdf,
  parseInventoryExcelFile,
  type ParsedInventoryImportResult,
} from '../lib/inventoryExportImport';
import { formatGHS, formatShortDateTime, generateSafeId, isExpiringSoon } from '../lib/pricing';
import { useAnimatedNumber } from '../hooks/useAnimatedNumber';
import type { AuditEntry, ExtendedCompanyProfile, SparePart, StoreSettings } from '../types/pos';
import type { NotifyFn } from './ToastContainer';

interface InventoryViewProps {
  products: SparePart[];
  auditLogs?: AuditEntry[];
  settings?: Partial<StoreSettings>;
  companyProfile?: Partial<ExtendedCompanyProfile>;
  canDeleteProducts?: boolean;
  canImportProducts?: boolean;
  onSaveProduct: (product: SparePart, isNew: boolean) => void;
  onQuickRestock: (productId: string, addPieces: number, newBatch?: string) => void;
  onDeleteProduct?: (productId: string) => Promise<boolean> | boolean | void;
  onImportProducts?: (
    products: SparePart[]
  ) => Promise<{ created: number; updated: number } | null> | void;
  onNotify?: NotifyFn;
}

type InventoryTab = 'stock' | 'history';
type HistoryFilter = 'restocks' | 'all';

interface RestockHistoryRow {
  id: string;
  timestamp: string;
  action: string;
  isRestock: boolean;
  sku: string;
  name: string;
  qtyAdded: number | null;
  unitLabel: string;
  batchNumber: string;
  stockBefore: number | null;
  stockAfter: number | null;
  actor: string;
  role: string;
  details: string;
  isDeletedProduct: boolean;
}

function escapeCsvCell(value: string | number | null): string {
  const str = String(value ?? '');
  return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function parseInventoryAuditEntry(
  entry: AuditEntry,
  productBySku: Map<string, SparePart>
): RestockHistoryRow {
  const details = entry.details || '';
  const isRestock = entry.action === 'Batch Restocked';
  let sku = '—';
  let name = '';
  let qtyAdded: number | null = null;
  let unitLabel = 'Pcs';
  let batchNumber = '—';
  let stockBefore: number | null = null;
  let stockAfter: number | null = null;

  if (isRestock) {
    // Matches both legacy ("Added +12 Pcs to FLT-001 (Batch B-01).")
    // and enriched ("Added +12 Pcs to FLT-001 — Oil Filter (Batch B-01, 10 -> 22).")
    const m = details.match(
      /^Added\s+\+(\d+)\s+(.+?)\s+to\s+([^\s—]+)(?:\s+—\s+(.+?))?\s+\(Batch\s+([^,)]+?)(?:,\s*(\d+)\s*->\s*(\d+))?\)\.?$/i
    );
    if (m) {
      qtyAdded = parseInt(m[1], 10);
      unitLabel = m[2].trim();
      sku = m[3].trim();
      name = (m[4] ?? '').trim();
      batchNumber = m[5].trim();
      if (m[6] !== undefined && m[7] !== undefined) {
        stockBefore = parseInt(m[6], 10);
        stockAfter = parseInt(m[7], 10);
      }
    }
  } else {
    const cleaned = details.replace(/^Permanently deleted\s+/i, '');
    const titleMatch = cleaned.match(/^([^\s—]+)\s+—\s+(.+?)\s+\(/);
    if (titleMatch) {
      sku = titleMatch[1].trim();
      name = titleMatch[2].trim();
    }
    const deltaMatch = details.match(/Stock:\s*(\d+)\s*->\s*(\d+)/i);
    if (deltaMatch) {
      stockBefore = parseInt(deltaMatch[1], 10);
      stockAfter = parseInt(deltaMatch[2], 10);
      if (stockAfter > stockBefore) {
        qtyAdded = stockAfter - stockBefore;
      }
    } else {
      const singleMatch = details.match(/Stock(?:\s+was)?:\s*(\d+)/i) ?? details.match(/Stock was\s+(\d+)/i);
      if (singleMatch) {
        const val = parseInt(singleMatch[1], 10);
        if (entry.action === 'Part Created') {
          stockBefore = 0;
          stockAfter = val;
          qtyAdded = val > 0 ? val : null;
        } else if (entry.action === 'Part Deleted') {
          stockBefore = val;
          stockAfter = 0;
        } else {
          stockAfter = val;
        }
      }
    }
    const batchMatch = details.match(/Batch\s+([^,)]+)/i);
    if (batchMatch) {
      batchNumber = batchMatch[1].trim();
    }
  }

  const livePart = sku !== '—' ? productBySku.get(sku.toUpperCase()) : undefined;
  if (!name && livePart) name = livePart.name;
  if (unitLabel === 'Pcs' && livePart?.unitLabel) unitLabel = `${livePart.unitLabel}s`;

  return {
    id: entry.id,
    timestamp: entry.timestamp,
    action: entry.action,
    isRestock,
    sku,
    name: name || (sku !== '—' ? sku : entry.details),
    qtyAdded,
    unitLabel,
    batchNumber,
    stockBefore,
    stockAfter,
    actor: entry.actor,
    role: entry.role,
    details,
    isDeletedProduct: sku !== '—' && !livePart,
  };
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
  auditLogs = [],
  settings,
  companyProfile,
  canDeleteProducts = false,
  canImportProducts = false,
  onSaveProduct,
  onQuickRestock,
  onDeleteProduct,
  onImportProducts,
  onNotify,
}: InventoryViewProps) {
  const [activeTab, setActiveTab] = useState<InventoryTab>('stock');
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [sortBy, setSortBy] = useState<'name' | 'stock' | 'price'>('stock');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [historySearch, setHistorySearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('restocks');

  const [restockTarget, setRestockTarget] = useState<SparePart | null>(null);
  const [restockQty, setRestockQty] = useState('12');
  const [restockBatch, setRestockBatch] = useState('');

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<Omit<SparePart, 'id'>>(EMPTY_PART);

  const [deleteTarget, setDeleteTarget] = useState<SparePart | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importResult, setImportResult] = useState<ParsedInventoryImportResult | null>(null);
  const [importDuplicateMode, setImportDuplicateMode] = useState<'update' | 'skip'>('update');
  const [importError, setImportError] = useState('');
  const [isParsingImport, setIsParsingImport] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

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

  const productBySku = useMemo(() => {
    const map = new Map<string, SparePart>();
    for (const p of products) {
      map.set(p.sku.toUpperCase(), p);
    }
    return map;
  }, [products]);

  const inventoryHistoryRows = useMemo<RestockHistoryRow[]>(() => {
    return auditLogs
      .filter((entry) => entry.module === 'Inventory')
      .map((entry) => parseInventoryAuditEntry(entry, productBySku))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [auditLogs, productBySku]);

  const restockOnlyRows = useMemo(
    () => inventoryHistoryRows.filter((row) => row.isRestock),
    [inventoryHistoryRows]
  );

  const restockStats = useMemo(() => {
    let totalUnits = 0;
    const skuSet = new Set<string>();
    for (const row of restockOnlyRows) {
      if (row.qtyAdded) totalUnits += row.qtyAdded;
      if (row.sku !== '—') skuSet.add(row.sku.toUpperCase());
    }
    return {
      totalEvents: restockOnlyRows.length,
      totalUnits,
      uniqueSkus: skuSet.size,
      latest: restockOnlyRows[0] ?? null,
    };
  }, [restockOnlyRows]);

  const animTotalQty = useAnimatedNumber(stockTotals.totalQty, { decimals: 0 });
  const animTotalCostValue = useAnimatedNumber(stockTotals.totalCostValue);
  const animTotalRetailValue = useAnimatedNumber(stockTotals.totalRetailValue);
  const animTotalProfit = useAnimatedNumber(stockTotals.totalProfit);
  const animRestockEvents = useAnimatedNumber(restockStats.totalEvents, { decimals: 0 });
  const animRestockUnits = useAnimatedNumber(restockStats.totalUnits, { decimals: 0 });
  const animLogCount = useAnimatedNumber(inventoryHistoryRows.length, { decimals: 0 });

  const filteredHistoryRows = useMemo(() => {
    const base = historyFilter === 'restocks' ? restockOnlyRows : inventoryHistoryRows;
    const q = historySearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (row) =>
        row.sku.toLowerCase().includes(q) ||
        row.name.toLowerCase().includes(q) ||
        row.batchNumber.toLowerCase().includes(q) ||
        row.actor.toLowerCase().includes(q) ||
        row.action.toLowerCase().includes(q) ||
        row.details.toLowerCase().includes(q)
    );
  }, [historyFilter, restockOnlyRows, inventoryHistoryRows, historySearch]);

  const exportHistoryCsv = () => {
    const headers = [
      'Date & Time',
      'Action',
      'SKU',
      'Spare Part',
      'Qty Added',
      'Unit',
      'Stock Before',
      'Stock After',
      'Batch / Lot #',
      'Recorded By',
      'Role',
      'Details',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...filteredHistoryRows.map((row) =>
        [
          formatShortDateTime(row.timestamp),
          row.action,
          row.sku,
          row.name,
          row.qtyAdded ?? '',
          row.qtyAdded !== null ? row.unitLabel : '',
          row.stockBefore ?? '',
          row.stockAfter ?? '',
          row.batchNumber === '—' ? '' : row.batchNumber,
          row.actor,
          row.role,
          row.details,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `restock-history-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify?.(`Exported ${filteredHistoryRows.length} history row(s) to CSV.`, 'success');
  };

  const openSkuHistory = (sku: string) => {
    setHistoryFilter('all');
    setHistorySearch(sku);
    setActiveTab('history');
  };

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

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !onDeleteProduct || !canDeleteProducts || isDeleting) return;
    setIsDeleting(true);
    try {
      const res = await onDeleteProduct(deleteTarget.id);
      if (res !== false) {
        setDeleteTarget(null);
        setEditModalOpen(false);
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const buildExportFilterLabel = (): string => {
    const parts: string[] = [];
    if (categoryFilter !== 'All') parts.push(`Category: ${categoryFilter}`);
    if (stockFilter === 'low') parts.push('Low Stock');
    else if (stockFilter === 'out') parts.push('Out of Stock');
    else if (stockFilter === 'expiring') parts.push('Expiring Soon');
    if (search.trim()) parts.push(`Search: "${search.trim()}"`);
    return parts.length > 0 ? parts.join(' · ') : 'All Inventory Items';
  };

  const handleExportInventoryExcel = () => {
    if (filtered.length === 0) {
      onNotify?.('No inventory items to export.', 'warning');
      return;
    }
    try {
      const filterLabel = buildExportFilterLabel();
      exportInventoryToExcel(filtered, {
        branchName: settings?.branchName,
        address: settings?.address,
        phone: settings?.phone,
        tin: settings?.tin,
        filterLabel,
      });
      onNotify?.(
        `Exported ${filtered.length} product${filtered.length === 1 ? '' : 's'} to Excel${isFilteredView ? ' (current filter)' : ''}.`,
        'success'
      );
    } catch (err) {
      console.error('Excel export failed:', err);
      onNotify?.('Could not generate the Excel file. Please try again.', 'error');
    }
  };

  const handleExportInventoryPdf = async () => {
    if (filtered.length === 0) {
      onNotify?.('No inventory items to export.', 'warning');
      return;
    }
    setIsExportingPdf(true);
    try {
      const filterLabel = buildExportFilterLabel();
      await exportInventoryToPdf(filtered, settings, companyProfile, filterLabel);
      onNotify?.(
        `Exported ${filtered.length} product${filtered.length === 1 ? '' : 's'} to PDF${isFilteredView ? ' (current filter)' : ''}.`,
        'success'
      );
    } catch (err) {
      console.error('PDF export failed:', err);
      onNotify?.('Could not generate the PDF report. Please try again.', 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const openImportModal = () => {
    setImportResult(null);
    setImportError('');
    setImportDuplicateMode('update');
    setIsDraggingFile(false);
    setImportModalOpen(true);
  };

  const processSelectedImportFile = async (file: File) => {
    setImportError('');
    setImportResult(null);
    setIsParsingImport(true);
    try {
      const parsed = await parseInventoryExcelFile(file, products);
      setImportResult(parsed);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Unable to read the selected Excel file.'
      );
    } finally {
      setIsParsingImport(false);
      if (importFileInputRef.current) {
        importFileInputRef.current.value = '';
      }
    }
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void processSelectedImportFile(file);
  };

  const handleConfirmImport = async () => {
    if (!importResult || !onImportProducts) return;
    const toImport = importResult.rows
      .filter((r) => (importDuplicateMode === 'skip' ? r.action === 'create' : true))
      .map((r) => r.product);
    if (toImport.length === 0) {
      onNotify?.('No products selected to import.', 'warning');
      return;
    }
    setIsImporting(true);
    try {
      const result = await onImportProducts(toImport);
      if (result !== null) {
        setImportModalOpen(false);
        setImportResult(null);
      }
    } finally {
      setIsImporting(false);
    }
  };

  const importSummary = useMemo(() => {
    if (!importResult) {
      return { newCount: 0, updateCount: 0, readyCount: 0, warningCount: 0 };
    }
    const newCount = importResult.rows.filter((r) => r.action === 'create').length;
    const updateCount = importResult.rows.filter((r) => r.action === 'update').length;
    const warningCount = importResult.rows.filter((r) => r.warnings.length > 0).length;
    const readyCount = importDuplicateMode === 'skip' ? newCount : newCount + updateCount;
    return { newCount, updateCount, readyCount, warningCount };
  }, [importResult, importDuplicateMode]);

  return (
    <div className="flex-1 flex flex-col min-h-0 p-3 sm:p-4 gap-3 bg-[#F3F4F6] overflow-hidden">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">
            Spare Part Inventory &amp; Batch Ledger
          </h1>
          <p className="text-xs text-slate-500">
            Track piece stock counts, batch/lot numbers, bin locations, restock history, and low-stock thresholds.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 bg-white p-0.5 rounded border border-gray-300">
            <button
              type="button"
              onClick={() => setActiveTab('stock')}
              className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                activeTab === 'stock'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-gray-100'
              }`}
            >
              Stock Ledger ({products.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                activeTab === 'history'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-gray-100'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Restock History ({restockStats.totalEvents})
            </button>
          </div>
          <button
            type="button"
            onClick={handleExportInventoryExcel}
            disabled={filtered.length === 0}
            title={isFilteredView ? `Export ${filtered.length} filtered items to Excel` : 'Export full inventory to Excel'}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-700 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={() => void handleExportInventoryPdf()}
            disabled={filtered.length === 0 || isExportingPdf}
            title={isFilteredView ? `Export ${filtered.length} filtered items to PDF` : 'Export full inventory to PDF'}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-gray-300 bg-white hover:bg-gray-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            {isExportingPdf ? 'Exporting...' : 'Export PDF'}
          </button>
          {canImportProducts && onImportProducts && (
            <button
              type="button"
              onClick={openImportModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Excel
            </button>
          )}
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Spare Part
          </button>
        </div>
      </div>

      {activeTab === 'stock' ? (
        <>
      {/* Stock Totals & Profit KPI Strip */}
      <div className="shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-white border border-gray-200 rounded px-3.5 py-2.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
            Total Stock Quantity
          </div>
          <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
            {animTotalQty.toLocaleString('en-GH')}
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
            {formatGHS(animTotalCostValue)}
          </div>
          <div className="text-[11px] text-slate-500">At unit cost price</div>
        </div>

        <div className="bg-white border border-gray-200 rounded px-3.5 py-2.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
            Retail Stock Value
          </div>
          <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
            {formatGHS(animTotalRetailValue)}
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
            {formatGHS(animTotalProfit)}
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
                            onClick={() => openSkuHistory(part.sku)}
                            title={`View restock history for ${part.sku}`}
                            aria-label={`View restock history for ${part.sku}`}
                            className="inline-flex items-center justify-center p-1.5 rounded border border-gray-300 bg-white hover:bg-gray-100 text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(part)}
                            className="px-2 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 text-slate-700 text-[11px] font-medium cursor-pointer"
                          >
                            Edit
                          </button>
                          {canDeleteProducts && onDeleteProduct && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(part)}
                              title={`Permanently delete ${part.sku}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 bg-white hover:bg-red-50 text-red-700 text-[11px] font-medium cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Delete
                            </button>
                          )}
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
        </>
      ) : (
        <>
          {/* Restock History KPI Strip */}
          <div className="shrink-0 grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="bg-white border border-gray-200 rounded px-3.5 py-2.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                Total Restocks
              </div>
              <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
                {animRestockEvents.toLocaleString('en-GH')}
              </div>
              <div className="text-[11px] text-slate-500 tabular-nums">
                {restockStats.uniqueSkus} unique SKU{restockStats.uniqueSkus === 1 ? '' : 's'} restocked
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded px-3.5 py-2.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                Total Units Added
              </div>
              <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-emerald-700 mt-0.5">
                +{animRestockUnits.toLocaleString('en-GH')}
              </div>
              <div className="text-[11px] text-slate-500">Across batch restocks</div>
            </div>

            <div className="bg-white border border-gray-200 rounded px-3.5 py-2.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                Latest Restock
              </div>
              <div className="text-sm sm:text-base font-bold font-mono text-slate-900 mt-0.5 truncate">
                {restockStats.latest
                  ? `${restockStats.latest.sku}${restockStats.latest.qtyAdded !== null ? ` (+${restockStats.latest.qtyAdded})` : ''}`
                  : '—'}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {restockStats.latest
                  ? formatShortDateTime(restockStats.latest.timestamp)
                  : 'No restocks recorded yet'}
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded px-3.5 py-2.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">
                Inventory Log Entries
              </div>
              <div className="text-lg sm:text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
                {animLogCount.toLocaleString('en-GH')}
              </div>
              <div className="text-[11px] text-slate-500">Synced with Firebase</div>
            </div>
          </div>

          {/* History Search, Filter & Export Bar */}
          <div className="shrink-0 bg-white border border-gray-200 rounded p-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search SKU, part name, batch #, staff..."
                className="w-full pl-8 pr-8 py-1.5 border border-gray-300 rounded text-xs text-slate-900"
              />
              {historySearch && (
                <button
                  type="button"
                  onClick={() => setHistorySearch('')}
                  aria-label="Clear history search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded border border-gray-200">
                <button
                  type="button"
                  onClick={() => setHistoryFilter('restocks')}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                    historyFilter === 'restocks'
                      ? 'bg-white text-slate-900 shadow-xs border border-gray-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Restocks Only ({restockStats.totalEvents})
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryFilter('all')}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                    historyFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-xs border border-gray-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All Inventory Activity ({inventoryHistoryRows.length})
                </button>
              </div>
              <button
                type="button"
                onClick={exportHistoryCsv}
                disabled={filteredHistoryRows.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-gray-300 bg-white hover:bg-gray-50 text-slate-700 text-[11px] font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          </div>

          {/* Restock History Table */}
          <div className="flex-1 min-h-0 bg-white border border-gray-200 rounded overflow-hidden flex flex-col">
            <div className="flex-1 overflow-auto">
              <table className="w-full min-w-[820px] text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="py-2.5 pl-3 pr-2 whitespace-nowrap">Date &amp; Time</th>
                    <th className="py-2.5 px-2 whitespace-nowrap">SKU</th>
                    <th className="py-2.5 px-2">Spare Part</th>
                    <th className="py-2.5 px-2 whitespace-nowrap">Action</th>
                    <th className="py-2.5 px-2 text-right whitespace-nowrap">Qty Added</th>
                    <th className="py-2.5 px-2 text-right whitespace-nowrap">Stock Change</th>
                    <th className="py-2.5 px-2 whitespace-nowrap">Batch / Lot #</th>
                    <th className="py-2.5 pl-2 pr-3 whitespace-nowrap">Recorded By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 text-xs">
                  {filteredHistoryRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-500 space-y-2">
                        <div>
                          {historySearch
                            ? 'No restock history entries match your search.'
                            : historyFilter === 'restocks'
                            ? 'No batch restocks recorded yet. Use the Restock button in Stock Ledger to add stock.'
                            : 'No inventory activity recorded yet.'}
                        </div>
                        {(historySearch || historyFilter === 'restocks') &&
                          inventoryHistoryRows.length > 0 && (
                            <div className="flex items-center justify-center gap-2 pt-1">
                              {historySearch && (
                                <button
                                  type="button"
                                  onClick={() => setHistorySearch('')}
                                  className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                                >
                                  Clear Search
                                </button>
                              )}
                              {historyFilter === 'restocks' && (
                                <button
                                  type="button"
                                  onClick={() => setHistoryFilter('all')}
                                  className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-50 text-[11px] font-medium text-slate-700 cursor-pointer"
                                >
                                  Show All Activity ({inventoryHistoryRows.length})
                                </button>
                              )}
                            </div>
                          )}
                      </td>
                    </tr>
                  ) : (
                    filteredHistoryRows.map((row) => {
                      const actionTone = row.isRestock
                        ? 'text-emerald-700'
                        : row.action === 'Part Deleted'
                        ? 'text-red-700'
                        : row.action === 'Part Created'
                        ? 'text-slate-900'
                        : 'text-amber-700';

                      return (
                        <tr key={row.id} className="hover:bg-gray-50 transition-colors">
                          <td className="py-2 pl-3 pr-2 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                            {formatShortDateTime(row.timestamp)}
                          </td>
                          <td className="py-2 px-2 font-mono text-[11px] font-semibold text-slate-800 whitespace-nowrap">
                            {row.sku}
                          </td>
                          <td className="py-2 px-2">
                            <div className="font-medium text-slate-900 flex items-center gap-1.5">
                              <span>{row.name}</span>
                              {row.isDeletedProduct && (
                                <span className="text-[10px] font-medium text-red-700">(Removed)</span>
                              )}
                            </div>
                            {!row.isRestock && (
                              <div className="text-[11px] text-slate-500 truncate max-w-md">
                                {row.details}
                              </div>
                            )}
                          </td>
                          <td className={`py-2 px-2 whitespace-nowrap text-[11px] font-semibold ${actionTone}`}>
                            {row.action}
                          </td>
                          <td className="py-2 px-2 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                            {row.qtyAdded !== null ? (
                              <span className="text-emerald-700">
                                +{row.qtyAdded} {row.unitLabel}
                              </span>
                            ) : (
                              <span className="text-slate-400 font-normal">—</span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap text-slate-700">
                            {row.stockBefore !== null && row.stockAfter !== null ? (
                              <span>
                                {row.stockBefore} → <span className="font-semibold text-slate-900">{row.stockAfter}</span>
                              </span>
                            ) : row.stockAfter !== null ? (
                              <span>{row.stockAfter}</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2 px-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                            {row.batchNumber}
                          </td>
                          <td className="py-2 pl-2 pr-3 whitespace-nowrap">
                            <div className="text-[11px] font-medium text-slate-800">{row.actor}</div>
                            <div className="text-[10px] text-slate-500">{row.role}</div>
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
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex items-center justify-between gap-2 shrink-0">
              <div>
                {canDeleteProducts && onDeleteProduct && editingId && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = products.find((p) => p.id === editingId);
                      if (target) setDeleteTarget(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-medium cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Product
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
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
            </div>
          </form>
        </div>
      )}

      {/* Permanent Delete Confirmation Modal (Admin Only) */}
      {deleteTarget && canDeleteProducts && onDeleteProduct && (
        <div className="fixed inset-0 z-[60] bg-slate-950/60 flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-white border border-gray-200 rounded-md shadow-xl w-full max-w-md overflow-hidden">
            <div className="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-700">
                <Trash2 className="w-4 h-4" />
                <h2 className="text-sm font-semibold">Delete Product Permanently</h2>
              </div>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs text-slate-700">
              <p>
                Are you sure you want to permanently remove this product from inventory across all devices? This action cannot be undone.
              </p>
              <div className="rounded border border-red-200 bg-red-50/70 p-3 space-y-1">
                <div className="font-semibold text-slate-900">{deleteTarget.name}</div>
                <div className="font-mono text-[11px] text-slate-700">
                  SKU: {deleteTarget.sku} · Batch: {deleteTarget.batchNumber}
                </div>
                <div className="text-[11px] text-slate-600">
                  Current Stock: <span className="font-semibold text-slate-900">{deleteTarget.stockPieces} {deleteTarget.unitLabel}s</span> · Retail: {formatGHS(deleteTarget.retailPrice)}
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Past sales invoices and quotations keep their saved item snapshots for accounting and audit history.
              </p>
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-1.5 rounded border border-gray-300 bg-white text-xs font-medium text-slate-700 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {isDeleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Excel Modal (Admin Only) */}
      {importModalOpen && canImportProducts && onImportProducts && (
        <div className="fixed inset-0 z-[60] bg-slate-950/60 flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-white border border-gray-200 rounded-md shadow-xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 text-slate-900">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                <h2 className="text-sm font-semibold">Import Inventory from Excel</h2>
              </div>
              <button
                type="button"
                disabled={isImporting}
                onClick={() => setImportModalOpen(false)}
                aria-label="Close import modal"
                className="text-slate-500 hover:text-slate-900 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {/* Top Template & Upload Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-50 border border-gray-200 rounded p-3">
                <div className="text-slate-600">
                  <div className="font-semibold text-slate-900">
                    Upload .xlsx, .xls, or .csv spreadsheet
                  </div>
                  <div className="text-[11px] mt-0.5">
                    Required columns: <span className="font-mono font-semibold text-slate-800">SKU</span> and{' '}
                    <span className="font-mono font-semibold text-slate-800">Part Name</span>. Up to 500 rows per upload (max 5 MB).
                  </div>
                </div>
                <button
                  type="button"
                  onClick={downloadInventoryTemplateExcel}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-700 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Template
                </button>
              </div>

              {/* Hidden file input */}
              <input
                ref={importFileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportFileChange}
                className="hidden"
              />

              {/* Drop zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void processSelectedImportFile(file);
                }}
                onClick={() => !isParsingImport && !isImporting && importFileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-md p-6 text-center transition-colors cursor-pointer ${
                  isDraggingFile
                    ? 'border-emerald-500 bg-emerald-50'
                    : 'border-gray-300 bg-white hover:border-slate-400 hover:bg-gray-50'
                }`}
              >
                <Upload className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                <div className="font-semibold text-slate-800">
                  {isParsingImport
                    ? 'Reading spreadsheet...'
                    : importResult
                      ? `Loaded: ${importResult.fileName} (Sheet: ${importResult.sheetName}) — click to replace`
                      : 'Click to choose an Excel file or drag and drop it here'}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Supports exported AIS inventory workbooks, the template, or custom sheets with matching headers.
                </div>
              </div>

              {importError && (
                <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-red-700 font-medium">
                  {importError}
                </div>
              )}

              {/* Preview Results */}
              {importResult && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="border border-gray-200 rounded p-2.5 bg-white">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        New Parts
                      </div>
                      <div className="text-lg font-bold font-mono tabular-nums text-emerald-700">
                        {importSummary.newCount}
                      </div>
                    </div>
                    <div className="border border-gray-200 rounded p-2.5 bg-white">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Matching SKUs
                      </div>
                      <div className="text-lg font-bold font-mono tabular-nums text-amber-700">
                        {importSummary.updateCount}
                      </div>
                    </div>
                    <div className="border border-gray-200 rounded p-2.5 bg-white">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Skipped / Errors
                      </div>
                      <div className="text-lg font-bold font-mono tabular-nums text-red-700">
                        {importResult.errors.length}
                      </div>
                    </div>
                    <div className="border border-gray-200 rounded p-2.5 bg-white">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        Ready to Import
                      </div>
                      <div className="text-lg font-bold font-mono tabular-nums text-slate-900">
                        {importSummary.readyCount}
                      </div>
                    </div>
                  </div>

                  {importSummary.updateCount > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50/70 border border-amber-200 rounded px-3 py-2">
                      <span className="text-[11px] font-medium text-amber-900">
                        {importSummary.updateCount} row{importSummary.updateCount === 1 ? '' : 's'} match existing SKUs in inventory:
                      </span>
                      <div className="inline-flex items-center gap-1 bg-white p-0.5 rounded border border-amber-200">
                        <button
                          type="button"
                          onClick={() => setImportDuplicateMode('update')}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                            importDuplicateMode === 'update'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600 hover:bg-gray-100'
                          }`}
                        >
                          Update Existing
                        </button>
                        <button
                          type="button"
                          onClick={() => setImportDuplicateMode('skip')}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                            importDuplicateMode === 'skip'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-600 hover:bg-gray-100'
                          }`}
                        >
                          Skip Existing
                        </button>
                      </div>
                    </div>
                  )}

                  {importResult.errors.length > 0 && (
                    <div className="rounded border border-red-200 bg-red-50/60 overflow-hidden">
                      <div className="px-3 py-1.5 bg-red-50 border-b border-red-200 font-semibold text-[11px] text-red-800">
                        Rows with errors (will be skipped)
                      </div>
                      <div className="max-h-28 overflow-auto divide-y divide-red-100 text-[11px]">
                        {importResult.errors.map((err, i) => (
                          <div key={`${err.rowNumber}-${i}`} className="px-3 py-1.5 flex items-center justify-between gap-3">
                            <span className="font-mono text-red-900 whitespace-nowrap">
                              Row {err.rowNumber} · {err.sku}
                            </span>
                            <span className="text-red-700 truncate">{err.reason}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {importResult.rows.length > 0 && (
                    <div className="border border-gray-200 rounded overflow-hidden">
                      <div className="max-h-64 overflow-auto">
                        <table className="w-full min-w-[700px] text-left border-collapse text-[11px]">
                          <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 text-slate-600 font-semibold">
                            <tr>
                              <th className="py-2 pl-3 pr-2">Row</th>
                              <th className="py-2 px-2">Action</th>
                              <th className="py-2 px-2">SKU</th>
                              <th className="py-2 px-2">Part Name</th>
                              <th className="py-2 px-2">Category</th>
                              <th className="py-2 px-2">Batch</th>
                              <th className="py-2 px-2 text-right">Stock</th>
                              <th className="py-2 px-2 text-right">Cost</th>
                              <th className="py-2 pl-2 pr-3 text-right">Retail</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {importResult.rows.slice(0, 100).map((row) => {
                              const willSkip =
                                importDuplicateMode === 'skip' && row.action === 'update';
                              return (
                                <tr
                                  key={`${row.rowNumber}-${row.product.sku}`}
                                  className={willSkip ? 'opacity-45 bg-gray-50' : 'hover:bg-gray-50'}
                                >
                                  <td className="py-1.5 pl-3 pr-2 font-mono text-slate-500">
                                    {row.rowNumber}
                                  </td>
                                  <td className="py-1.5 px-2 whitespace-nowrap font-semibold">
                                    {willSkip ? (
                                      <span className="text-slate-500">Skip</span>
                                    ) : row.action === 'create' ? (
                                      <span className="text-emerald-700">New</span>
                                    ) : (
                                      <span className="text-amber-700">Update</span>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-2 font-mono font-semibold text-slate-800 whitespace-nowrap">
                                    {row.product.sku}
                                  </td>
                                  <td className="py-1.5 px-2 text-slate-900">
                                    <div className="truncate max-w-[200px]">{row.product.name}</div>
                                    {row.warnings.length > 0 && (
                                      <div className="text-[10px] text-amber-700">
                                        {row.warnings.join(' ')}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-2 text-slate-600 whitespace-nowrap">
                                    {row.product.category}
                                  </td>
                                  <td className="py-1.5 px-2 font-mono text-slate-600 whitespace-nowrap">
                                    {row.product.batchNumber}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-900">
                                    {row.product.stockPieces}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-700">
                                    {formatGHS(row.product.costPrice, false)}
                                  </td>
                                  <td className="py-1.5 pl-2 pr-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                                    {formatGHS(row.product.retailPrice, false)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      {importResult.rows.length > 100 && (
                        <div className="px-3 py-1.5 bg-gray-50 border-t border-gray-200 text-[11px] text-slate-500">
                          Showing first 100 of {importResult.rows.length} parsed rows. All {importSummary.readyCount} ready rows will be imported.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex items-center justify-between gap-2 shrink-0">
              <div className="text-[11px] text-slate-500">
                {importResult
                  ? `${importSummary.readyCount} product${importSummary.readyCount === 1 ? '' : 's'} will be saved to inventory.`
                  : 'Download the template if you need a pre-formatted Excel file.'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => setImportModalOpen(false)}
                  className="px-3.5 py-1.5 rounded border border-gray-300 bg-white text-xs font-medium text-slate-700 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!importResult || importSummary.readyCount === 0 || isImporting}
                  onClick={() => void handleConfirmImport()}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {isImporting
                    ? 'Importing...'
                    : `Import ${importSummary.readyCount > 0 ? importSummary.readyCount : ''} Product${importSummary.readyCount === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
