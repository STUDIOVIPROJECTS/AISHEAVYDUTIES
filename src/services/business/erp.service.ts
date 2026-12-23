import { mergeByIdNonDestructive } from '../../lib/backup';
import { createPinCredential, isSafeDocId } from '../../lib/security';
import type {
  Customer,
  CustomerTransaction,
  ExpenseEntry,
  ExtendedCompanyProfile,
  Quotation,
  Sale,
  ServiceItem,
  SparePart,
  StaffMember,
  StoreBackupData,
  StoreSettings,
} from '../../types/pos';
import type {
  IStoreEntityRepository,
  PaginatedPage,
} from '../repositories/base.repository';

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateCustomerInput(customer: Customer): ValidationResult {
  const errors: string[] = [];
  if (!isSafeDocId(customer.id)) errors.push('Invalid customer identifier.');
  if (customer.name.trim().length < 2) errors.push('Customer name must be at least 2 characters.');
  if (customer.discountPercent < 0 || customer.discountPercent > 50) {
    errors.push('Discount percent must be between 0 and 50.');
  }
  if (customer.creditLimit < 0) errors.push('Credit limit cannot be negative.');
  return { valid: errors.length === 0, errors };
}

export function validateProductInput(product: SparePart): ValidationResult {
  const errors: string[] = [];
  if (!isSafeDocId(product.id)) errors.push('Invalid product identifier.');
  if (product.sku.trim().length < 2) errors.push('SKU must be at least 2 characters.');
  if (product.name.trim().length < 2) errors.push('Product name must be at least 2 characters.');
  if (product.packSize < 1) errors.push('Pack size must be at least 1.');
  if (product.stockPieces < 0) errors.push('Stock pieces cannot be negative.');
  if (product.retailPrice < 0 || product.costPrice < 0) {
    errors.push('Prices cannot be negative.');
  }
  return { valid: errors.length === 0, errors };
}

export function validateExpenseInput(expense: ExpenseEntry): ValidationResult {
  const errors: string[] = [];
  if (!isSafeDocId(expense.id)) errors.push('Invalid expense identifier.');
  if (expense.description.trim().length < 2) errors.push('Description is required.');
  if (!Number.isFinite(expense.amount) || expense.amount <= 0) {
    errors.push('Amount must be greater than zero.');
  }
  return { valid: errors.length === 0, errors };
}

export function validateSaleInput(sale: Sale): ValidationResult {
  const errors: string[] = [];
  if (!isSafeDocId(sale.id)) errors.push('Invalid sale identifier.');
  if (sale.items.length === 0) errors.push('Sale must include at least one line item.');
  if (sale.total < 0) errors.push('Sale total cannot be negative.');
  const tendered = sale.cashPaid + sale.momoPaid + sale.bankPaid;
  if (tendered + 0.01 < sale.total) {
    errors.push('Tendered payment is less than the invoice total.');
  }
  return { valid: errors.length === 0, errors };
}

export function validateQuotationInput(quotation: Quotation): ValidationResult {
  const errors: string[] = [];
  if (!isSafeDocId(quotation.id)) errors.push('Invalid quotation identifier.');
  if (quotation.items.length === 0) errors.push('Quotation must contain at least one item.');
  if (quotation.total < 0) errors.push('Quotation total cannot be negative.');
  return { valid: errors.length === 0, errors };
}

/**
 * Database-agnostic customer business service using repository dependency injection.
 */
export class CustomerService {
  private readonly repo: IStoreEntityRepository<Customer>;
  private readonly txRepo?: IStoreEntityRepository<CustomerTransaction>;

  constructor(
    repo: IStoreEntityRepository<Customer>,
    txRepo?: IStoreEntityRepository<CustomerTransaction>
  ) {
    this.repo = repo;
    this.txRepo = txRepo;
  }

  async listCustomers(storeId: string) {
    return this.repo.list(storeId);
  }

  async listCustomersPage(
    storeId: string,
    pageSize?: number,
    afterDocId?: string | null
  ): Promise<PaginatedPage<Customer>> {
    return this.repo.listPage(storeId, pageSize, afterDocId);
  }

  async getCustomer(storeId: string, id: string) {
    return this.repo.getById(storeId, id);
  }

