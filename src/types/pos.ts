export type PricingTier = 'retail' | 'wholesale' | 'fleet' | 'distributor';
export type TaxMode = 'exclusive' | 'inclusive' | 'exempt';
export type DiscountMode = 'amount' | 'percent';
export type PaymentMethod = 'cash' | 'momo' | 'bank' | 'split';
export type MomoProvider = '' | 'MTN MoMo' | 'Telecel Cash' | 'AirtelTigo Money';
export type AppView =
  | 'dashboard'
  | 'pos'
  | 'customers'
  | 'quotations'
  | 'inventory'
  | 'expenses'
  | 'reports'
  | 'shift-report'
  | 'services'
  | 'staff'
  | 'audit'
  | 'admin';

export interface StoreSettings {
  branchName: string;
  address: string;
  phone: string;
  tin: string;
  currency: 'GHS';
  nhilRate: number;
  getfundRate: number;
  covidRate: number;
  vatRate: number;
  taxMode: TaxMode;
  receiptFooter: string;
  seeded: boolean;
}

export interface SparePart {
  id: string;
  sku: string;
  name: string;
  category: string;
  brand: string;
  fitment: string;
  unitLabel: string;      // e.g., "Pc"
  packUnitLabel: string;  // e.g., "Box", "Set", "Carton"
  packSize: number;       // number of pieces per pack unit
  retailPrice: number;    // price per single piece
  wholesalePrice: number;
  fleetPrice: number;
  distributorPrice: number;
  costPrice: number;
  batchNumber: string;
  binLocation: string;
  stockPieces: number;
  lowStockThreshold: number;
  expiryDate: string;     // optional YYYY-MM-DD for lubricants/chemicals/rubber seals
  isQuickPick: boolean;
}

export interface Customer {
  id: string;
  name: string;
  company: string;
  phone: string;
  location: string;
  tin: string;
  tier: PricingTier;
  discountPercent: number;
  creditLimit: number;
}

export interface CartItem {
  productId: string;
  sku: string;
  name: string;
  batchNumber: string;
  binLocation: string;
  unitMode: 'single' | 'pack';
  unitLabel: string;
  packUnitLabel: string;
  packSize: number;
  qty: number;
  unitPrice: number;      // price for the active unitMode (single or pack)
  originalUnitPrice?: number; // catalog/tier unit price before cashier override
  lineTotal: number;
  availableStockPieces: number;
  lowStockThreshold: number;
  expiryDate: string;
}

export interface HeldCart {
  id: string;
  label: string;
  customerId: string;
  customerName: string;
  items: CartItem[];
  discountMode: DiscountMode;
  discountValue: number;
  taxMode: TaxMode;
  subtotal: number;
  total: number;
  cashierName: string;
  note: string;
  heldAt: string;
}

export interface Shift {
  id: string;
  shiftCode: string;
  cashierName: string;
  status: 'open' | 'closed';
  openingFloat: number;
  cashSales: number;
  momoSales: number;
  telecelSales: number;
  airtelTigoSales: number;
  bankSales: number;
  totalSales: number;
  totalTax: number;
  totalDiscount: number;
  transactionCount: number;
  countedCash: number;
  expectedCash: number;
  variance: number;
  openedAt: string;
  closedAt: string;
}

export interface SaleItem {
  productId: string;
  sku: string;
  name: string;
  batchNumber: string;
  unitMode: 'single' | 'pack';
  unitName: string;
  packSize: number;
  qty: number;
  piecesDeducted: number;
  unitPrice: number;
  originalUnitPrice?: number; // catalog/tier unit price when cashier adjusted price
  lineTotal: number;
}

export interface Sale {
  id: string;
  invoiceNumber: string;
  shiftId: string;
  customerId: string;
  customerName: string;
  customerTier: PricingTier;
  cashierName: string;
  items: SaleItem[];
  subtotal: number;
  discountAmount: number;
  taxMode: TaxMode;
  nhilAmount: number;
  getfundAmount: number;
  covidAmount: number;
  vatAmount: number;
  totalTax: number;
  total: number;
  paymentMethod: PaymentMethod;
  cashPaid: number;
  momoPaid: number;
  momoProvider: MomoProvider;
  momoRef: string;
  bankPaid: number;
  changeDue: number;
  amountPaid?: number;
  balanceDue?: number;
  status: 'completed' | 'voided';
  recordedAt: string;
}

export type CustomerTransactionType = 'debt_recovery' | 'deposit';

export interface CustomerTransaction {
  id: string;
  refNumber: string;
  customerId: string;
  customerName: string;
  type: CustomerTransactionType;
  amount: number;
  paymentMethod: 'cash' | 'momo' | 'bank';
  momoProvider?: MomoProvider;
  reference?: string;
  invoiceNumber?: string;
  note: string;
  recordedBy: string;
  recordedAt: string;
}

