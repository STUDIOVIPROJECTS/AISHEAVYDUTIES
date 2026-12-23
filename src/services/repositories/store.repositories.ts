import {
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { APP_CONFIG } from '../../config/app.config';
import {
  DEFAULT_STORE_SETTINGS,
  INITIAL_AUDIT_LOGS,
  INITIAL_CUSTOMERS,
  INITIAL_EXPENSES,
  INITIAL_HELD_CARTS,
  INITIAL_PRODUCTS,
  INITIAL_QUOTATIONS,
  INITIAL_SALES,
  INITIAL_SERVICES,
  INITIAL_SHIFT,
  INITIAL_STAFF,
} from '../../data/seedData';
import { createPinCredential } from '../../lib/security';
import type {
  AuditEntry,
  Customer,
  CustomerTransaction,
  ExpenseEntry,
  ExtendedCompanyProfile,
  HeldCart,
  Quotation,
  Sale,
  ServiceItem,
  Shift,
  SparePart,
  StaffMember,
  StoreBackupData,
  StoreSettings,
} from '../../types/pos';
import {
  db,
  handleFirestoreError,
  OperationType,
  withRetry,
} from '../firebase/firestore';
import {
  BaseFirestoreSubcollectionRepository,
  stripFirestoreMeta,
  stripUndefinedFields,
} from './base.repository';

// Concrete repositories (hard delete is disabled except on Admin-only product removal and ephemeral heldCarts)
export const productRepository = new BaseFirestoreSubcollectionRepository<SparePart>(
  'products',
  APP_CONFIG.collectionLimits.products,
  true
);
export const customerRepository = new BaseFirestoreSubcollectionRepository<Customer>(
  'customers',
  APP_CONFIG.collectionLimits.customers,
  false
);
// Ephemeral parked POS carts are safe to remove when recalled/discarded
export const heldCartRepository = new BaseFirestoreSubcollectionRepository<HeldCart>(
  'heldCarts',
  APP_CONFIG.collectionLimits.heldCarts,
  true
);
export const shiftRepository = new BaseFirestoreSubcollectionRepository<Shift>(
  'shifts',
  APP_CONFIG.collectionLimits.shifts,
  false
);
export const saleRepository = new BaseFirestoreSubcollectionRepository<Sale>(
  'sales',
  APP_CONFIG.collectionLimits.sales,
  false
);
export const quotationRepository = new BaseFirestoreSubcollectionRepository<Quotation>(
  'quotations',
  APP_CONFIG.collectionLimits.quotations,
  false
);
export const expenseRepository = new BaseFirestoreSubcollectionRepository<ExpenseEntry>(
  'expenses',
  APP_CONFIG.collectionLimits.expenses,
  false
);
export const serviceRepository = new BaseFirestoreSubcollectionRepository<ServiceItem>(
  'services',
  APP_CONFIG.collectionLimits.services,
  false
);
export const staffRepository = new BaseFirestoreSubcollectionRepository<StaffMember>(
  'staff',
  APP_CONFIG.collectionLimits.staff,
  false
);
export const auditRepository = new BaseFirestoreSubcollectionRepository<AuditEntry>(
  'auditLogs',
  APP_CONFIG.collectionLimits.auditLogs,
  false
);
export const customerTransactionRepository =
  new BaseFirestoreSubcollectionRepository<CustomerTransaction>(
    'customerTransactions',
    APP_CONFIG.collectionLimits.customerTransactions,
    false
  );

// Relational lookup helpers across store subcollections
export function findSalesByCustomer(storeId: string, customerId: string, maxItems = 100) {
  return saleRepository.findByField(storeId, 'customerId', customerId, maxItems);
}

export function findSalesByShift(storeId: string, shiftId: string, maxItems = 200) {
  return saleRepository.findByField(storeId, 'shiftId', shiftId, maxItems);
}

export function findQuotationsByCustomer(storeId: string, customerId: string, maxItems = 100) {
  return quotationRepository.findByField(storeId, 'customerId', customerId, maxItems);
}

export function findTransactionsByCustomer(storeId: string, customerId: string, maxItems = 100) {
  return customerTransactionRepository.findByField(storeId, 'customerId', customerId, maxItems);
}

export async function findStaffByEmail(
  storeId: string,
  email: string
): Promise<StaffMember | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  const { items } = await staffRepository.list(storeId);
  return (
    items.find((m) => !m.archived && m.email.trim().toLowerCase() === normalized) ?? null
  );
}

export type StoreCollectionKey =
  | 'products'
  | 'customers'
  | 'heldCarts'
  | 'shifts'
  | 'sales'
  | 'quotations'
  | 'expenses'
  | 'services'
  | 'staff'
  | 'auditLogs'
  | 'customerTransactions';

const COLLECTION_REPOSITORIES: Record<
  StoreCollectionKey,
  BaseFirestoreSubcollectionRepository<{ id: string }>
> = {
  products: productRepository,
  customers: customerRepository,
  heldCarts: heldCartRepository,
  shifts: shiftRepository,
  sales: saleRepository,
  quotations: quotationRepository,
  expenses: expenseRepository,
  services: serviceRepository,
  staff: staffRepository,
  auditLogs: auditRepository,
  customerTransactions: customerTransactionRepository,
};

export async function getStoreCollectionCounts(
  storeId: string
): Promise<Record<StoreCollectionKey, number>> {
  const keys = Object.keys(COLLECTION_REPOSITORIES) as StoreCollectionKey[];
  const counts = await Promise.all(
    keys.map((key) => COLLECTION_REPOSITORIES[key].count(storeId))
  );
  const out = {} as Record<StoreCollectionKey, number>;
  keys.forEach((key, idx) => {
    out[key] = counts[idx];
  });
  return out;
}

export function getStoreCollectionPage(
  storeId: string,
  collectionKey: StoreCollectionKey,
  pageSize = 25,
  afterDocId?: string | null
) {
  return COLLECTION_REPOSITORIES[collectionKey].listPage(storeId, pageSize, afterDocId);
}

export function getStoreRecordById(
  storeId: string,
  collectionKey: StoreCollectionKey,
  docId: string
) {
  return COLLECTION_REPOSITORIES[collectionKey].getById(storeId, docId);
}