  async searchCustomers(storeId: string, term: string): Promise<Customer[]> {
    const q = term.trim().toLowerCase();
    const { items } = await this.repo.list(storeId);
    if (!q) return items;
    return items.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q)
    );
  }

  async saveCustomer(
    storeId: string,
    customer: Customer,
    isNew: boolean
  ): Promise<Customer> {
    const normalized: Customer = {
      ...customer,
      name: customer.name.trim().slice(0, 120),
      company: customer.company.trim().slice(0, 120),
      phone: customer.phone.trim().slice(0, 40),
      location: customer.location.trim().slice(0, 120),
      tin: customer.tin.trim().slice(0, 40),
      discountPercent: Math.max(0, Math.min(50, Number(customer.discountPercent))),
      creditLimit: Math.max(0, Number(customer.creditLimit)),
    };

    const validation = validateCustomerInput(normalized);
    if (!validation.valid) {
      throw new Error(validation.errors.join(' '));
    }

    if (isNew || !(await this.repo.exists(storeId, normalized.id))) {
      await this.repo.create(storeId, normalized);
    } else {
      const { id, ...patch } = normalized;
      await this.repo.update(storeId, id, patch);
    }
    return normalized;
  }

  async recordTransaction(
    storeId: string,
    tx: CustomerTransaction
  ): Promise<CustomerTransaction> {
    if (!this.txRepo) {
      throw new Error('CustomerTransaction repository is not configured.');
    }
    if (!isSafeDocId(tx.id)) {
      throw new Error('Invalid customer transaction identifier.');
    }
    if (!Number.isFinite(tx.amount) || tx.amount <= 0) {
      throw new Error('Transaction amount must be greater than zero.');
    }
    const clean: CustomerTransaction = {
      ...tx,
      note: tx.note.trim().slice(0, 240),
      recordedBy: tx.recordedBy.trim().slice(0, 80),
      ...(tx.reference !== undefined ? { reference: tx.reference.trim().slice(0, 80) } : {}),
      ...(tx.invoiceNumber !== undefined
        ? { invoiceNumber: tx.invoiceNumber.trim().slice(0, 40) }
        : {}),
    };
    await this.txRepo.create(storeId, clean);
    return clean;
  }
}

/**
 * Database-agnostic product inventory business service using repository dependency injection.
 */
export class ProductService {
  private readonly repo: IStoreEntityRepository<SparePart>;

  constructor(repo: IStoreEntityRepository<SparePart>) {
    this.repo = repo;
  }

  async listProductsPage(
    storeId: string,
    pageSize?: number,
    afterDocId?: string | null
  ): Promise<PaginatedPage<SparePart>> {
    return this.repo.listPage(storeId, pageSize, afterDocId);
  }

  async searchProducts(storeId: string, term: string): Promise<SparePart[]> {
    const q = term.trim().toLowerCase();
    const { items } = await this.repo.list(storeId);
    if (!q) return items;
    return items.filter(
      (p) =>
        p.sku.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }

  async saveProduct(
    storeId: string,
    product: SparePart,
    isNew: boolean
  ): Promise<SparePart> {
    const normalized: SparePart = {
      ...product,
      sku: product.sku.trim().slice(0, 40),
      name: product.name.trim().slice(0, 140),
      category: (product.category.trim() || 'General').slice(0, 60),
      brand: (product.brand.trim() || 'OEM').slice(0, 60),
      fitment: product.fitment.trim().slice(0, 120),
      unitLabel: (product.unitLabel.trim() || 'Pc').slice(0, 24),
      packUnitLabel: (product.packUnitLabel.trim() || 'Box').slice(0, 24),
      packSize: Math.max(1, Math.min(1000, Math.round(product.packSize) || 1)),
      stockPieces: Math.max(0, Math.round(product.stockPieces) || 0),
      lowStockThreshold: Math.max(0, Math.round(product.lowStockThreshold) || 0),
      retailPrice: Math.max(0, Number(product.retailPrice) || 0),
      wholesalePrice: Math.max(0, Number(product.wholesalePrice) || 0),
      fleetPrice: Math.max(0, Number(product.fleetPrice) || 0),
      distributorPrice: Math.max(0, Number(product.distributorPrice) || 0),
      costPrice: Math.max(0, Number(product.costPrice) || 0),
      batchNumber: (product.batchNumber.trim() || 'STD-001').slice(0, 40),
      binLocation: product.binLocation.trim().slice(0, 30),
      expiryDate: product.expiryDate.trim().slice(0, 20),
      isQuickPick: Boolean(product.isQuickPick),
    };

    const validation = validateProductInput(normalized);
    if (!validation.valid) {
      throw new Error(validation.errors.join(' '));
    }

    if (isNew || !(await this.repo.exists(storeId, normalized.id))) {
      await this.repo.create(storeId, normalized);
    } else {
      const { id, ...patch } = normalized;
      await this.repo.update(storeId, id, patch);
    }
    return normalized;
  }

  async deleteProduct(storeId: string, productId: string): Promise<void> {
    await this.repo.remove(storeId, productId);
  }
}

export class QuotationService {
  private readonly repo: IStoreEntityRepository<Quotation>;

