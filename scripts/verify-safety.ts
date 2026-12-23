import assert from 'node:assert/strict';
import { APP_CONFIG } from '../src/config/app.config';
import {
  BACKUP_SCHEMA_VERSION,
  buildBackupSnapshot,
  mergeByIdNonDestructive,
  parseAndValidateBackup,
} from '../src/lib/backup';
import {
  clearLocalCompanyProfile,
  DEFAULT_COMPANY_PROFILE,
  LOCAL_WORKSPACE_KEY,
  LOCAL_WORKSPACE_SCHEMA_VERSION,
  loadLocalWorkspace,
  saveLocalWorkspace,
} from '../src/lib/localStore';
import { calculateGhanaTaxes } from '../src/lib/pricing';
import {
  checkPinLockout,
  createPinCredential,
  isSafeDocId,
  recordPinFailure,
  sanitizeStaffForExport,
  verifyStaffPin,
} from '../src/lib/security';
import {
  MIGRATION_REGISTRY,
  previewPendingMigrations,
  runPendingMigrations,
} from '../src/migrations/registry';
import {
  CustomerService,
  ExpenseService,
  mergeBackupDataDeterministically,
  ProductService,
  QuotationService,
  validateExpenseInput,
  validateSaleInput,
} from '../src/services/business';
import { resolveFirebaseConfig } from '../src/services/firebase/firebase.config';
import { classifyDatabaseError } from '../src/services/firebase/firestore';
import type {
  IStoreEntityRepository,
  PaginatedPage,
} from '../src/services/repositories/base.repository';
import {
  DEFAULT_STORE_SETTINGS,
  INITIAL_CUSTOMERS,
  INITIAL_PRODUCTS,
  INITIAL_QUOTATIONS,
  INITIAL_SALES,
  INITIAL_STAFF,
} from '../src/data/seedData';
import type { Customer, ExpenseEntry, Quotation } from '../src/types/pos';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    dump: () => map,
  };
}

class InMemoryRepository<T extends { id: string }> implements IStoreEntityRepository<T> {
  private readonly store = new Map<string, Map<string, T>>();

  private bucket(storeId: string): Map<string, T> {
    if (!this.store.has(storeId)) this.store.set(storeId, new Map());
    return this.store.get(storeId)!;
  }

  async getById(storeId: string, id: string): Promise<T | null> {
    return this.bucket(storeId).get(id) ?? null;
  }

  async list(storeId: string, maxItems = 100) {
    const all = Array.from(this.bucket(storeId).values());
    return { items: all.slice(0, maxItems), truncated: all.length > maxItems };
  }

  async listPage(
    storeId: string,
    pageSize = 200,
    afterDocId?: string | null
  ): Promise<PaginatedPage<T>> {
    const sorted = Array.from(this.bucket(storeId).values()).sort((a, b) =>
      a.id.localeCompare(b.id)
    );
    const startIdx = afterDocId
      ? sorted.findIndex((item) => item.id === afterDocId) + 1
      : 0;
    const slice = sorted.slice(startIdx, startIdx + pageSize);
    const hasMore = startIdx + pageSize < sorted.length;
    return {
      items: slice,
      hasMore,
      lastId: slice.length > 0 ? slice[slice.length - 1].id : null,
    };
  }

  async findByField(
    storeId: string,
    field: string,
    value: unknown,
    maxItems = 100
  ): Promise<T[]> {
    return Array.from(this.bucket(storeId).values())
      .filter((item) => (item as Record<string, unknown>)[field] === value)
      .slice(0, maxItems);
  }

  async getAllPaginated(storeId: string): Promise<T[]> {
    return Array.from(this.bucket(storeId).values());
  }

  async exists(storeId: string, id: string): Promise<boolean> {
    return this.bucket(storeId).has(id);
  }

  async count(storeId: string): Promise<number> {
    return this.bucket(storeId).size;
  }

  async create(storeId: string, entity: T): Promise<void> {
    this.bucket(storeId).set(entity.id, { ...entity });
  }

  async update(storeId: string, id: string, patch: Record<string, unknown>): Promise<void> {
    const current = this.bucket(storeId).get(id);
    if (!current) throw new Error('Record not found');
    this.bucket(storeId).set(id, { ...current, ...patch });
  }

