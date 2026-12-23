import type {
  CartItem,
  DiscountMode,
  PricingTier,
  SparePart,
  StoreSettings,
  TaxBreakdown,
  TaxMode,
} from '../types/pos';

export function formatGHS(value: number, showSymbol = true): string {
  const safe = Number.isFinite(value) ? value : 0;
  const formatted = safe.toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return showSymbol ? `GHS ${formatted}` : formatted;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function getTierLabel(tier: PricingTier): string {
  switch (tier) {
    case 'wholesale':
      return 'Wholesale';
    case 'fleet':
      return 'Fleet';
    case 'distributor':
      return 'Distributor';
    default:
      return 'Retail';
  }
}

export function getSingleUnitPrice(part: SparePart, tier: PricingTier): number {
  switch (tier) {
    case 'wholesale':
      return part.wholesalePrice;
    case 'fleet':
      return part.fleetPrice;
    case 'distributor':
      return part.distributorPrice;
    default:
      return part.retailPrice;
  }
}

export function getUnitPrice(
  part: SparePart,
  tier: PricingTier,
  unitMode: 'single' | 'pack'
): number {
  const single = getSingleUnitPrice(part, tier);
  if (unitMode === 'pack') {
    return round2(single * Math.max(1, part.packSize));
  }
  return round2(single);
}

export function getEffectivePieces(item: Pick<CartItem, 'qty' | 'unitMode' | 'packSize'>): number {
  return item.unitMode === 'pack' ? item.qty * Math.max(1, item.packSize) : item.qty;
}

export function calculateGhanaTaxes(
  subtotal: number,
  discountMode: DiscountMode,
  discountValue: number,
  taxMode: TaxMode,
  settings: Pick<StoreSettings, 'nhilRate' | 'getfundRate' | 'covidRate' | 'vatRate'>
): TaxBreakdown {
  const safeSubtotal = Math.max(0, round2(subtotal));
  const rawDiscount =
    discountMode === 'percent'
      ? (safeSubtotal * Math.min(100, Math.max(0, discountValue))) / 100
      : Math.max(0, discountValue);
  const discountAmount = round2(Math.min(safeSubtotal, rawDiscount));
  const afterDiscount = round2(safeSubtotal - discountAmount);

  if (taxMode === 'exempt' || afterDiscount <= 0) {
    return {
      subtotal: safeSubtotal,
      discountAmount,
      taxableBase: afterDiscount,
      nhilAmount: 0,
      getfundAmount: 0,
      covidAmount: 0,
      vatAmount: 0,
      totalTax: 0,
      total: afterDiscount,
    };
  }

  const nhilPct = Math.max(0, settings.nhilRate) / 100;
  const getfundPct = Math.max(0, settings.getfundRate) / 100;
  const covidPct = Math.max(0, settings.covidRate) / 100;
  const levyPct = nhilPct + getfundPct + covidPct;
  const vatPct = Math.max(0, settings.vatRate) / 100;

  if (taxMode === 'exclusive') {
    // Standard Ghana GRA cascading calculation: levies on value, VAT on value + levies
    const nhilAmount = round2(afterDiscount * nhilPct);
    const getfundAmount = round2(afterDiscount * getfundPct);
    const covidAmount = round2(afterDiscount * covidPct);
    const vatBase = afterDiscount + nhilAmount + getfundAmount + covidAmount;
    const vatAmount = round2(vatBase * vatPct);
    const totalTax = round2(nhilAmount + getfundAmount + covidAmount + vatAmount);
    return {
      subtotal: safeSubtotal,
      discountAmount,
      taxableBase: afterDiscount,
      nhilAmount,
      getfundAmount,
      covidAmount,
      vatAmount,
      totalTax,
      total: round2(afterDiscount + totalTax),
    };
  }

  // Inclusive: extract base from gross total using exact cascading multiplier
  const multiplier = (1 + levyPct) * (1 + vatPct);
  const taxableBase = round2(afterDiscount / multiplier);
  const nhilAmount = round2(taxableBase * nhilPct);
  const getfundAmount = round2(taxableBase * getfundPct);
  const covidAmount = round2(taxableBase * covidPct);
  const vatAmount = round2(afterDiscount - taxableBase - nhilAmount - getfundAmount - covidAmount);
  const totalTax = round2(nhilAmount + getfundAmount + covidAmount + vatAmount);

  return {
    subtotal: safeSubtotal,
    discountAmount,
    taxableBase,
    nhilAmount,
    getfundAmount,
    covidAmount,
    vatAmount,
    totalTax,
    total: afterDiscount,
  };
}

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}-${ts}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function generateInvoiceNumber(sequence: number): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const seq = String(1000 + sequence).padStart(4, '0');
  return `AIS-${yy}${mm}${dd}-${seq}`;
}

export function generateShiftCode(): string {
  const now = new Date();
  const yy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const session = now.getHours() < 14 ? 'AM' : 'PM';
  return `SHF-${yy}${mm}${dd}-${session}`;
}

export function formatShortDateTime(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-GH', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatShortTime(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString('en-GH', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function isExpiringSoon(expiryDate: string, daysThreshold = 45): boolean {
  if (!expiryDate) return false;
  const exp = new Date(expiryDate);
  if (Number.isNaN(exp.getTime())) return false;
  const diffDays = (exp.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
  return diffDays <= daysThreshold;
}