  constructor(repo: IStoreEntityRepository<Quotation>) {
    this.repo = repo;
  }

  async findByCustomer(storeId: string, customerId: string): Promise<Quotation[]> {
    return this.repo.findByField(storeId, 'customerId', customerId);
  }

  async saveQuotation(
    storeId: string,
    quotation: Quotation,
    isNew: boolean
  ): Promise<Quotation> {
    const cleanQuote: Quotation = {
      ...quotation,
      notes: (quotation.notes || '').trim().slice(0, 300),
      createdBy: (quotation.createdBy || 'Cashier').trim().slice(0, 80),
    };
    const validation = validateQuotationInput(cleanQuote);
    if (!validation.valid) {
      throw new Error(validation.errors.join(' '));
    }
    if (isNew || !(await this.repo.exists(storeId, cleanQuote.id))) {
      const { archived: _a, deletedAt: _d, ...createData } = cleanQuote;
      await this.repo.create(storeId, createData);
    } else {
      await this.repo.update(storeId, cleanQuote.id, {
        status: cleanQuote.status,
        notes: cleanQuote.notes,
        validUntil: cleanQuote.validUntil,
      });
    }
    return cleanQuote;
  }

  async archiveQuotation(storeId: string, quotationId: string): Promise<void> {
    await this.repo.softArchive(storeId, quotationId);
  }
}

export class ExpenseService {
  private readonly repo: IStoreEntityRepository<ExpenseEntry>;

  constructor(repo: IStoreEntityRepository<ExpenseEntry>) {
    this.repo = repo;
  }

  async recordExpense(storeId: string, expense: ExpenseEntry): Promise<ExpenseEntry> {
    const { archived: _a, deletedAt: _d, ...cleanExpense } = expense;
    const normalized: ExpenseEntry = {
      ...cleanExpense,
      description: cleanExpense.description.trim().slice(0, 240),
      recordedBy: cleanExpense.recordedBy.trim().slice(0, 80),
    };
    const validation = validateExpenseInput(normalized);
    if (!validation.valid) {
      throw new Error(validation.errors.join(' '));
    }
    await this.repo.create(storeId, normalized);
    return normalized;
  }

  async updateStatus(
    storeId: string,
    expenseId: string,
    status: 'approved' | 'pending'
  ): Promise<void> {
    if (await this.repo.exists(storeId, expenseId)) {
      await this.repo.update(storeId, expenseId, { status });
    }
  }

  async archiveExpense(storeId: string, expenseId: string): Promise<void> {
    await this.repo.softArchive(storeId, expenseId);
  }
}

export class ServiceCatalogService {
  private readonly repo: IStoreEntityRepository<ServiceItem>;

  constructor(repo: IStoreEntityRepository<ServiceItem>) {
    this.repo = repo;
  }

  async saveService(
    storeId: string,
    service: ServiceItem,
    isNew: boolean
  ): Promise<ServiceItem> {
    const normalized: ServiceItem = {
      ...service,
      code: service.code.trim().slice(0, 40),
      name: service.name.trim().slice(0, 120),
      category: (service.category.trim() || 'General').slice(0, 60),
      durationLabel: (service.durationLabel.trim() || '60 mins').slice(0, 40),
      retailRate: Math.max(0, Number(service.retailRate) || 0),
      wholesaleRate: Math.max(0, Number(service.wholesaleRate) || 0),
      fleetRate: Math.max(0, Number(service.fleetRate) || 0),
      distributorRate: Math.max(0, Number(service.distributorRate) || 0),
      active: Boolean(service.active),
      description: service.description.trim().slice(0, 240),
    };
    if (!isSafeDocId(normalized.id) || normalized.code.length < 2 || normalized.name.length < 2) {
      throw new Error('Service code and name must be at least 2 characters.');
    }
    if (isNew || !(await this.repo.exists(storeId, normalized.id))) {
      await this.repo.create(storeId, normalized);
    } else {
      const { id, ...patch } = normalized;
      await this.repo.update(storeId, id, patch);
    }
    return normalized;
  }
}

export class StaffSecurityService {
  private readonly repo: IStoreEntityRepository<StaffMember>;

