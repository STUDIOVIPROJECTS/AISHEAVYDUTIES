import { APP_CONFIG } from '../config/app.config';
import {
  previewPendingMigrations,
  runPendingMigrations,
  type MigrationDefinition,
  type MigrationRunSummary,
} from '../migrations/registry';
import {
  auditRepository,
  bulkUpsertProductsInFirestore,
  clearStoreRecordsInFirestore,
  companyProfileRepository,
  completeSaleTransaction,
  customerRepository,
  customerTransactionRepository,
  ensureStoreRootExists,
  expenseRepository,
  exportCompleteStoreSnapshot,
  findStaffByEmail,
  getStoreCollectionCounts,
  getStoreCollectionPage,
  getStoreRecordById,
  heldCartRepository,
  initializeMissingSeedRecords,
  loadStoreSnapshot,
  migrationLedgerRepository,
  productRepository,
  quotationRepository,
  saleRepository,
  serviceRepository,
  shiftRepository,
  staffRepository,
  storeSettingsRepository,
  subscribeToStore,
  syncWorkspaceRecordsToFirestore,
  type BulkImportProductsResult,
  type ClearStoreResult,
  type MigrationLedgerRecord,
  type PaginatedPage,
  type SeedResult,
  type StoreCollectionKey,
  type StoreSnapshotData,
  type StoreSubscriptionCallbacks,
  type SyncWorkspaceResult,
} from '../repositories';
import {
  testConnection,
  type DatabaseErrorCategory,
} from '../services/firebase/firestore';
import {
  CustomerService,
  ExpenseService,
  ProductService,
  QuotationService,
  ServiceCatalogService,
  StaffSecurityService,
} from '../services/business';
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
} from '../types/pos';

export const COLLECTION_LIMITS = APP_CONFIG.collectionLimits;
export type {
  BulkImportProductsResult,
  ClearStoreResult,
  DatabaseErrorCategory,
  MigrationDefinition,
  MigrationLedgerRecord,
  MigrationRunSummary,
  PaginatedPage,
  SeedResult,
  StoreCollectionKey,
  StoreSnapshotData,
  StoreSubscriptionCallbacks,
  SyncWorkspaceResult,
};
export { ensureStoreRootExists, migrationLedgerRepository, subscribeToStore };

const customerService = new CustomerService(
  customerRepository,
  customerTransactionRepository
);
const productService = new ProductService(productRepository);
const quotationService = new QuotationService(quotationRepository);
const expenseService = new ExpenseService(expenseRepository);
const serviceCatalogService = new ServiceCatalogService(serviceRepository);
const staffSecurityService = new StaffSecurityService(staffRepository);

export async function syncWorkspaceToFirestore(
  storeId: string,
  workspace: Partial<StoreBackupData>,
  companyProfile?: ExtendedCompanyProfile
): Promise<SyncWorkspaceResult> {
  return syncWorkspaceRecordsToFirestore(storeId, workspace, companyProfile);
}

export async function exportFullStoreData(storeId: string): Promise<StoreSnapshotData | null> {
  return exportCompleteStoreSnapshot(storeId);
}

export async function loadStoreData(storeId: string): Promise<StoreSnapshotData | null> {
  return loadStoreSnapshot(storeId);
}

export async function seedStoreInFirestore(
  storeId: string,
  cashierName: string
): Promise<SeedResult> {
  return initializeMissingSeedRecords(storeId, cashierName);
}

export async function clearStoreInFirestore(storeId: string): Promise<ClearStoreResult> {
  return clearStoreRecordsInFirestore(storeId);
}

export async function saveStoreSettings(storeId: string, settings: StoreSettings): Promise<void> {
  return storeSettingsRepository.update(storeId, settings);
}

export async function saveCompanyProfileInFirestore(
  storeId: string,
  profile: ExtendedCompanyProfile
): Promise<void> {
  return companyProfileRepository.save(storeId, profile);
}

export async function loadCompanyProfileFromFirestore(
  storeId: string
): Promise<Partial<ExtendedCompanyProfile> | null> {
  return companyProfileRepository.get(storeId);
}

export async function upsertProduct(
  storeId: string,
  product: SparePart,
  isNew: boolean
): Promise<void> {
  await productService.saveProduct(storeId, product, isNew);
}

export async function deleteProductInFirestore(
  storeId: string,
  productId: string
): Promise<void> {
  await productService.deleteProduct(storeId, productId);
}

export async function bulkImportProductsInFirestore(
  storeId: string,
  items: SparePart[]
): Promise<BulkImportProductsResult> {
  return bulkUpsertProductsInFirestore(storeId, items);
}

export async function upsertCustomer(
  storeId: string,
  customer: Customer,
  isNew: boolean
): Promise<void> {
  await customerService.saveCustomer(storeId, customer, isNew);
}

export async function saveCustomerTransactionInFirestore(
  storeId: string,
  tx: CustomerTransaction
): Promise<void> {
  await customerService.recordTransaction(storeId, tx);
}

export async function saveHeldCart(storeId: string, held: HeldCart): Promise<void> {
  return heldCartRepository.create(storeId, held);
}

export async function removeHeldCart(storeId: string, heldId: string): Promise<void> {
  return heldCartRepository.remove(storeId, heldId);
}

export async function completeSaleAtomic(
  storeId: string,
  sale: Sale,
  updatedShift: Shift,
  updatedProductStocks: Array<{ productId: string; newStockPieces: number }>
): Promise<void> {
  return completeSaleTransaction(storeId, sale, updatedShift, updatedProductStocks);
}

