import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { APP_CONFIG } from '../config/app.config';
import { formatGHS, formatShortDateTime, generateSafeId, isExpiringSoon, round2 } from './pricing';
import type { ExtendedCompanyProfile, SparePart, StoreSettings } from '../types/pos';

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_ROWS = 500;

export interface ParsedImportRow {
  rowNumber: number;
  action: 'create' | 'update' | 'skip';
  existingId?: string;
  product: SparePart;
  warnings: string[];
}

export interface ImportRowError {
  rowNumber: number;
  sku: string;
  name: string;
  reason: string;
}

export interface ParsedInventoryImportResult {
  fileName: string;
  sheetName: string;
  totalRows: number;
  rows: ParsedImportRow[];
  errors: ImportRowError[];
}

export interface ExportMeta {
  branchName?: string;
  address?: string;
  phone?: string;
  tin?: string;
  logoUrl?: string;
  filterLabel?: string;
}

const COLUMN_ALIASES: Record<keyof Omit<SparePart, 'id'>, string[]> = {
  sku: ['sku', 'partcode', 'partno', 'partnumber', 'itemcode', 'code', 'productcode'],
  name: ['name', 'partname', 'sparepart', 'itemname', 'product', 'productname', 'description', 'title'],
  category: ['category', 'cat', 'group', 'type', 'department'],
  brand: ['brand', 'make', 'manufacturer', 'supplier'],
  fitment: ['fitment', 'vehicle', 'vehiclefitment', 'model', 'application', 'compatibility'],
  unitLabel: ['unit', 'unitlabel', 'singleunit', 'uom', 'singleunitlabel'],
  packUnitLabel: ['pack', 'packlabel', 'packunit', 'packunitlabel', 'bulkunit'],
  packSize: ['packsize', 'qtyperpack', 'piecesperpack', 'unitspack', 'packqty'],
  costPrice: ['cost', 'costprice', 'unitcost', 'buyingprice', 'purchaseprice', 'costghs', 'costpriceghs'],
  retailPrice: ['retail', 'retailprice', 'price', 'sellingprice', 'unitprice', 'retailghs', 'retailpriceghs'],
  wholesalePrice: ['wholesale', 'wholesaleprice', 'wholesaleghs', 'wholesalepriceghs'],
  fleetPrice: ['fleet', 'fleetprice', 'fleetghs', 'fleetpriceghs'],
  distributorPrice: ['distributor', 'distributorprice', 'distributorghs', 'distributorpriceghs', 'distprice'],
  batchNumber: ['batch', 'batchno', 'batchnumber', 'lot', 'lotno', 'lotnumber', 'batchlot'],
  binLocation: ['bin', 'binlocation', 'rack', 'shelf', 'location', 'warehousebin'],
  stockPieces: ['stock', 'stockpieces', 'piecestock', 'qty', 'quantity', 'count', 'onhand', 'stockqty', 'pieces'],
  lowStockThreshold: ['threshold', 'lowstockthreshold', 'reorder', 'reorderlevel', 'minstock', 'alertlevel'],
  expiryDate: ['expiry', 'expirydate', 'exp', 'expiration', 'expdate'],
  isQuickPick: ['quickpick', 'isquickpick', 'posquickpick', 'featured'],
};

function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function buildFieldMap(headers: string[]): Partial<Record<keyof Omit<SparePart, 'id'>, string>> {
  const map: Partial<Record<keyof Omit<SparePart, 'id'>, string>> = {};
  const normalized = headers.map((h) => ({ raw: h, key: normalizeHeader(h) }));

  (Object.keys(COLUMN_ALIASES) as Array<keyof Omit<SparePart, 'id'>>).forEach((field) => {
    const aliases = COLUMN_ALIASES[field];
    // Prefer exact alias match first
    const exact = normalized.find((h) => aliases.includes(h.key));
    if (exact) {
      map[field] = exact.raw;
    }
  });
  return map;
}

function toCleanString(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  return String(raw).trim();
}

function parseNumberCell(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const str = String(raw).trim();
  if (!str) return null;
  // Strip currency codes/symbols, commas, and spaces
  const cleaned = str.replace(/gh[₵c]|₵|,|\s/gi, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function parseExpiryCell(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1000 && raw < 100000) {
    // Convert Excel serial date to YYYY-MM-DD
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const mm = String(parsed.m).padStart(2, '0');
      const dd = String(parsed.d).padStart(2, '0');
      return `${parsed.y}-${mm}-${dd}`.slice(0, 20);
    }
  }
  return String(raw).trim().slice(0, 20);
}