export interface TaxBreakdown {
  subtotal: number;
  discountAmount: number;
  taxableBase: number;
  nhilAmount: number;
  getfundAmount: number;
  covidAmount: number;
  vatAmount: number;
  totalTax: number;
  total: number;
}

export type QuotationStatus = 'draft' | 'sent' | 'approved' | 'converted' | 'expired';

export interface QuotationItem {
  productId: string;
  sku: string;
  name: string;
  batchNumber: string;
  unitMode: 'single' | 'pack';
  unitLabel: string;
  packUnitLabel: string;
  packSize: number;
  qty: number;
  unitPrice: number;
  lineTotal: number;
}

export interface Quotation {
  id: string;
  quoteNumber: string;
  customerId: string;
  customerName: string;
  customerTier: PricingTier;
  items: QuotationItem[];
  taxMode: TaxMode;
  subtotal: number;
  totalTax: number;
  total: number;
  validUntil: string;
  status: QuotationStatus;
  notes: string;
  createdBy: string;
  createdAtIso: string;
  archived?: boolean;
  deletedAt?: string;
}

export type ExpenseType = 'expense' | 'cash-in' | 'cash-out';
export type ExpenseCategory =
  | 'Fuel & Delivery'
  | 'Utilities (ECG/Water)'
  | 'Loading & Handling'
  | 'Packaging & Supplies'
  | 'Maintenance & Repairs'
  | 'Staff Meals & Welfare'
  | 'Drawer Top-Up'
  | 'Bank Drop'
  | 'Other';

export interface ExpenseEntry {
  id: string;
  refNumber: string;
  type: ExpenseType;
  category: ExpenseCategory;
  description: string;
  amount: number;
  paymentSource: 'Cash Drawer' | 'MTN MoMo' | 'Bank Account';
  status: 'approved' | 'pending';
  recordedBy: string;
  recordedAt: string;
  archived?: boolean;
  deletedAt?: string;
}

export interface ServiceItem {
  id: string;
  code: string;
  name: string;
  category: string;
  durationLabel: string;
  retailRate: number;
  wholesaleRate: number;
  fleetRate: number;
  distributorRate: number;
  active: boolean;
  description: string;
}

export type StaffRole = 'Admin' | 'Manager' | 'Cashier' | 'Storekeeper';

export interface StaffPermissions {
  canApplyDiscount: boolean;
  canVoidInvoice: boolean;
  canEditPricing: boolean;
  canViewCostMargin: boolean;
  canCloseShift: boolean;
  canManageInventory: boolean;
  canManageExpenses: boolean;
  canManageStaff: boolean;
}

export interface StaffMember {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: StaffRole;
  status: 'active' | 'inactive';
  branch: string;
  /** Legacy plaintext PIN retained only for backward compatibility with older records. */
  pinCode?: string;
  /** Salted SHA-256 hash of the staff PIN. */
  pinHash?: string;
  /** Per-user random hex salt used with pinHash. */
  pinSalt?: string;
  lastActive: string;
  department?: string;
  qualityAssigned?: boolean;
  accessibleTabs?: AppView[];
  permissions: StaffPermissions;
  archived?: boolean;
  deletedAt?: string;
}

export type AuditModule =
  | 'POS'
  | 'Quotations'
  | 'Inventory'
  | 'Expenses'
  | 'Shift'
  | 'Services'
  | 'Customers'
  | 'Staff'
  | 'Settings';

export interface AuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: StaffRole;
  module: AuditModule;
  action: string;
  details: string;
  severity: 'info' | 'warning' | 'critical';
}

export interface ExtendedCompanyProfile {
  tagline: string;
  email: string;
  currencySymbol: string;
  logoDataUrl: string;
  logoUrl?: string;
  logoStoragePath?: string;
  momoProvider: string;
  momoNumber: string;
  momoAccountName: string;
  momoMerchantId: string;
  momoInstructions: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  bankBranchCode: string;
  bankInstructions: string;
  smsLowStock: boolean;
  smsShiftClose: boolean;
  emailDailyReport: boolean;
  emailLargeDiscount: boolean;
  discountAlertThreshold: number;
  bulkTiers: Array<{ minQty: number; discountPct: number; label: string }>;
}

export interface StoreBackupData {
  settings: StoreSettings;
  companyProfile?: ExtendedCompanyProfile;
  products: SparePart[];
  customers: Customer[];
  heldCarts: HeldCart[];
  shifts: Shift[];
  sales: Sale[];
  quotations: Quotation[];
  expenses: ExpenseEntry[];
  services: ServiceItem[];
  staff: StaffMember[];
  auditLogs: AuditEntry[];
  customerTransactions?: CustomerTransaction[];
}

export interface StoreBackupSnapshot {
  schemaVersion: number;
  exportedAt: string;
  source: 'local-state' | 'firestore-full-export';
  recordCounts: Record<string, number>;
  data: StoreBackupData;
}