export async function voidSaleInFirestore(storeId: string, saleId: string): Promise<void> {
  await saleRepository.updateIfExists(storeId, saleId, { status: 'voided' });
}

export async function createShiftInFirestore(storeId: string, shift: Shift): Promise<void> {
  return shiftRepository.create(storeId, shift);
}

export async function closeShiftInFirestore(storeId: string, shift: Shift): Promise<void> {
  await shiftRepository.updateIfExists(storeId, shift.id, {
    status: 'closed',
    countedCash: shift.countedCash,
    expectedCash: shift.expectedCash,
    variance: shift.variance,
    closedAt: shift.closedAt,
  });
}

export async function saveQuotationInFirestore(
  storeId: string,
  quotation: Quotation,
  isNew: boolean
): Promise<void> {
  await quotationService.saveQuotation(storeId, quotation, isNew);
}

export async function archiveQuotationInFirestore(
  storeId: string,
  quotationId: string
): Promise<void> {
  return quotationService.archiveQuotation(storeId, quotationId);
}

export async function deleteQuotationInFirestore(
  storeId: string,
  quotationId: string
): Promise<void> {
  return archiveQuotationInFirestore(storeId, quotationId);
}

export async function saveExpenseInFirestore(
  storeId: string,
  expense: ExpenseEntry
): Promise<void> {
  await expenseService.recordExpense(storeId, expense);
}

export async function updateExpenseStatusInFirestore(
  storeId: string,
  expenseId: string,
  status: 'approved' | 'pending'
): Promise<void> {
  return expenseService.updateStatus(storeId, expenseId, status);
}

export async function archiveExpenseInFirestore(
  storeId: string,
  expenseId: string
): Promise<void> {
  return expenseService.archiveExpense(storeId, expenseId);
}

export async function deleteExpenseInFirestore(
  storeId: string,
  expenseId: string
): Promise<void> {
  return archiveExpenseInFirestore(storeId, expenseId);
}

export async function upsertServiceInFirestore(
  storeId: string,
  service: ServiceItem,
  isNew: boolean
): Promise<void> {
  await serviceCatalogService.saveService(storeId, service, isNew);
}

export async function upsertStaffInFirestore(
  storeId: string,
  member: StaffMember,
  isNew: boolean
): Promise<void> {
  await staffSecurityService.saveStaff(storeId, member, isNew);
}

export async function archiveStaffInFirestore(
  storeId: string,
  staffId: string
): Promise<void> {
  return staffSecurityService.archiveStaff(storeId, staffId);
}

export async function updateStaffLastActiveInFirestore(
  storeId: string,
  staffId: string,
  lastActiveIso: string
): Promise<void> {
  await staffRepository.updateIfExists(storeId, staffId, {
    lastActive: lastActiveIso.slice(0, 40),
  });
}

export async function findStaffMemberByEmail(
  storeId: string,
  email: string
): Promise<StaffMember | null> {
  return findStaffByEmail(storeId, email);
}

export async function appendAuditLogInFirestore(
  storeId: string,
  entry: AuditEntry
): Promise<void> {
  return auditRepository.create(storeId, {
    ...entry,
    actor: entry.actor.trim().slice(0, 80),
    action: entry.action.trim().slice(0, 80),
    details: entry.details.slice(0, 300),
  });
}

export async function loadStoreSettings(storeId: string): Promise<StoreSettings | null> {
  return storeSettingsRepository.get(storeId);
}

export async function probeFirestoreConnection(): Promise<{
  connected: boolean;
  latencyMs: number;
  category?: DatabaseErrorCategory;
}> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const result = await testConnection();
  const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return {
    ...result,
    latencyMs: Math.max(1, Math.round(endedAt - startedAt)),
  };
}

export async function fetchStoreCollectionCounts(
  storeId: string
): Promise<Record<StoreCollectionKey, number>> {
  return getStoreCollectionCounts(storeId);
}

export async function fetchStoreCollectionPage(
  storeId: string,
  collectionKey: StoreCollectionKey,
  pageSize = 25,
  afterDocId?: string | null
): Promise<PaginatedPage<{ id: string }>> {
  return getStoreCollectionPage(storeId, collectionKey, pageSize, afterDocId);
}

export async function fetchStoreRecordById(
  storeId: string,
  collectionKey: StoreCollectionKey,
  docId: string
): Promise<{ id: string } | null> {
  return getStoreRecordById(storeId, collectionKey, docId);
}

export async function fetchMigrationStatus(storeId: string): Promise<{
  ledger: MigrationLedgerRecord | null;
  pending: MigrationDefinition[];
  alreadyApplied: string[];
}> {
  const ledger = await migrationLedgerRepository.getLedger(storeId);
  const applied = new Set(ledger?.appliedVersions ?? []);
  const preview = previewPendingMigrations(applied);
  return {
    ledger,
    ...preview,
  };
}

export async function executePendingStoreMigrations(
  storeId: string,
  environment: 'development' | 'preview' | 'production'
): Promise<MigrationRunSummary> {
  const appliedVersions = await migrationLedgerRepository.getAppliedVersions(storeId);
  return runPendingMigrations({
    environment,
    appliedVersions,
    recordApplied: (version, description) =>
      migrationLedgerRepository.recordVersion(storeId, version, description),
    execute: async () => undefined,
  });
}