function parseBoolCell(raw: unknown): boolean {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw === 1;
  const str = String(raw ?? '').trim().toLowerCase();
  return str === 'true' || str === 'yes' || str === 'y' || str === '1';
}

function clampMoney(val: number): number {
  return round2(Math.min(1000000, Math.max(0, val)));
}

function getStockStatus(part: SparePart): string {
  if (part.stockPieces <= 0) return 'Out of Stock';
  if (part.stockPieces <= Math.max(2, Math.floor(part.lowStockThreshold / 2))) return 'Critical';
  if (part.stockPieces <= part.lowStockThreshold) return 'Low Stock';
  if (isExpiringSoon(part.expiryDate)) return 'Expiring Soon';
  return 'In Stock';
}

function sanitizeExportText(value: string): string {
  // Neutralize formula-leading characters when written as spreadsheet cells
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

export async function parseInventoryExcelFile(
  file: File,
  existingProducts: SparePart[]
): Promise<ParsedInventoryImportResult> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error('File is too large. Please upload an Excel or CSV file under 5 MB.');
  }

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!['xlsx', 'xls', 'csv'].includes(ext)) {
    throw new Error('Unsupported file format. Please select an .xlsx, .xls, or .csv file.');
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellFormula: false,
    cellHTML: false,
    cellDates: true,
  });

  if (!workbook.SheetNames.length) {
    throw new Error('The uploaded workbook has no sheets.');
  }

  // Prefer a sheet named "Inventory" if present, otherwise first non-instructions sheet
  const sheetName =
    workbook.SheetNames.find((n) => n.toLowerCase().includes('inventory')) ??
    workbook.SheetNames.find((n) => !n.toLowerCase().includes('instruction')) ??
    workbook.SheetNames[0];

  const worksheet = workbook.Sheets[sheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, {
    defval: '',
    raw: true,
  });

  if (rawObjects.length === 0) {
    throw new Error(`No data rows found in sheet "${sheetName}".`);
  }

  if (rawObjects.length > MAX_IMPORT_ROWS) {
    throw new Error(
      `This file contains ${rawObjects.length} rows. Please import up to ${MAX_IMPORT_ROWS} products per upload.`
    );
  }

  const headers = Object.keys(rawObjects[0] ?? {});
  const fieldMap = buildFieldMap(headers);

  if (!fieldMap.sku || !fieldMap.name) {
    const missing: string[] = [];
    if (!fieldMap.sku) missing.push('SKU');
    if (!fieldMap.name) missing.push('Part Name');
    throw new Error(
      `Missing required column(s): ${missing.join(', ')}. Download the Excel template to see the exact column layout.`
    );
  }

  const existingBySku = new Map<string, SparePart>();
  for (const p of existingProducts) {
    existingBySku.set(p.sku.trim().toUpperCase(), p);
  }

  const seenSkusInFile = new Set<string>();
  const rows: ParsedImportRow[] = [];
  const errors: ImportRowError[] = [];

  rawObjects.forEach((rawRow, idx) => {
    const rowNumber = idx + 2; // Excel row 1 is header
    const skuRaw = toCleanString(rawRow[fieldMap.sku!]).toUpperCase();
    const nameRaw = toCleanString(rawRow[fieldMap.name!]);

    // Skip completely empty trailing rows silently
    const hasAnyValue = Object.values(rawRow).some((v) => toCleanString(v) !== '');
    if (!hasAnyValue) return;

    if (skuRaw.length < 2) {
      errors.push({
        rowNumber,
        sku: skuRaw || '—',
        name: nameRaw || '—',
        reason: 'SKU is required and must be at least 2 characters.',
      });
      return;
    }

    if (nameRaw.length < 2) {
      errors.push({
        rowNumber,
        sku: skuRaw,
        name: nameRaw || '—',
        reason: 'Part Name is required and must be at least 2 characters.',
      });
      return;
    }

    if (seenSkusInFile.has(skuRaw)) {
      errors.push({
        rowNumber,
        sku: skuRaw,
        name: nameRaw,
        reason: 'Duplicate SKU within the uploaded file (skipped).',
      });
      return;
    }
    seenSkusInFile.add(skuRaw);

    const existing = existingBySku.get(skuRaw);
    const warnings: string[] = [];

    const readStr = (field: keyof Omit<SparePart, 'id'>): string =>
      fieldMap[field] ? toCleanString(rawRow[fieldMap[field]!]) : '';

    const readNum = (field: keyof Omit<SparePart, 'id'>): number | null =>
      fieldMap[field] ? parseNumberCell(rawRow[fieldMap[field]!]) : null;

    const cleanSku = skuRaw.slice(0, 40);
    if (skuRaw.length > 40) warnings.push('SKU trimmed to 40 characters.');

    const cleanName = nameRaw.slice(0, 140);
    if (nameRaw.length > 140) warnings.push('Name trimmed to 140 characters.');

    const rawCat = readStr('category');
    const category =
      rawCat.length >= 2
        ? rawCat.slice(0, 60)
        : existing?.category || 'General';

    const rawBrand = readStr('brand');
    const brand =
      rawBrand.length >= 1
        ? rawBrand.slice(0, 60)
        : existing?.brand || 'OEM';

    const rawFitment = readStr('fitment');
    const fitment = fieldMap.fitment && rawFitment
      ? rawFitment.slice(0, 120)
      : existing?.fitment ?? '';

    const rawUnit = readStr('unitLabel');
    const unitLabel = rawUnit ? rawUnit.slice(0, 24) : existing?.unitLabel || 'Pc';

    const rawPackUnit = readStr('packUnitLabel');
    const packUnitLabel = rawPackUnit
      ? rawPackUnit.slice(0, 24)
      : existing?.packUnitLabel || 'Box';

    const parsedPackSize = readNum('packSize');
    const packSize =
      parsedPackSize !== null
        ? Math.min(1000, Math.max(1, Math.round(parsedPackSize)))
        : existing?.packSize ?? 1;

    const parsedCost = readNum('costPrice');
    const parsedRetail = readNum('retailPrice');
    const parsedWholesale = readNum('wholesalePrice');
    const parsedFleet = readNum('fleetPrice');
    const parsedDistributor = readNum('distributorPrice');

    const costPrice =
      parsedCost !== null ? clampMoney(parsedCost) : existing?.costPrice ?? 0;
    const retailPrice =
      parsedRetail !== null ? clampMoney(parsedRetail) : existing?.retailPrice ?? 0;

    if (!existing && parsedRetail === null) {
      warnings.push('Retail price missing (set to 0.00).');
    }

    const wholesalePrice =
      parsedWholesale !== null
        ? clampMoney(parsedWholesale)
        : existing
          ? existing.wholesalePrice
          : retailPrice;

    const fleetPrice =
      parsedFleet !== null
        ? clampMoney(parsedFleet)
        : existing
          ? existing.fleetPrice
          : retailPrice;

    const distributorPrice =
      parsedDistributor !== null
        ? clampMoney(parsedDistributor)
        : existing
          ? existing.distributorPrice
          : retailPrice;

    const parsedStock = readNum('stockPieces');
    const stockPieces =
      parsedStock !== null
        ? Math.min(1000000, Math.max(0, Math.round(parsedStock)))
        : existing?.stockPieces ?? 0;

    const parsedThreshold = readNum('lowStockThreshold');
    const lowStockThreshold =
      parsedThreshold !== null
        ? Math.min(100000, Math.max(0, Math.round(parsedThreshold)))
        : existing?.lowStockThreshold ?? 8;

    const rawBatch = readStr('batchNumber').toUpperCase();
    const batchNumber = rawBatch
      ? rawBatch.slice(0, 40)
      : existing?.batchNumber || 'STD-001';

    const rawBin = readStr('binLocation');
    const binLocation = fieldMap.binLocation && rawBin
      ? rawBin.slice(0, 30)
      : existing?.binLocation ?? '';

    const rawExpiry = fieldMap.expiryDate ? parseExpiryCell(rawRow[fieldMap.expiryDate]) : '';
    const expiryDate = rawExpiry || (existing?.expiryDate ?? '');

    const isQuickPick = fieldMap.isQuickPick && toCleanString(rawRow[fieldMap.isQuickPick]) !== ''
      ? parseBoolCell(rawRow[fieldMap.isQuickPick])
      : existing?.isQuickPick ?? false;

    const product: SparePart = {
      id: existing ? existing.id : generateSafeId('part'),
      sku: cleanSku,
      name: cleanName,
      category,
      brand,
      fitment,
      unitLabel,
      packUnitLabel,
      packSize,
      retailPrice,
      wholesalePrice,
      fleetPrice,
      distributorPrice,
      costPrice,
      batchNumber,
      binLocation,
      stockPieces,
      lowStockThreshold,
      expiryDate,
      isQuickPick,
    };

    rows.push({
      rowNumber,
      action: existing ? 'update' : 'create',
      existingId: existing?.id,
      product,
      warnings,
    });
  });

  if (rows.length === 0 && errors.length === 0) {
    throw new Error('No valid spare part rows found in the uploaded file.');
  }

  return {
    fileName: file.name,
    sheetName,
    totalRows: rawObjects.length,
    rows,
    errors,
  };
}