  constructor(repo: IStoreEntityRepository<StaffMember>) {
    this.repo = repo;
  }

  async saveStaff(
    storeId: string,
    member: StaffMember,
    isNew: boolean
  ): Promise<StaffMember> {
    if (!isSafeDocId(member.id) || member.fullName.trim().length < 2) {
      throw new Error('Valid staff ID and full name are required.');
    }
    let pinHash = member.pinHash;
    let pinSalt = member.pinSalt;
    if ((!pinHash || !pinSalt) && member.pinCode) {
      const cred = await createPinCredential(member.pinCode);
      pinHash = cred.pinHash;
      pinSalt = cred.pinSalt;
    }

    const normalized: StaffMember = {
      ...member,
      fullName: member.fullName.trim().slice(0, 120),
      email: member.email.trim().slice(0, 160),
      phone: member.phone.trim().slice(0, 40),
      branch: member.branch.trim().slice(0, 100),
      pinCode: undefined,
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
    };

    if (isNew || !(await this.repo.exists(storeId, normalized.id))) {
      await this.repo.create(storeId, normalized);
    } else {
      const patch: Record<string, unknown> = {
        fullName: normalized.fullName,
        email: normalized.email,
        phone: normalized.phone,
        role: normalized.role,
        status: normalized.status,
        branch: normalized.branch,
        permissions: normalized.permissions,
      };
      if (normalized.department !== undefined) patch.department = normalized.department;
      if (normalized.qualityAssigned !== undefined) {
        patch.qualityAssigned = normalized.qualityAssigned;
      }
      if (normalized.accessibleTabs !== undefined) {
        patch.accessibleTabs = normalized.accessibleTabs;
      }
      if (normalized.pinHash && normalized.pinSalt) {
        patch.pinHash = normalized.pinHash;
        patch.pinSalt = normalized.pinSalt;
      }
      await this.repo.update(storeId, normalized.id, patch);
    }
    return normalized;
  }

  async archiveStaff(storeId: string, staffId: string): Promise<void> {
    if (await this.repo.exists(storeId, staffId)) {
      await this.repo.update(storeId, staffId, {
        status: 'inactive',
        archived: true,
        deletedAt: new Date().toISOString(),
      });
    }
  }
}

export interface WorkspaceMergeResult {
  next: StoreBackupData & {
    settings: StoreSettings;
    companyProfile: ExtendedCompanyProfile;
    customerTransactions: CustomerTransaction[];
  };
  addedTotal: number;
  skippedTotal: number;
}

/**
 * Pure deterministic non-destructive backup merge service.
 * Avoids mutating counters inside React state updaters.
 */
export function mergeBackupDataDeterministically(
  current: StoreBackupData & {
    settings: StoreSettings;
    companyProfile: ExtendedCompanyProfile;
    customerTransactions: CustomerTransaction[];
  },
  incoming: Partial<StoreBackupData>
): WorkspaceMergeResult {
  let addedTotal = 0;
  let skippedTotal = 0;

  const mergeList = <T extends { id: string }>(existing: T[], nextList?: T[]): T[] => {
    if (!nextList || nextList.length === 0) return existing;
    const res = mergeByIdNonDestructive(existing, nextList);
    addedTotal += res.addedCount;
    skippedTotal += res.skippedCount;
    return res.merged;
  };

  const nextSettings = incoming.settings
    ? { ...current.settings, ...incoming.settings }
    : current.settings;
  const nextProfile = incoming.companyProfile
    ? { ...current.companyProfile, ...incoming.companyProfile }
    : current.companyProfile;

  return {
    next: {
      settings: nextSettings,
      companyProfile: nextProfile,
      products: mergeList(current.products, incoming.products),
      customers: mergeList(current.customers, incoming.customers),
      heldCarts: mergeList(current.heldCarts, incoming.heldCarts),
      shifts: mergeList(current.shifts, incoming.shifts),
      sales: mergeList(current.sales, incoming.sales),
      quotations: mergeList(current.quotations, incoming.quotations),
      expenses: mergeList(current.expenses, incoming.expenses),
      services: mergeList(current.services, incoming.services),
      staff: mergeList(current.staff, incoming.staff),
      auditLogs: mergeList(current.auditLogs, incoming.auditLogs),
      customerTransactions: mergeList(
        current.customerTransactions,
        incoming.customerTransactions
      ),
    },
    addedTotal,
    skippedTotal,
  };
}