  async softArchive(storeId: string, id: string): Promise<void> {
    await this.update(storeId, id, { archived: true, deletedAt: new Date().toISOString() });
  }

  async remove(storeId: string, id: string): Promise<void> {
    await this.softArchive(storeId, id);
  }
}

async function run() {
  // 1. PIN hashing & legacy verification
  const cred = await createPinCredential('4821');
  assert.equal(cred.pinSalt.length, 32);
  assert.equal(cred.pinHash.length, 64);
  assert.equal((await verifyStaffPin('4821', cred)).valid, true);
  assert.equal((await verifyStaffPin('9999', cred)).valid, false);
  const legacyOk = await verifyStaffPin('1234', { pinCode: '1234' });
  assert.equal(legacyOk.valid, true);
  assert.equal(legacyOk.needsUpgrade, true);

  // 2. Lockout after 5 failed attempts
  let attemptState;
  for (let i = 0; i < 5; i += 1) {
    attemptState = recordPinFailure(attemptState, 1000);
  }
  assert.equal(checkPinLockout(attemptState, 2000).locked, true);
  assert.equal(checkPinLockout(attemptState, 40_000).locked, false);

  // 3. Safe doc ID check & export PIN stripping
  assert.equal(isSafeDocId('prod_123-abc'), true);
  assert.equal(isSafeDocId('../evil'), false);
  assert.equal(sanitizeStaffForExport({ ...INITIAL_STAFF[0], ...cred }).pinCode, undefined);

  // 4. Full backup export + validation + corrupt rejection
  const snapshot = buildBackupSnapshot({
    settings: DEFAULT_STORE_SETTINGS,
    companyProfile: DEFAULT_COMPANY_PROFILE,
    products: INITIAL_PRODUCTS.slice(0, 2),
    customers: INITIAL_CUSTOMERS.slice(0, 1),
    heldCarts: [],
    shifts: [],
    sales: [],
    quotations: [],
    expenses: [],
    services: [],
    staff: INITIAL_STAFF.slice(0, 1),
    auditLogs: [],
  });
  assert.equal(snapshot.schemaVersion, BACKUP_SCHEMA_VERSION);
  assert.equal(snapshot.data.staff[0].pinCode, undefined);
  assert.equal(parseAndValidateBackup(JSON.stringify(snapshot)).ok, true);
  assert.equal(parseAndValidateBackup('{not-json').ok, false);
  assert.equal(parseAndValidateBackup('{"foo":"bar"}').ok, false);

  // 5. Non-destructive merge & deterministic merge service preserve existing records
  const merged = mergeByIdNonDestructive(
    [{ id: 'a', name: 'Live Record' }],
    [
      { id: 'a', name: 'Stale Backup Record' },
      { id: 'b', name: 'Missing Record' },
    ]
  );
  assert.equal(merged.addedCount, 1);
  assert.equal(merged.skippedCount, 1);
  assert.equal(merged.merged[0].name, 'Live Record');

  const deterministicMerge = mergeBackupDataDeterministically(
    {
      settings: DEFAULT_STORE_SETTINGS,
      companyProfile: DEFAULT_COMPANY_PROFILE,
      products: [INITIAL_PRODUCTS[0]],
      customers: [INITIAL_CUSTOMERS[0]],
      heldCarts: [],
      shifts: [],
      sales: [],
      quotations: [],
      expenses: [],
      services: [],
      staff: [],
      auditLogs: [],
      customerTransactions: [],
    },
    {
      products: [
        { ...INITIAL_PRODUCTS[0], name: 'Overwritten Name' },
        INITIAL_PRODUCTS[1],
      ],
    }
  );
  assert.equal(deterministicMerge.addedTotal, 1);
  assert.equal(deterministicMerge.skippedTotal, 1);
  assert.equal(deterministicMerge.next.products[0].name, INITIAL_PRODUCTS[0].name);

  // 6. Local workspace persistence & corruption quarantine
  const storage = createMemoryStorage();
  assert.equal(
    saveLocalWorkspace(
      {
        settings: DEFAULT_STORE_SETTINGS,
        products: INITIAL_PRODUCTS.slice(0, 1),
        customers: INITIAL_CUSTOMERS.slice(0, 1),
        heldCarts: [],
        shifts: [],
        sales: [],
        quotations: [],
        expenses: [],
        services: [],
        staff: [],
        auditLogs: [],
      },
      storage
    ),
    true
  );
  assert.equal(loadLocalWorkspace(storage)?.schemaVersion, LOCAL_WORKSPACE_SCHEMA_VERSION);
  storage.setItem(LOCAL_WORKSPACE_KEY, '{corrupt');
  assert.equal(loadLocalWorkspace(storage), null);
  assert.ok(Array.from(storage.dump().keys()).some((k) => k.includes('corrupt')));
  clearLocalCompanyProfile(storage);

  // 7. Ghana tax calculation sanity check
  const tax = calculateGhanaTaxes(1000, 'amount', 0, 'exclusive', {
    nhilRate: 2.5,
    getfundRate: 2.5,
    covidRate: 1,
    vatRate: 15,
  });
  assert.equal(tax.total, Math.round((tax.taxableBase + tax.totalTax) * 100) / 100);

  // 8. Firebase config validation, VITE_FIREBASE_* override, & preview/prod mismatch protection
  assert.throws(
    () =>
      resolveFirebaseConfig(
        { apiKey: 'x', projectId: 'only-two' },
        { expectedProjectId: 'only-two' }
      ),
    /Missing required configuration/
  );
  assert.throws(
    () =>
      resolveFirebaseConfig(undefined, {
        env: { VITE_FIREBASE_API_KEY: 'partial-only' },
      }),
    /VITE_FIREBASE_PROJECT_ID/
  );
  assert.throws(
    () =>
      resolveFirebaseConfig(
        {
          apiKey: 'test-key',
          authDomain: 'test.firebaseapp.com',
          projectId: 'wrong-preview-project',
          storageBucket: 'test.appspot.com',
          messagingSenderId: '123',
          appId: '1:123:web:abc',
          firestoreDatabaseId: 'test-db',
        },
        {
          expectedProjectId: APP_CONFIG.expectedProductionProjectId,
          allowProjectOverride: false,
        }
      ),
    /Project ID mismatch/
  );
  assert.throws(
    () =>
      resolveFirebaseConfig(undefined, {
        environment: 'preview',
        env: {
          VITE_PREVIEW_REQUIRE_ISOLATED_PROJECT: 'true',
          VITE_APP_ENV: 'preview',
        },
      }),
    /Preview environment isolation/
  );
  const envConfigured = resolveFirebaseConfig(undefined, {
    env: {
      VITE_FIREBASE_API_KEY: 'env-key',
      VITE_FIREBASE_AUTH_DOMAIN: 'staging.firebaseapp.com',
      VITE_FIREBASE_PROJECT_ID: 'staging-project-123',
      VITE_FIREBASE_STORAGE_BUCKET: 'staging.appspot.com',
      VITE_FIREBASE_MESSAGING_SENDER_ID: '999',
      VITE_FIREBASE_APP_ID: '1:999:web:xyz',
      VITE_FIREBASE_DATABASE_ID: 'staging-db',
      VITE_ALLOW_PROJECT_OVERRIDE: 'true',
    },
    expectedProjectId: APP_CONFIG.expectedProductionProjectId,
  });
  assert.equal(envConfigured.source, 'env');
  assert.equal(envConfigured.projectId, 'staging-project-123');

  // 9. Error classification differentiates permission, quota, offline, config
  assert.equal(
    classifyDatabaseError({ code: 'permission-denied', message: 'Missing permissions' }),
    'permission-denied'
  );
  assert.equal(
    classifyDatabaseError({ code: 'resource-exhausted', message: 'Quota exceeded.' }),
    'quota-exceeded'
  );
  assert.equal(
    classifyDatabaseError(new Error('Failed to get document because the client is offline.')),
    'offline-or-network'
  );
  assert.equal(
    classifyDatabaseError(new Error('Database (default) does not exist')),
    'config-mismatch'
  );

  // 10. Repository pagination, search/filter, relationship queries, & deployment persistence
  const customerRepo = new InMemoryRepository<Customer>();
  const customerService = new CustomerService(customerRepo);
  const testStore = 'store_test_1';
  const testCustomers: Customer[] = [
    { ...INITIAL_CUSTOMERS[0], id: 'cust_persist_001', name: 'Alpha Transport' },
    { ...INITIAL_CUSTOMERS[0], id: 'cust_persist_002', name: 'Beta Haulage' },
    { ...INITIAL_CUSTOMERS[0], id: 'cust_persist_003', name: 'Gamma Logistics' },
  ];
  for (const c of testCustomers) {
    await customerService.saveCustomer(testStore, c, true);
  }
  const page1 = await customerService.listCustomersPage(testStore, 2, null);
  assert.equal(page1.items.length, 2);
  assert.equal(page1.hasMore, true);
  const page2 = await customerService.listCustomersPage(testStore, 2, page1.lastId);
  assert.equal(page2.items.length, 1);
  assert.equal(page2.hasMore, false);
  assert.equal((await customerService.searchCustomers(testStore, 'haulage')).length, 1);

  // Simulate app restart / redeployment (new service instance over same persistent repo)
  const customerServiceAfterDeploy = new CustomerService(customerRepo);
  await customerServiceAfterDeploy.saveCustomer(
    testStore,
    { ...testCustomers[0], name: 'Alpha Transport Updated' },
    false
  );
  const reloaded = await new CustomerService(customerRepo).getCustomer(
    testStore,
    testCustomers[0].id
  );
  assert.equal(reloaded?.name, 'Alpha Transport Updated');

  // Soft-archive keeps record intact
  await customerRepo.remove(testStore, testCustomers[0].id);
  const stillExists = await customerRepo.getById(testStore, testCustomers[0].id);
  assert.ok(stillExists);
  assert.equal((stillExists as unknown as { archived?: boolean }).archived, true);

  // 11. Business services validation & relationships (Products, Quotations, Expenses, Sales)
  const productService = new ProductService(new InMemoryRepository());
  await assert.rejects(
    () => productService.saveProduct(testStore, { ...INITIAL_PRODUCTS[0], name: 'A' }, true),
    /Product name/
  );
  const quoteRepo = new InMemoryRepository<Quotation>();
  const quoteService = new QuotationService(quoteRepo);
  await quoteService.saveQuotation(testStore, INITIAL_QUOTATIONS[0], true);
  const custQuotes = await quoteService.findByCustomer(
    testStore,
    INITIAL_QUOTATIONS[0].customerId
  );
  assert.equal(custQuotes.length, 1);

  const expenseService = new ExpenseService(new InMemoryRepository<ExpenseEntry>());
  await assert.rejects(
    () =>
      expenseService.recordExpense(testStore, {
        id: 'exp_1',
        refNumber: 'EXP-1',
        type: 'expense',
        category: 'Other',
        description: 'Fuel',
        amount: -50,
        paymentSource: 'Cash Drawer',
        status: 'pending',
        recordedBy: 'Tester',
        recordedAt: new Date().toISOString(),
      }),
    /greater than zero/
  );
  assert.equal(validateSaleInput(INITIAL_SALES[0]).valid, true);
  assert.equal(
    validateExpenseInput({
      id: 'exp_1',
      refNumber: 'EXP-1',
      type: 'expense',
      category: 'Other',
      description: 'Fuel',
      amount: -50,
      paymentSource: 'Cash Drawer',
      status: 'pending',
      recordedBy: 'Tester',
      recordedAt: new Date().toISOString(),
    }).valid,
    false
  );

  // 12. Idempotent non-destructive migration runner & dry-run preview
  const appliedVersions = new Set<string>();
  const previewBefore = previewPendingMigrations(appliedVersions);
  assert.equal(previewBefore.pending.length, MIGRATION_REGISTRY.length);
  const steps: string[] = [];
  const ctx = {
    environment: 'test' as const,
    appliedVersions,
    recordApplied: async (v: string) => {
      appliedVersions.add(v);
    },
    execute: async (name: string) => {
      steps.push(name);
    },
  };
  const firstRun = await runPendingMigrations(ctx, MIGRATION_REGISTRY);
  assert.equal(firstRun.applied.length, MIGRATION_REGISTRY.length);
  const secondRun = await runPendingMigrations(ctx, MIGRATION_REGISTRY);
  assert.equal(secondRun.applied.length, 0);
  assert.equal(secondRun.skipped.length, MIGRATION_REGISTRY.length);

  console.log('All architecture & safety verification tests passed (12/12).');
}

run().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