export function downloadInventoryTemplateExcel(): void {
  const sampleRows = [
    {
      SKU: 'FLT-OIL-001',
      'Part Name': 'Heavy Duty Spin-On Oil Filter',
      Category: 'Filters',
      Brand: 'Fleetguard',
      Fitment: 'HOWO / Sinotruk 371HP',
      'Batch / Lot #': 'B2026-01',
      'Bin Location': 'A1-02',
      'Unit Label': 'Pc',
      'Pack Label': 'Box',
      'Pack Size': 6,
      'Piece Stock': 24,
      'Low-Stock Threshold': 8,
      'Cost Price (GHS)': 85.0,
      'Retail Price (GHS)': 125.0,
      'Wholesale Price (GHS)': 115.0,
      'Fleet Price (GHS)': 110.0,
      'Distributor Price (GHS)': 102.0,
      'Expiry Date': '',
      'Quick Pick': 'Yes',
    },
    {
      SKU: 'BRK-PAD-014',
      'Part Name': 'Front Brake Pad Set (Heavy Axle)',
      Category: 'Brakes',
      Brand: 'Brembo',
      Fitment: 'Shacman F3000 / HOWO A7',
      'Batch / Lot #': 'B2026-02',
      'Bin Location': 'B2-04',
      'Unit Label': 'Set',
      'Pack Label': 'Carton',
      'Pack Size': 4,
      'Piece Stock': 12,
      'Low-Stock Threshold': 4,
      'Cost Price (GHS)': 260.0,
      'Retail Price (GHS)': 380.0,
      'Wholesale Price (GHS)': 350.0,
      'Fleet Price (GHS)': 335.0,
      'Distributor Price (GHS)': 310.0,
      'Expiry Date': '',
      'Quick Pick': 'No',
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 15 },
    { wch: 34 },
    { wch: 14 },
    { wch: 14 },
    { wch: 24 },
    { wch: 14 },
    { wch: 13 },
    { wch: 11 },
    { wch: 11 },
    { wch: 10 },
    { wch: 12 },
    { wch: 18 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
    { wch: 15 },
    { wch: 20 },
    { wch: 14 },
    { wch: 11 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Inventory');

  const instructions = [
    { Field: 'SKU', Required: 'Yes', Notes: 'Unique part code (2–40 chars). Existing SKUs can be updated or skipped.' },
    { Field: 'Part Name', Required: 'Yes', Notes: 'Full spare part name (2–140 chars).' },
    { Field: 'Category', Required: 'No', Notes: 'Defaults to General if blank.' },
    { Field: 'Brand', Required: 'No', Notes: 'Defaults to OEM if blank.' },
    { Field: 'Fitment', Required: 'No', Notes: 'Compatible truck/machine model (max 120 chars).' },
    { Field: 'Batch / Lot #', Required: 'No', Notes: 'Defaults to STD-001 if blank.' },
    { Field: 'Bin Location', Required: 'No', Notes: 'Shelf/rack code (max 30 chars).' },
    { Field: 'Unit Label / Pack Label', Required: 'No', Notes: 'Defaults to Pc / Box.' },
    { Field: 'Pack Size', Required: 'No', Notes: 'Whole number 1–1000 (defaults to 1).' },
    { Field: 'Piece Stock', Required: 'No', Notes: 'Whole number 0–1,000,000.' },
    { Field: 'Low-Stock Threshold', Required: 'No', Notes: 'Whole number 0–100,000 (defaults to 8).' },
    { Field: 'Cost / Retail / Wholesale / Fleet / Distributor', Required: 'No', Notes: 'Amounts in GHS (0–1,000,000). Blank tier prices default to Retail.' },
    { Field: 'Expiry Date', Required: 'No', Notes: 'Optional YYYY-MM-DD date.' },
    { Field: 'Quick Pick', Required: 'No', Notes: 'Yes / No (show on POS Quick-Pick grid).' },
    { Field: 'Upload Limit', Required: '—', Notes: `Max ${MAX_IMPORT_ROWS} rows and 5 MB per upload (.xlsx, .xls, or .csv).` },
  ];
  const infoWs = XLSX.utils.json_to_sheet(instructions);
  infoWs['!cols'] = [{ wch: 36 }, { wch: 10 }, { wch: 68 }];
  XLSX.utils.book_append_sheet(wb, infoWs, 'Instructions');

  XLSX.writeFile(wb, 'ais-inventory-import-template.xlsx');
}

export function exportInventoryToExcel(products: SparePart[], meta: ExportMeta = {}): void {
  const exportedAt = new Date();
  const dateStamp = exportedAt.toISOString().slice(0, 10);

  let totalQty = 0;
  let totalCost = 0;
  let totalRetail = 0;
  let lowCount = 0;
  let outCount = 0;
  let expCount = 0;

  const dataRows = products.map((p) => {
    const qty = Math.max(0, p.stockPieces);
    const unitProfit = round2(p.retailPrice - p.costPrice);
    const costVal = round2(qty * p.costPrice);
    const retailVal = round2(qty * p.retailPrice);
    const profitVal = round2(retailVal - costVal);
    totalQty += qty;
    totalCost = round2(totalCost + costVal);
    totalRetail = round2(totalRetail + retailVal);
    if (qty <= 0) outCount += 1;
    else if (qty <= p.lowStockThreshold) lowCount += 1;
    if (isExpiringSoon(p.expiryDate)) expCount += 1;

    return {
      SKU: sanitizeExportText(p.sku),
      'Part Name': sanitizeExportText(p.name),
      Category: sanitizeExportText(p.category),
      Brand: sanitizeExportText(p.brand),
      Fitment: sanitizeExportText(p.fitment),
      'Batch / Lot #': sanitizeExportText(p.batchNumber),
      'Bin Location': sanitizeExportText(p.binLocation),
      'Unit Label': sanitizeExportText(p.unitLabel),
      'Pack Label': sanitizeExportText(p.packUnitLabel),
      'Pack Size': p.packSize,
      'Piece Stock': qty,
      'Low-Stock Threshold': p.lowStockThreshold,
      'Cost Price (GHS)': round2(p.costPrice),
      'Retail Price (GHS)': round2(p.retailPrice),
      'Wholesale Price (GHS)': round2(p.wholesalePrice),
      'Fleet Price (GHS)': round2(p.fleetPrice),
      'Distributor Price (GHS)': round2(p.distributorPrice),
      'Unit Profit (GHS)': unitProfit,
      'Stock Cost Value (GHS)': costVal,
      'Stock Retail Value (GHS)': retailVal,
      'Est. Stock Profit (GHS)': profitVal,
      'Expiry Date': sanitizeExportText(p.expiryDate),
      'Quick Pick': p.isQuickPick ? 'Yes' : 'No',
      Status: getStockStatus(p),
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(dataRows);
  ws['!cols'] = [
    { wch: 14 }, // SKU
    { wch: 32 }, // Name
    { wch: 15 }, // Category
    { wch: 14 }, // Brand
    { wch: 22 }, // Fitment
    { wch: 14 }, // Batch
    { wch: 12 }, // Bin
    { wch: 10 }, // Unit
    { wch: 10 }, // Pack
    { wch: 10 }, // Pack size
    { wch: 12 }, // Stock
    { wch: 17 }, // Threshold
    { wch: 15 }, // Cost
    { wch: 15 }, // Retail
    { wch: 17 }, // Wholesale
    { wch: 15 }, // Fleet
    { wch: 19 }, // Distributor
    { wch: 15 }, // Unit Profit
    { wch: 20 }, // Stock Cost Value
    { wch: 21 }, // Stock Retail Value
    { wch: 20 }, // Est. Stock Profit
    { wch: 13 }, // Expiry
    { wch: 10 }, // Quick Pick
    { wch: 13 }, // Status
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Inventory');

  const totalProfit = round2(totalRetail - totalCost);
  const marginPct = totalRetail > 0 ? round2((totalProfit / totalRetail) * 100) : 0;

  const summaryRows = [
    { Metric: 'Company / Branch', Value: meta.branchName || 'AIS Heavy Dreams Company Limited' },
    { Metric: 'Exported At', Value: formatShortDateTime(exportedAt.toISOString()) },
    { Metric: 'Filter Applied', Value: meta.filterLabel || 'All Inventory Items' },
    { Metric: 'Total SKUs Exported', Value: products.length },
    { Metric: 'Total Stock Pieces', Value: totalQty },
    { Metric: 'Total Stock Cost Value (GHS)', Value: totalCost },
    { Metric: 'Total Retail Stock Value (GHS)', Value: totalRetail },
    { Metric: 'Total Est. Stock Profit (GHS)', Value: totalProfit },
    { Metric: 'Gross Margin (%)', Value: marginPct },
    { Metric: 'Low-Stock Items', Value: lowCount },
    { Metric: 'Out-of-Stock Items', Value: outCount },
    { Metric: 'Expiring Soon Items', Value: expCount },
  ];
  const summaryWs = XLSX.utils.json_to_sheet(summaryRows);
  summaryWs['!cols'] = [{ wch: 30 }, { wch: 38 }];
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Summary');

  XLSX.writeFile(wb, `ais-inventory-${dateStamp}.xlsx`);
}

async function loadImageAsDataUrl(url: string): Promise<string | null> {
  try {
    if (!url) return null;
    if (url.startsWith('data:image/')) return url;
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function exportInventoryToPdf(
  products: SparePart[],
  settings?: Partial<StoreSettings>,
  companyProfile?: Partial<ExtendedCompanyProfile>,
  filterLabel?: string
): Promise<void> {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'pt',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 28;
  const now = new Date();
  const dateStamp = now.toISOString().slice(0, 10);

  const logoSrc =
    companyProfile?.logoUrl || companyProfile?.logoDataUrl || APP_CONFIG.brandLogoUrl;
  const logoDataUrl = await loadImageAsDataUrl(logoSrc);

  // Header band
  let textStartX = margin;
  if (logoDataUrl) {
    try {
      const format = logoDataUrl.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
      doc.addImage(logoDataUrl, format, margin, 22, 46, 46, undefined, 'FAST');
      textStartX = margin + 56;
    } catch {
      textStartX = margin;
    }
  }

  const branchName = settings?.branchName || 'AIS Heavy Dreams Company Limited';
  const contactParts = [
    settings?.address,
    settings?.phone ? `Tel: ${settings.phone}` : '',
    settings?.tin ? `TIN: ${settings.tin}` : '',
  ].filter(Boolean);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(branchName, textStartX, 38);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  if (contactParts.length > 0) {
    doc.text(contactParts.join('  |  '), textStartX, 51);
  }
  doc.text(
    `Spare Part Inventory & Valuation Report${filterLabel ? `  —  ${filterLabel}` : ''}`,
    textStartX,
    63
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(185, 28, 28);
  doc.text('INVENTORY REPORT', pageWidth - margin, 38, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Generated: ${formatShortDateTime(now.toISOString())}`, pageWidth - margin, 51, {
    align: 'right',
  });
  doc.text(`${products.length.toLocaleString('en-GH')} SKU${products.length === 1 ? '' : 's'}`, pageWidth - margin, 63, {
    align: 'right',
  });

  // Thin accent divider
  doc.setDrawColor(220, 38, 38);
  doc.setLineWidth(1.5);
  doc.line(margin, 76, pageWidth - margin, 76);

  // Totals for KPI summary cards
  let totalQty = 0;
  let totalCost = 0;
  let totalRetail = 0;
  let alertCount = 0;
  for (const p of products) {
    const qty = Math.max(0, p.stockPieces);
    totalQty += qty;
    totalCost += qty * p.costPrice;
    totalRetail += qty * p.retailPrice;
    if (qty <= p.lowStockThreshold) alertCount += 1;
  }
  const totalProfit = totalRetail - totalCost;
  const marginPct = totalRetail > 0 ? (totalProfit / totalRetail) * 100 : 0;

  // Compact 4-box KPI strip
  const boxGap = 10;
  const boxW = (pageWidth - margin * 2 - boxGap * 3) / 4;
  const boxY = 86;
  const boxH = 40;
  const kpiItems = [
    {
      label: 'TOTAL STOCK QTY',
      value: `${totalQty.toLocaleString('en-GH')} pcs`,
      sub: `${products.length} SKUs · ${alertCount} low/out`,
    },
    {
      label: 'STOCK COST VALUE',
      value: formatGHS(totalCost),
      sub: 'At unit cost price',
    },
    {
      label: 'RETAIL STOCK VALUE',
      value: formatGHS(totalRetail),
      sub: 'Potential gross sales',
    },
    {
      label: 'EST. STOCK PROFIT',
      value: formatGHS(totalProfit),
      sub: `${marginPct.toFixed(1)}% gross margin`,
    },
  ];

  kpiItems.forEach((kpi, idx) => {
    const x = margin + idx * (boxW + boxGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.75);
    doc.roundedRect(x, boxY, boxW, boxH, 4, 4, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label, x + 8, boxY + 12);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(idx === 3 && totalProfit >= 0 ? 4 : 15, idx === 3 && totalProfit >= 0 ? 120 : 23, idx === 3 && totalProfit >= 0 ? 87 : 42);
    doc.text(kpi.value, x + 8, boxY + 25);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.sub, x + 8, boxY + 35);
  });

  const body = products.map((p) => {
    const qty = Math.max(0, p.stockPieces);
    const estProfit = qty * (p.retailPrice - p.costPrice);
    return [
      p.sku,
      p.brand ? `${p.name}\n${p.brand}${p.fitment ? ` · ${p.fitment}` : ''}` : p.name,
      p.category,
      `${p.batchNumber}${p.binLocation ? `\n${p.binLocation}` : ''}`,
      `${qty.toLocaleString('en-GH')} ${p.unitLabel}`,
      String(p.lowStockThreshold),
      formatGHS(p.costPrice, false),
      formatGHS(p.retailPrice, false),
      formatGHS(p.wholesalePrice, false),
      formatGHS(estProfit, false),
      getStockStatus(p),
    ];
  });

  autoTable(doc, {
    startY: boxY + boxH + 12,
    margin: { left: margin, right: margin, bottom: 28 },
    head: [[
      'SKU',
      'Spare Part & Fitment',
      'Category',
      'Batch / Bin',
      'Stock',
      'Thr.',
      'Cost',
      'Retail',
      'Wholesale',
      'Est. Profit',
      'Status',
    ]],
    body,
    foot: [[
      'TOTAL',
      `${products.length.toLocaleString('en-GH')} SKU${products.length === 1 ? '' : 's'}`,
      '',
      '',
      totalQty.toLocaleString('en-GH'),
      '',
      formatGHS(totalCost, false),
      formatGHS(totalRetail, false),
      '',
      formatGHS(totalProfit, false),
      '',
    ]],
    theme: 'striped',
    styles: {
      fontSize: 7.2,
      cellPadding: 4,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.4,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7,
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 7.3,
    },
    alternateRowStyles: {
      fillColor: [250, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 66, fontStyle: 'bold' },
      1: { cellWidth: 168 },
      2: { cellWidth: 64 },
      3: { cellWidth: 66 },
      4: { halign: 'right', cellWidth: 52 },
      5: { halign: 'right', cellWidth: 32 },
      6: { halign: 'right', cellWidth: 58 },
      7: { halign: 'right', cellWidth: 58 },
      8: { halign: 'right', cellWidth: 58 },
      9: { halign: 'right', cellWidth: 64 },
      10: { halign: 'center', cellWidth: 62 },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 10) {
        const status = String(data.cell.raw ?? '');
        if (status === 'Out of Stock' || status === 'Critical') {
          data.cell.styles.textColor = [185, 28, 28];
          data.cell.styles.fontStyle = 'bold';
        } else if (status === 'Low Stock' || status === 'Expiring Soon') {
          data.cell.styles.textColor = [180, 83, 9];
          data.cell.styles.fontStyle = 'bold';
        } else {
          data.cell.styles.textColor = [4, 120, 87];
        }
      }
    },
    didDrawPage: () => {
      const pageCount = doc.getNumberOfPages();
      const pageNumber = doc.getCurrentPageInfo().pageNumber;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `${branchName} · Confidential Inventory Valuation`,
        margin,
        pageHeight - 12
      );
      doc.text(
        `Page ${pageNumber} of ${pageCount}`,
        pageWidth - margin,
        pageHeight - 12,
        { align: 'right' }
      );
    },
  });

  doc.save(`ais-inventory-${dateStamp}.pdf`);
}