export const storeSettingsRepository = {
  async get(storeId: string): Promise<StoreSettings | null> {
    const path = `stores/${storeId}`;
    try {
      const snap = await withRetry(() => getDoc(doc(db, 'stores', storeId)));
      if (!snap.exists()) return null;
      return stripFirestoreMeta(snap.data()) as StoreSettings;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  },

  async update(storeId: string, settings: StoreSettings): Promise<void> {
    const path = `stores/${storeId}`;
    try {
      const ref = doc(db, 'stores', storeId);
      const snap = await withRetry(() => getDoc(ref));
      const payload = {
        branchName: settings.branchName.trim().slice(0, 120),
        address: settings.address.trim().slice(0, 200),
        phone: settings.phone.trim().slice(0, 40),
        tin: settings.tin.trim().slice(0, 40),
        currency: 'GHS' as const,
        nhilRate: Number(settings.nhilRate),
        getfundRate: Number(settings.getfundRate),
        covidRate: Number(settings.covidRate),
        vatRate: Number(settings.vatRate),
        taxMode: settings.taxMode,
        receiptFooter: settings.receiptFooter.trim().slice(0, 300),
        seeded: Boolean(settings.seeded),
        updatedAt: serverTimestamp(),
      };
      if (!snap.exists()) {
        await setDoc(ref, {
          ...payload,
          ownerId: storeId,
          createdAt: serverTimestamp(),
        });
        return;
      }
      await updateDoc(ref, {
        branchName: payload.branchName,
        address: payload.address,
        phone: payload.phone,
        tin: payload.tin,
        nhilRate: payload.nhilRate,
        getfundRate: payload.getfundRate,
        covidRate: payload.covidRate,
        vatRate: payload.vatRate,
        taxMode: payload.taxMode,
        receiptFooter: payload.receiptFooter,
        seeded: payload.seeded,
        updatedAt: payload.updatedAt,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  },
};

export const companyProfileRepository = {
  async get(storeId: string): Promise<Partial<ExtendedCompanyProfile> | null> {
    const path = `stores/${storeId}/config/profile`;
    try {
      const snap = await withRetry(() =>
        getDoc(doc(db, 'stores', storeId, 'config', 'profile'))
      );
      if (!snap.exists()) return null;
      return stripFirestoreMeta(snap.data()) as Partial<ExtendedCompanyProfile>;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  },

  async save(storeId: string, profile: ExtendedCompanyProfile): Promise<void> {
    const path = `stores/${storeId}/config/profile`;
    try {
      await setDoc(
        doc(db, 'stores', storeId, 'config', 'profile'),
        {
          tagline: profile.tagline.trim().slice(0, 140),
          email: profile.email.trim().slice(0, 160),
          currencySymbol: profile.currencySymbol.trim().slice(0, 8),
          logoUrl: (profile.logoUrl || '').trim().slice(0, 1000),
          logoStoragePath: (profile.logoStoragePath || '').trim().slice(0, 300),
          momoProvider: profile.momoProvider.trim().slice(0, 60),
          momoNumber: profile.momoNumber.trim().slice(0, 40),
          momoAccountName: profile.momoAccountName.trim().slice(0, 120),
          momoMerchantId: profile.momoMerchantId.trim().slice(0, 40),
          momoInstructions: profile.momoInstructions.trim().slice(0, 240),
          bankName: profile.bankName.trim().slice(0, 120),
          bankAccountNumber: profile.bankAccountNumber.trim().slice(0, 60),
          bankAccountName: profile.bankAccountName.trim().slice(0, 120),
          bankBranchCode: profile.bankBranchCode.trim().slice(0, 40),
          bankInstructions: profile.bankInstructions.trim().slice(0, 240),
          smsLowStock: Boolean(profile.smsLowStock),
          smsShiftClose: Boolean(profile.smsShiftClose),
          emailDailyReport: Boolean(profile.emailDailyReport),
          emailLargeDiscount: Boolean(profile.emailLargeDiscount),
          discountAlertThreshold: Math.max(
            0,
            Math.min(100, Number(profile.discountAlertThreshold))
          ),
          bulkTiers: profile.bulkTiers.slice(0, 12),
          ownerId: storeId,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  },
};

export interface MigrationLedgerRecord {
  appliedVersions: string[];
  lastAppliedVersion: string;
  lastDescription: string;
  updatedAt?: unknown;
}

export const migrationLedgerRepository = {
  async getLedger(storeId: string): Promise<MigrationLedgerRecord | null> {
    const path = `stores/${storeId}/config/migrations`;
    try {
      const snap = await withRetry(() =>
        getDoc(doc(db, 'stores', storeId, 'config', 'migrations'))
      );
      if (!snap.exists()) return null;
      const data = snap.data();
      return {
        appliedVersions: Array.isArray(data.appliedVersions)
          ? data.appliedVersions.filter((v): v is string => typeof v === 'string')
          : [],
        lastAppliedVersion:
          typeof data.lastAppliedVersion === 'string' ? data.lastAppliedVersion : '',
        lastDescription:
          typeof data.lastDescription === 'string' ? data.lastDescription : '',
        updatedAt: data.updatedAt,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  },

  async getAppliedVersions(storeId: string): Promise<Set<string>> {
    const ledger = await this.getLedger(storeId);
    return new Set(ledger?.appliedVersions ?? []);
  },

  async recordVersion(
    storeId: string,
    version: string,
    description: string
  ): Promise<void> {
    const path = `stores/${storeId}/config/migrations`;
    try {
      const ref = doc(db, 'stores', storeId, 'config', 'migrations');
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        const current = snap.exists() && Array.isArray(snap.data().appliedVersions)
          ? (snap.data().appliedVersions as unknown[]).filter((v): v is string => typeof v === 'string')
          : [];
        const nextVersions = current.includes(version)
          ? current
          : [...current, version].slice(0, 100);
        tx.set(ref, {
          appliedVersions: nextVersions,
          lastAppliedVersion: version.slice(0, 80),
          lastDescription: description.slice(0, 240),
          ownerId: storeId,
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  },
};

export interface StoreSnapshotData {
  settings: StoreSettings;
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
  customerTransactions: CustomerTransaction[];
  isSeeded: boolean;
  truncatedCollections: string[];
}

export interface SeedResult {
  createdCount: number;
  skippedCount: number;
}

export interface StoreSubscriptionCallbacks {
  onSettings: (settings: StoreSettings) => void;
  onCompanyProfile: (profile: Partial<ExtendedCompanyProfile>) => void;
  onProducts: (items: SparePart[], truncated: boolean) => void;
  onCustomers: (items: Customer[], truncated: boolean) => void;
  onHeldCarts: (items: HeldCart[], truncated: boolean) => void;
  onShifts: (items: Shift[], truncated: boolean) => void;
  onSales: (items: Sale[], truncated: boolean) => void;
  onQuotations: (items: Quotation[], truncated: boolean) => void;
  onExpenses: (items: ExpenseEntry[], truncated: boolean) => void;
  onServices: (items: ServiceItem[], truncated: boolean) => void;
  onStaff: (items: StaffMember[], truncated: boolean) => void;
  onAuditLogs: (items: AuditEntry[], truncated: boolean) => void;
  onCustomerTransactions: (items: CustomerTransaction[], truncated: boolean) => void;
  onError: (error: unknown, path: string) => void;
}

/**
 * Create-only initializer for the shared store root settings document.
 * NEVER inserts dummy/sample business records and NEVER overwrites existing settings.
 */
export async function ensureStoreRootExists(storeId: string): Promise<boolean> {
  const path = `stores/${storeId}`;
  try {
    const ref = doc(db, 'stores', storeId);
    const snap = await withRetry(() => getDoc(ref));
    if (snap.exists()) {
      return false;
    }
    const now = serverTimestamp();
    await setDoc(ref, {
      ...DEFAULT_STORE_SETTINGS,
      seeded: false,
      ownerId: storeId,
      createdAt: now,
      updatedAt: now,
    });
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Attaches bounded real-time Firestore onSnapshot listeners across the entire shared
 * store workspace with deterministic descending timestamps on transactional logs.
 */
export function subscribeToStore(
  storeId: string,
  callbacks: StoreSubscriptionCallbacks
): Unsubscribe {
  const unsubscribers: Unsubscribe[] = [];

  const settingsPath = `stores/${storeId}`;
  unsubscribers.push(
    onSnapshot(
      doc(db, 'stores', storeId),
      (snap) => {
        if (!snap.exists()) return;
        callbacks.onSettings(stripFirestoreMeta(snap.data()) as StoreSettings);
      },
      (err) => callbacks.onError(err, settingsPath)
    )
  );

  const profilePath = `stores/${storeId}/config/profile`;
  unsubscribers.push(
    onSnapshot(
      doc(db, 'stores', storeId, 'config', 'profile'),
      (snap) => {
        if (!snap.exists()) return;
        callbacks.onCompanyProfile(
          stripFirestoreMeta(snap.data()) as Partial<ExtendedCompanyProfile>
        );
      },
      (err) => callbacks.onError(err, profilePath)
    )
  );

  unsubscribers.push(
    productRepository.subscribe(storeId, callbacks.onProducts, callbacks.onError)
  );
  unsubscribers.push(
    customerRepository.subscribe(storeId, callbacks.onCustomers, callbacks.onError)
  );
  unsubscribers.push(
    heldCartRepository.subscribe(storeId, callbacks.onHeldCarts, callbacks.onError)
  );
  unsubscribers.push(
    shiftRepository.subscribe(
      storeId,
      (items, truncated) => {
        callbacks.onShifts(
          [...items].sort((a, b) => b.openedAt.localeCompare(a.openedAt)),
          truncated
        );
      },
      callbacks.onError,
      APP_CONFIG.collectionLimits.shifts,
      { field: 'openedAt', direction: 'desc' }
    )
  );
  unsubscribers.push(
    saleRepository.subscribe(
      storeId,
      (items, truncated) => {
        callbacks.onSales(
          [...items].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
          truncated
        );
      },
      callbacks.onError,
      APP_CONFIG.collectionLimits.sales,
      { field: 'recordedAt', direction: 'desc' }
    )
  );
  unsubscribers.push(
    quotationRepository.subscribe(
      storeId,
      (items, truncated) => {
        callbacks.onQuotations(
          items
            .filter((q) => !q.archived)
            .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso)),
          truncated
        );
      },
      callbacks.onError,
      APP_CONFIG.collectionLimits.quotations,
      { field: 'createdAtIso', direction: 'desc' }
    )
  );
  unsubscribers.push(
    expenseRepository.subscribe(
      storeId,
      (items, truncated) => {
        callbacks.onExpenses(
          items
            .filter((e) => !e.archived)
            .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
          truncated
        );
      },
      callbacks.onError,
      APP_CONFIG.collectionLimits.expenses,
      { field: 'recordedAt', direction: 'desc' }
    )
  );
  unsubscribers.push(
    serviceRepository.subscribe(storeId, callbacks.onServices, callbacks.onError)
  );
  unsubscribers.push(
    staffRepository.subscribe(
      storeId,
      (items, truncated) => {
        callbacks.onStaff(
          items.filter((m) => !m.archived),
          truncated
        );
      },
      callbacks.onError
    )
  );
  unsubscribers.push(
    auditRepository.subscribe(
      storeId,
      (items, truncated) => {
        callbacks.onAuditLogs(
          [...items].sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
          truncated
        );
      },
      callbacks.onError,
      APP_CONFIG.collectionLimits.auditLogs,
      { field: 'timestamp', direction: 'desc' }
    )
  );
  unsubscribers.push(
    customerTransactionRepository.subscribe(
      storeId,
      (items, truncated) => {
        callbacks.onCustomerTransactions(
          [...items].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
          truncated
        );
      },
      callbacks.onError,
      APP_CONFIG.collectionLimits.customerTransactions,
      { field: 'recordedAt', direction: 'desc' }
    )
  );

  return () => {
    for (const unsub of unsubscribers) {
      unsub();
    }
  };
}

export async function loadStoreSnapshot(storeId: string): Promise<StoreSnapshotData | null> {
  const settings = await storeSettingsRepository.get(storeId);
  if (!settings) return null;

  const [
    productsRes,
    customersRes,
    heldRes,
    shiftsRes,
    salesRes,
    quotesRes,
    expensesRes,
    servicesRes,
    staffRes,
    auditRes,
    customerTxRes,
  ] = await Promise.all([
    productRepository.list(storeId),
    customerRepository.list(storeId),
    heldCartRepository.list(storeId),
    shiftRepository.list(storeId),
    saleRepository.list(storeId),
    quotationRepository.list(storeId),
    expenseRepository.list(storeId),
    serviceRepository.list(storeId),
    staffRepository.list(storeId),
    auditRepository.list(storeId),
    customerTransactionRepository.list(storeId),
  ]);

  const truncatedCollections: string[] = [];
  if (productsRes.truncated) truncatedCollections.push('products');
  if (customersRes.truncated) truncatedCollections.push('customers');
  if (shiftsRes.truncated) truncatedCollections.push('shifts');
  if (salesRes.truncated) truncatedCollections.push('sales');
  if (quotesRes.truncated) truncatedCollections.push('quotations');
  if (expensesRes.truncated) truncatedCollections.push('expenses');
  if (auditRes.truncated) truncatedCollections.push('auditLogs');
  if (customerTxRes.truncated) truncatedCollections.push('customerTransactions');

  return {
    settings,
    products: productsRes.items,
    customers: customersRes.items,
    heldCarts: heldRes.items,
    shifts: shiftsRes.items.sort((a, b) => b.openedAt.localeCompare(a.openedAt)),
    sales: salesRes.items.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    quotations: quotesRes.items
      .filter((q) => !q.archived)
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso)),
    expenses: expensesRes.items
      .filter((e) => !e.archived)
      .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    services: servicesRes.items,
    staff: staffRes.items.filter((m) => !m.archived),
    auditLogs: auditRes.items.sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
    customerTransactions: customerTxRes.items.sort((a, b) =>
      b.recordedAt.localeCompare(a.recordedAt)
    ),
    isSeeded: Boolean(settings.seeded),
    truncatedCollections,
  };
}

export async function exportCompleteStoreSnapshot(
  storeId: string
): Promise<StoreSnapshotData | null> {
  const settings = await storeSettingsRepository.get(storeId);
  if (!settings) return null;

  const [
    products,
    customers,
    heldCarts,
    shifts,
    sales,
    quotations,
    expenses,
    services,
    staff,
    auditLogs,
    customerTransactions,
  ] = await Promise.all([
    productRepository.getAllPaginated(storeId),
    customerRepository.getAllPaginated(storeId),
    heldCartRepository.getAllPaginated(storeId),
    shiftRepository.getAllPaginated(storeId),
    saleRepository.getAllPaginated(storeId),
    quotationRepository.getAllPaginated(storeId),
    expenseRepository.getAllPaginated(storeId),
    serviceRepository.getAllPaginated(storeId),
    staffRepository.getAllPaginated(storeId),
    auditRepository.getAllPaginated(storeId),
    customerTransactionRepository.getAllPaginated(storeId),
  ]);

  return {
    settings,
    products,
    customers,
    heldCarts,
    shifts: shifts.sort((a, b) => b.openedAt.localeCompare(a.openedAt)),
    sales: sales.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    quotations: quotations.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso)),
    expenses: expenses.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)),
    services,
    staff,
    auditLogs: auditLogs.sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
    customerTransactions: customerTransactions.sort((a, b) =>
      b.recordedAt.localeCompare(a.recordedAt)
    ),
    isSeeded: Boolean(settings.seeded),
    truncatedCollections: [],
  };
}

/**
 * Create-only initializer: NEVER overwrites or resets existing Firestore records.
 */
export async function initializeMissingSeedRecords(
  storeId: string,
  cashierName: string
): Promise<SeedResult> {
  const path = `stores/${storeId}`;
  let createdCount = 0;
  let skippedCount = 0;

  try {
    const batch = writeBatch(db);
    const now = serverTimestamp();

    const maybeCreate = async (
      ref: ReturnType<typeof doc>,
      data: Record<string, unknown>
    ) => {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        skippedCount += 1;
        return;
      }
      batch.set(ref, data);
      createdCount += 1;
    };

    await maybeCreate(doc(db, 'stores', storeId), {
      ...DEFAULT_STORE_SETTINGS,
      seeded: true,
      ownerId: storeId,
      createdAt: now,
      updatedAt: now,
    });

    for (const part of INITIAL_PRODUCTS) {
      await maybeCreate(doc(db, 'stores', storeId, 'products', part.id), {
        ...part,
        ownerId: storeId,
        createdAt: now,
        updatedAt: now,
      });
    }

    for (const customer of INITIAL_CUSTOMERS) {
      await maybeCreate(doc(db, 'stores', storeId, 'customers', customer.id), {
        ...customer,
        ownerId: storeId,
        createdAt: now,
        updatedAt: now,
      });
    }

    for (const held of INITIAL_HELD_CARTS) {
      await maybeCreate(doc(db, 'stores', storeId, 'heldCarts', held.id), {
        ...held,
        cashierName: cashierName || held.cashierName,
        ownerId: storeId,
        createdAt: now,
        updatedAt: now,
      });
    }

    await maybeCreate(doc(db, 'stores', storeId, 'shifts', INITIAL_SHIFT.id), {
      ...INITIAL_SHIFT,
      cashierName: cashierName || INITIAL_SHIFT.cashierName,
      ownerId: storeId,
      createdAt: now,
      updatedAt: now,
    });

    for (const sale of INITIAL_SALES) {
      await maybeCreate(doc(db, 'stores', storeId, 'sales', sale.id), {
        ...sale,
        cashierName: cashierName || sale.cashierName,
        ownerId: storeId,
        createdAt: now,
        updatedAt: now,
      });
    }

    for (const quote of INITIAL_QUOTATIONS) {
      await maybeCreate(doc(db, 'stores', storeId, 'quotations', quote.id), {
        ...quote,
        ownerId: storeId,
        createdAt: now,
        updatedAt: now,
      });
    }

    for (const exp of INITIAL_EXPENSES) {
      await maybeCreate(doc(db, 'stores', storeId, 'expenses', exp.id), {
        ...exp,
        ownerId: storeId,
        createdAt: now,
        updatedAt: now,
      });
    }

    for (const svc of INITIAL_SERVICES) {
      await maybeCreate(doc(db, 'stores', storeId, 'services', svc.id), {
        ...svc,
        ownerId: storeId,
        createdAt: now,
        updatedAt: now,
      });
    }

    for (const member of INITIAL_STAFF) {
      const ref = doc(db, 'stores', storeId, 'staff', member.id);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        skippedCount += 1;
        continue;
      }
      const hashed = member.pinCode ? await createPinCredential(member.pinCode) : {};
      const safeMember = { ...member };
      delete safeMember.pinCode;
      batch.set(ref, {
        ...safeMember,
        ...hashed,
        ownerId: storeId,
        createdAt: now,
        updatedAt: now,
      });
      createdCount += 1;
    }

    for (const entry of INITIAL_AUDIT_LOGS) {
      await maybeCreate(doc(db, 'stores', storeId, 'auditLogs', entry.id), {
        ...entry,
        ownerId: storeId,
        createdAt: now,
      });
    }

    if (createdCount > 0) {
      await batch.commit();
    }

    return { createdCount, skippedCount };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Atomic read-modify-write Firestore transaction for POS checkout.
 * Reads live stock and shift totals inside the transaction to prevent race conditions.
 */
export async function completeSaleTransaction(
  storeId: string,
  sale: Sale,
  updatedShift: Shift,
  updatedProductStocks: Array<{ productId: string; newStockPieces: number }>
): Promise<void> {
  const path = `stores/${storeId}/sales/${sale.id}`;
  try {
    const deductions = new Map<string, number>();
    for (const item of sale.items) {
      deductions.set(
        item.productId,
        (deductions.get(item.productId) ?? 0) + Math.max(0, Math.round(item.piecesDeducted))
      );
    }

    await runTransaction(db, async (tx) => {
      const shiftRef = doc(db, 'stores', storeId, 'shifts', updatedShift.id);
      const shiftSnap = await tx.get(shiftRef);

      const productUpdates: Array<{
        ref: ReturnType<typeof doc>;
        nextStock: number;
      }> = [];

      for (const stockItem of updatedProductStocks) {
        const prodRef = doc(db, 'stores', storeId, 'products', stockItem.productId);
        const prodSnap = await tx.get(prodRef);
        if (prodSnap.exists()) {
          const liveStock = Number(prodSnap.data().stockPieces ?? 0);
          const deducted = deductions.get(stockItem.productId);
          const nextStock =
            typeof deducted === 'number'
              ? Math.max(0, Math.round(liveStock - deducted))
              : Math.max(0, Math.round(stockItem.newStockPieces));
          productUpdates.push({ ref: prodRef, nextStock });
        }
      }

      const now = serverTimestamp();

      tx.set(doc(db, 'stores', storeId, 'sales', sale.id), {
        ...stripUndefinedFields(sale as unknown as Record<string, unknown>),
        ownerId: storeId,
        createdAt: now,
        updatedAt: now,
      });

      if (shiftSnap.exists() && shiftSnap.data().status === 'open') {
        const live = shiftSnap.data();
        const isTelecel = sale.momoProvider === 'Telecel Cash';
        const isAirtelTigo = sale.momoProvider === 'AirtelTigo Money';
        const isMtn = sale.momoPaid > 0 && !isTelecel && !isAirtelTigo;
        const netCash = Math.round(Math.max(0, sale.cashPaid - sale.changeDue) * 100) / 100;
        const nextCashSales = Math.round((Number(live.cashSales ?? 0) + netCash) * 100) / 100;

        tx.update(shiftRef, {
          cashSales: nextCashSales,
          momoSales: Number(live.momoSales ?? 0) + (isMtn ? sale.momoPaid : 0),
          telecelSales: Number(live.telecelSales ?? 0) + (isTelecel ? sale.momoPaid : 0),
          airtelTigoSales: Number(live.airtelTigoSales ?? 0) + (isAirtelTigo ? sale.momoPaid : 0),
          bankSales: Number(live.bankSales ?? 0) + sale.bankPaid,
          totalSales: Number(live.totalSales ?? 0) + sale.total,
          totalTax: Number(live.totalTax ?? 0) + sale.totalTax,
          totalDiscount: Number(live.totalDiscount ?? 0) + sale.discountAmount,
          transactionCount: Math.round(Number(live.transactionCount ?? 0) + 1),
          expectedCash: Number(live.openingFloat ?? 0) + nextCashSales,
          updatedAt: now,
        });
      } else if (!shiftSnap.exists() && updatedShift.status === 'open') {
        tx.set(shiftRef, {
          ...stripUndefinedFields(updatedShift as unknown as Record<string, unknown>),
          ownerId: storeId,
          createdAt: now,
          updatedAt: now,
        });
      }

      for (const entry of productUpdates) {
        tx.update(entry.ref, {
          stockPieces: entry.nextStock,
          updatedAt: now,
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface SyncWorkspaceResult {
  uploadedCount: number;
  skippedCount: number;
  profileSynced: boolean;
}

const VALID_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Non-destructively pushes any local or backup records that do not already exist in Firestore.
 * Uses full cursor pagination (`getAllPaginated`) on each subcollection that has incoming candidates
 * so existing records beyond the live subscription cap are NEVER overwritten.
 */
export async function syncWorkspaceRecordsToFirestore(
  storeId: string,
  workspace: Partial<StoreBackupData>,
  companyProfile?: ExtendedCompanyProfile
): Promise<SyncWorkspaceResult> {
  const path = `stores/${storeId}`;
  try {
    await ensureStoreRootExists(storeId);

    const has = <T>(arr?: T[]) => Array.isArray(arr) && arr.length > 0;

    const [
      existingProducts,
      existingCustomers,
      existingHeldCarts,
      existingShifts,
      existingSales,
      existingQuotations,
      existingExpenses,
      existingServices,
      existingStaff,
      existingAuditLogs,
      existingCustomerTransactions,
      existingProfile,
    ] = await Promise.all([
      has(workspace.products) ? productRepository.getAllPaginated(storeId) : Promise.resolve([]),
      has(workspace.customers) ? customerRepository.getAllPaginated(storeId) : Promise.resolve([]),
      has(workspace.heldCarts) ? heldCartRepository.getAllPaginated(storeId) : Promise.resolve([]),
      has(workspace.shifts) ? shiftRepository.getAllPaginated(storeId) : Promise.resolve([]),
      has(workspace.sales) ? saleRepository.getAllPaginated(storeId) : Promise.resolve([]),
      has(workspace.quotations) ? quotationRepository.getAllPaginated(storeId) : Promise.resolve([]),
      has(workspace.expenses) ? expenseRepository.getAllPaginated(storeId) : Promise.resolve([]),
      has(workspace.services) ? serviceRepository.getAllPaginated(storeId) : Promise.resolve([]),
      has(workspace.staff) ? staffRepository.getAllPaginated(storeId) : Promise.resolve([]),
      has(workspace.auditLogs) ? auditRepository.getAllPaginated(storeId) : Promise.resolve([]),
      has(workspace.customerTransactions)
        ? customerTransactionRepository.getAllPaginated(storeId)
        : Promise.resolve([]),
      companyProfile ? companyProfileRepository.get(storeId).catch(() => null) : Promise.resolve(null),
    ]);

    const existingIds = {
      products: new Set(existingProducts.map((r) => r.id)),
      customers: new Set(existingCustomers.map((r) => r.id)),
      heldCarts: new Set(existingHeldCarts.map((r) => r.id)),
      shifts: new Set(existingShifts.map((r) => r.id)),
      sales: new Set(existingSales.map((r) => r.id)),
      quotations: new Set(existingQuotations.map((r) => r.id)),
      expenses: new Set(existingExpenses.map((r) => r.id)),
      services: new Set(existingServices.map((r) => r.id)),
      staff: new Set(existingStaff.map((r) => r.id)),
      auditLogs: new Set(existingAuditLogs.map((r) => r.id)),
      customerTransactions: new Set(existingCustomerTransactions.map((r) => r.id)),
    };

    const pendingWrites: Array<{
      ref: ReturnType<typeof doc>;
      data: Record<string, unknown>;
    }> = [];
    let skippedCount = 0;

    const queueIfMissing = (
      subcollection: keyof typeof existingIds,
      id: string,
      data: Record<string, unknown>,
      includeUpdatedAt = true
    ) => {
      if (!VALID_DOC_ID_RE.test(id)) {
        skippedCount += 1;
        return;
      }
      if (existingIds[subcollection].has(id)) {
        skippedCount += 1;
        return;
      }
      existingIds[subcollection].add(id);
      const now = serverTimestamp();
      pendingWrites.push({
        ref: doc(db, 'stores', storeId, subcollection, id),
        data: {
          ...stripUndefinedFields(data),
          ownerId: storeId,
          createdAt: now,
          ...(includeUpdatedAt ? { updatedAt: now } : {}),
        },
      });
    };

    for (const part of workspace.products ?? []) {
      if (!part.sku?.trim() || !part.name?.trim()) {
        skippedCount += 1;
        continue;
      }
      queueIfMissing('products', part.id, {
        id: part.id,
        sku: part.sku.trim().slice(0, 40),
        name: part.name.trim().slice(0, 140),
        category: (part.category || 'General').trim().slice(0, 60),
        brand: (part.brand || 'OEM').trim().slice(0, 60),
        fitment: (part.fitment || '').trim().slice(0, 120),
        unitLabel: (part.unitLabel || 'Pc').trim().slice(0, 24),
        packUnitLabel: (part.packUnitLabel || 'Box').trim().slice(0, 24),
        packSize: Math.max(1, Math.min(1000, Math.round(Number(part.packSize) || 1))),
        retailPrice: Math.max(0, Number(part.retailPrice) || 0),
        wholesalePrice: Math.max(0, Number(part.wholesalePrice) || 0),
        fleetPrice: Math.max(0, Number(part.fleetPrice) || 0),
        distributorPrice: Math.max(0, Number(part.distributorPrice) || 0),
        costPrice: Math.max(0, Number(part.costPrice) || 0),
        batchNumber: (part.batchNumber || 'STD-001').trim().slice(0, 40),
        binLocation: (part.binLocation || '').trim().slice(0, 30),
        stockPieces: Math.max(0, Math.round(Number(part.stockPieces) || 0)),
        lowStockThreshold: Math.max(0, Math.round(Number(part.lowStockThreshold) || 0)),
        expiryDate: (part.expiryDate || '').trim().slice(0, 20),
        isQuickPick: Boolean(part.isQuickPick),
      });
    }

    for (const customer of workspace.customers ?? []) {
      if (!customer.name || customer.name.trim().length < 2) {
        skippedCount += 1;
        continue;
      }
      queueIfMissing('customers', customer.id, {
        id: customer.id,
        name: customer.name.trim().slice(0, 120),
        company: (customer.company || '').trim().slice(0, 120),
        phone: (customer.phone || '').trim().slice(0, 40),
        location: (customer.location || '').trim().slice(0, 120),
        tin: (customer.tin || '').trim().slice(0, 40),
        tier: customer.tier,
        discountPercent: Math.max(0, Math.min(50, Number(customer.discountPercent) || 0)),
        creditLimit: Math.max(0, Number(customer.creditLimit) || 0),
      });
    }

    for (const held of workspace.heldCarts ?? []) {
      queueIfMissing('heldCarts', held.id, {
        id: held.id,
        label: (held.label || 'Held Cart').trim().slice(0, 80),
        customerId: (held.customerId || 'cust-walkin').trim().slice(0, 128),
        customerName: (held.customerName || 'Walk-in Customer').trim().slice(0, 120),
        items: (held.items || []).slice(0, 50),
        discountMode: held.discountMode === 'percent' ? 'percent' : 'amount',
        discountValue: Math.max(0, Number(held.discountValue) || 0),
        taxMode:
          held.taxMode === 'inclusive' || held.taxMode === 'exempt'
            ? held.taxMode
            : 'exclusive',
        subtotal: Math.max(0, Number(held.subtotal) || 0),
        total: Math.max(0, Number(held.total) || 0),
        cashierName: (held.cashierName || 'Cashier').trim().slice(0, 80),
        note: (held.note || '').trim().slice(0, 200),
        heldAt: (held.heldAt || new Date().toISOString()).slice(0, 40),
      });
    }

    for (const shift of workspace.shifts ?? []) {
      if (shift.status !== 'open') {
        skippedCount += 1;
        continue;
      }
      queueIfMissing('shifts', shift.id, {
        id: shift.id,
        shiftCode: (shift.shiftCode || shift.id).trim().slice(0, 40),
        cashierName: (shift.cashierName || 'Cashier').trim().slice(0, 80),
        status: 'open',
        openingFloat: Math.max(0, Number(shift.openingFloat) || 0),
        cashSales: Math.max(0, Number(shift.cashSales) || 0),
        momoSales: Math.max(0, Number(shift.momoSales) || 0),
        telecelSales: Math.max(0, Number(shift.telecelSales) || 0),
        airtelTigoSales: Math.max(0, Number(shift.airtelTigoSales) || 0),
        bankSales: Math.max(0, Number(shift.bankSales) || 0),
        totalSales: Math.max(0, Number(shift.totalSales) || 0),
        totalTax: Math.max(0, Number(shift.totalTax) || 0),
        totalDiscount: Math.max(0, Number(shift.totalDiscount) || 0),
        transactionCount: Math.max(0, Math.round(Number(shift.transactionCount) || 0)),
        countedCash: Math.max(0, Number(shift.countedCash) || 0),
        expectedCash: Math.max(0, Number(shift.expectedCash) || 0),
        variance: Number(shift.variance) || 0,
        openedAt: (shift.openedAt || new Date().toISOString()).slice(0, 40),
        closedAt: (shift.closedAt || '').slice(0, 40),
      });
    }

    for (const sale of workspace.sales ?? []) {
      if (sale.status !== 'completed' || !Array.isArray(sale.items) || sale.items.length === 0) {
        skippedCount += 1;
        continue;
      }
      queueIfMissing('sales', sale.id, {
        id: sale.id,
        invoiceNumber: (sale.invoiceNumber || sale.id).trim().slice(0, 40),
        shiftId: (sale.shiftId || 'shift-unknown').trim().slice(0, 128),
        customerId: (sale.customerId || 'cust-walkin').trim().slice(0, 128),
        customerName: (sale.customerName || 'Walk-in Customer').trim().slice(0, 120),
        customerTier: sale.customerTier || 'retail',
        cashierName: (sale.cashierName || 'Cashier').trim().slice(0, 80),
        items: sale.items.slice(0, 50),
        subtotal: Math.max(0, Number(sale.subtotal) || 0),
        discountAmount: Math.max(0, Number(sale.discountAmount) || 0),
        taxMode:
          sale.taxMode === 'inclusive' || sale.taxMode === 'exempt'
            ? sale.taxMode
            : 'exclusive',
        nhilAmount: Math.max(0, Number(sale.nhilAmount) || 0),
        getfundAmount: Math.max(0, Number(sale.getfundAmount) || 0),
        covidAmount: Math.max(0, Number(sale.covidAmount) || 0),
        vatAmount: Math.max(0, Number(sale.vatAmount) || 0),
        totalTax: Math.max(0, Number(sale.totalTax) || 0),
        total: Math.max(0, Number(sale.total) || 0),
        paymentMethod: sale.paymentMethod || 'cash',
        cashPaid: Math.max(0, Number(sale.cashPaid) || 0),
        momoPaid: Math.max(0, Number(sale.momoPaid) || 0),
        momoProvider: sale.momoProvider ?? '',
        momoRef: (sale.momoRef || '').trim().slice(0, 60),
        bankPaid: Math.max(0, Number(sale.bankPaid) || 0),
        changeDue: Math.max(0, Number(sale.changeDue) || 0),
        ...(sale.amountPaid !== undefined
          ? { amountPaid: Math.max(0, Number(sale.amountPaid) || 0) }
          : {}),
        ...(sale.balanceDue !== undefined
          ? { balanceDue: Math.max(0, Number(sale.balanceDue) || 0) }
          : {}),
        status: 'completed',
        recordedAt: (sale.recordedAt || new Date().toISOString()).slice(0, 40),
      });
    }

    for (const quote of workspace.quotations ?? []) {
      if (!Array.isArray(quote.items) || quote.items.length === 0) {
        skippedCount += 1;
        continue;
      }
      queueIfMissing('quotations', quote.id, {
        id: quote.id,
        quoteNumber: (quote.quoteNumber || quote.id).trim().slice(0, 40),
        customerId: (quote.customerId || 'cust-walkin').trim().slice(0, 128),
        customerName: (quote.customerName || 'Customer').trim().slice(0, 120),
        customerTier: quote.customerTier || 'retail',
        items: quote.items.slice(0, 50),
        taxMode:
          quote.taxMode === 'inclusive' || quote.taxMode === 'exempt'
            ? quote.taxMode
            : 'exclusive',
        subtotal: Math.max(0, Number(quote.subtotal) || 0),
        totalTax: Math.max(0, Number(quote.totalTax) || 0),
        total: Math.max(0, Number(quote.total) || 0),
        validUntil: (quote.validUntil || '').trim().slice(0, 20),
        status: quote.status || 'draft',
        notes: (quote.notes || '').trim().slice(0, 300),
        createdBy: (quote.createdBy || 'Cashier').trim().slice(0, 80),
        createdAtIso: (quote.createdAtIso || new Date().toISOString()).slice(0, 40),
      });
    }

    for (const exp of workspace.expenses ?? []) {
      if (!exp.description?.trim() || !(Number(exp.amount) > 0)) {
        skippedCount += 1;
        continue;
      }
      queueIfMissing('expenses', exp.id, {
        id: exp.id,
        refNumber: (exp.refNumber || exp.id).trim().slice(0, 40),
        type: exp.type || 'expense',
        category: (exp.category || 'Other').trim().slice(0, 60),
        description: exp.description.trim().slice(0, 240),
        amount: Number(exp.amount),
        paymentSource: exp.paymentSource || 'Cash Drawer',
        status: exp.status === 'pending' ? 'pending' : 'approved',
        recordedBy: (exp.recordedBy || 'Cashier').trim().slice(0, 80),
        recordedAt: (exp.recordedAt || new Date().toISOString()).slice(0, 40),
      });
    }

    for (const svc of workspace.services ?? []) {
      if (!svc.code?.trim() || !svc.name?.trim()) {
        skippedCount += 1;
        continue;
      }
      queueIfMissing('services', svc.id, {
        id: svc.id,
        code: svc.code.trim().slice(0, 40),
        name: svc.name.trim().slice(0, 120),
        category: (svc.category || 'General').trim().slice(0, 60),
        durationLabel: (svc.durationLabel || '60 mins').trim().slice(0, 40),
        retailRate: Math.max(0, Number(svc.retailRate) || 0),
        wholesaleRate: Math.max(0, Number(svc.wholesaleRate) || 0),
        fleetRate: Math.max(0, Number(svc.fleetRate) || 0),
        distributorRate: Math.max(0, Number(svc.distributorRate) || 0),
        active: Boolean(svc.active),
        description: (svc.description || '').trim().slice(0, 240),
      });
    }

    for (const member of workspace.staff ?? []) {
      if (!member.fullName?.trim() || !member.email?.trim()) {
        skippedCount += 1;
        continue;
      }
      if (existingIds.staff.has(member.id) || !VALID_DOC_ID_RE.test(member.id)) {
        skippedCount += 1;
        continue;
      }
      let pinHash = member.pinHash;
      let pinSalt = member.pinSalt;
      if ((!pinHash || !pinSalt) && member.pinCode) {
        const cred = await createPinCredential(member.pinCode);
        pinHash = cred.pinHash;
        pinSalt = cred.pinSalt;
      }
      if (!pinHash || !pinSalt) {
        skippedCount += 1;
        continue;
      }
      queueIfMissing('staff', member.id, {
        id: member.id,
        fullName: member.fullName.trim().slice(0, 120),
        email: member.email.trim().slice(0, 160),
        phone: (member.phone || '').trim().slice(0, 40),
        role: member.role,
        status: member.status === 'inactive' ? 'inactive' : 'active',
        branch: (member.branch || 'Main Branch - Accra').trim().slice(0, 100),
        pinHash,
        pinSalt,
        lastActive: (member.lastActive || new Date().toISOString()).slice(0, 40),
        ...(member.department !== undefined
          ? { department: member.department.trim().slice(0, 80) }
          : {}),
        ...(member.qualityAssigned !== undefined
          ? { qualityAssigned: Boolean(member.qualityAssigned) }
          : {}),
        ...(Array.isArray(member.accessibleTabs)
          ? { accessibleTabs: member.accessibleTabs.slice(0, 20) }
          : {}),
        permissions: member.permissions,
      });
    }

    for (const entry of workspace.auditLogs ?? []) {
      queueIfMissing(
        'auditLogs',
        entry.id,
        {
          id: entry.id,
          timestamp: (entry.timestamp || new Date().toISOString()).slice(0, 40),
          actor: (entry.actor || 'System').trim().slice(0, 80),
          role: entry.role,
          module: entry.module,
          action: (entry.action || 'Event').trim().slice(0, 80),
          details: (entry.details || '-').trim().slice(0, 300),
          severity: entry.severity,
        },
        false
      );
    }

    for (const tx of workspace.customerTransactions ?? []) {
      if (!(Number(tx.amount) > 0)) {
        skippedCount += 1;
        continue;
      }
      queueIfMissing('customerTransactions', tx.id, {
        id: tx.id,
        refNumber: (tx.refNumber || tx.id).trim().slice(0, 40),
        customerId: (tx.customerId || 'cust-walkin').trim().slice(0, 128),
        customerName: (tx.customerName || 'Customer').trim().slice(0, 120),
        type: tx.type,
        amount: Number(tx.amount),
        paymentMethod: tx.paymentMethod || 'cash',
        ...(tx.momoProvider !== undefined ? { momoProvider: tx.momoProvider } : {}),
        ...(tx.reference !== undefined
          ? { reference: tx.reference.trim().slice(0, 80) }
          : {}),
        ...(tx.invoiceNumber !== undefined
          ? { invoiceNumber: tx.invoiceNumber.trim().slice(0, 40) }
          : {}),
        note: (tx.note || '').trim().slice(0, 240),
        recordedBy: (tx.recordedBy || 'Cashier').trim().slice(0, 80),
        recordedAt: (tx.recordedAt || new Date().toISOString()).slice(0, 40),
      });
    }

    // Commit in safe chunks below Firestore's 500-op writeBatch limit
    const CHUNK_SIZE = 400;
    for (let i = 0; i < pendingWrites.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const write of pendingWrites.slice(i, i + CHUNK_SIZE)) {
        batch.set(write.ref, write.data);
      }
      await batch.commit();
    }

    let profileSynced = false;
    if (companyProfile && !existingProfile) {
      await companyProfileRepository.save(storeId, companyProfile);
      profileSynced = true;
    }

    return {
      uploadedCount: pendingWrites.length,
      skippedCount,
      profileSynced,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export interface ClearStoreResult {
  deletedCount: number;
  byCollection: Record<StoreCollectionKey, number>;
}

/**
 * Permanently deletes all records across every store subcollection in Firestore
 * (in chunks below Firestore's 500-op writeBatch limit) and resets `seeded: false`
 * on the store root document. Requires Admin privileges in firestore.rules.
 */
export async function clearStoreRecordsInFirestore(
  storeId: string
): Promise<ClearStoreResult> {
  const path = `stores/${storeId}`;
  const keys = Object.keys(COLLECTION_REPOSITORIES) as StoreCollectionKey[];
  const byCollection = {} as Record<StoreCollectionKey, number>;
  let deletedCount = 0;

  try {
    const deleteRefs: Array<ReturnType<typeof doc>> = [];

    for (const key of keys) {
      const records = await COLLECTION_REPOSITORIES[key].getAllPaginated(storeId);
      let countForKey = 0;
      for (const record of records) {
        if (!VALID_DOC_ID_RE.test(record.id)) continue;
        deleteRefs.push(doc(db, 'stores', storeId, key, record.id));
        countForKey += 1;
      }
      byCollection[key] = countForKey;
      deletedCount += countForKey;
    }

    const CHUNK_SIZE = 400;
    for (let i = 0; i < deleteRefs.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const ref of deleteRefs.slice(i, i + CHUNK_SIZE)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    const rootRef = doc(db, 'stores', storeId);
    const rootSnap = await getDoc(rootRef);
    if (rootSnap.exists()) {
      await updateDoc(rootRef, {
        seeded: false,
        updatedAt: serverTimestamp(),
      });
    }

    return { deletedCount, byCollection };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface BulkImportProductsResult {
  createdCount: number;
  updatedCount: number;
}

/**
 * Bulk creates or updates spare parts in Firestore using chunked writeBatches
 * while strictly matching `isValidSparePart` constraints in firestore.rules.
 */
export async function bulkUpsertProductsInFirestore(
  storeId: string,
  items: SparePart[]
): Promise<BulkImportProductsResult> {
  const path = `stores/${storeId}/products`;
  if (items.length === 0) return { createdCount: 0, updatedCount: 0 };

  try {
    const existingList = await productRepository.list(storeId);
    const existingIds = new Set(existingList.items.map((p) => p.id));

    const ops: Array<{
      kind: 'create' | 'update';
      ref: ReturnType<typeof doc>;
      data: Record<string, unknown>;
    }> = [];
    let createdCount = 0;
    let updatedCount = 0;

    for (const raw of items) {
      if (!VALID_DOC_ID_RE.test(raw.id)) continue;

      const patch = {
        sku: raw.sku.trim().toUpperCase().slice(0, 40),
        name: raw.name.trim().slice(0, 140),
        category: (raw.category.trim().length >= 2 ? raw.category.trim() : 'General').slice(0, 60),
        brand: (raw.brand.trim() || 'OEM').slice(0, 60),
        fitment: raw.fitment.trim().slice(0, 120),
        unitLabel: (raw.unitLabel.trim() || 'Pc').slice(0, 24),
        packUnitLabel: (raw.packUnitLabel.trim() || 'Box').slice(0, 24),
        packSize: Math.min(1000, Math.max(1, Math.round(Number(raw.packSize) || 1))),
        retailPrice: Math.min(1000000, Math.max(0, Number(raw.retailPrice) || 0)),
        wholesalePrice: Math.min(1000000, Math.max(0, Number(raw.wholesalePrice) || 0)),
        fleetPrice: Math.min(1000000, Math.max(0, Number(raw.fleetPrice) || 0)),
        distributorPrice: Math.min(1000000, Math.max(0, Number(raw.distributorPrice) || 0)),
        costPrice: Math.min(1000000, Math.max(0, Number(raw.costPrice) || 0)),
        batchNumber: (raw.batchNumber.trim() || 'STD-001').toUpperCase().slice(0, 40),
        binLocation: raw.binLocation.trim().slice(0, 30),
        stockPieces: Math.min(1000000, Math.max(0, Math.round(Number(raw.stockPieces) || 0))),
        lowStockThreshold: Math.min(100000, Math.max(0, Math.round(Number(raw.lowStockThreshold) || 0))),
        expiryDate: raw.expiryDate.trim().slice(0, 20),
        isQuickPick: Boolean(raw.isQuickPick),
      };

      const ref = doc(db, 'stores', storeId, 'products', raw.id);
      if (existingIds.has(raw.id)) {
        ops.push({
          kind: 'update',
          ref,
          data: {
            ...patch,
            updatedAt: serverTimestamp(),
          },
        });
        updatedCount += 1;
      } else {
        ops.push({
          kind: 'create',
          ref,
          data: {
            id: raw.id,
            ...patch,
            ownerId: storeId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        createdCount += 1;
      }
    }

    const CHUNK_SIZE = 400;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + CHUNK_SIZE)) {
        if (op.kind === 'update') {
          batch.update(op.ref, op.data);
        } else {
          batch.set(op.ref, op.data);
        }
      }
      await batch.commit();
    }

    return { createdCount, updatedCount };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
