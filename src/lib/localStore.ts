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
  StoreSettings,
} from '../types/pos';

export const LOCAL_WORKSPACE_KEY = 'ais-pos-workspace-v2';
export const LOCAL_WORKSPACE_SCHEMA_VERSION = 1;
export const PROFILE_STORAGE_KEY = 'ais-company-profile-v1';
export const ACTIVE_STAFF_STORAGE_KEY = 'ais-active-staff-id';
export const ACTIVE_VIEW_STORAGE_KEY = 'ais-active-view-v1';
export const PENDING_SYNC_STORAGE_KEY = 'ais-pending-cloud-sync-v1';

export const CLEAN_WALKIN_CUSTOMER: Customer = {
  id: 'cust-walkin',
  name: 'Walk-in Customer',
  company: 'Counter Cash Sale',
  phone: '',
  location: 'Accra',
  tin: '',
  tier: 'retail',
  discountPercent: 0,
  creditLimit: 0,
};

export const CLEAN_ADMIN_STAFF: StaffMember = {
  id: 'staff-001',
  fullName: 'Ama Darko',
  email: 'ama.darko@aisheavyduty.com.gh',
  phone: '024 881 2034',
  role: 'Admin',
  status: 'active',
  branch: 'Main Branch - Accra',
  pinCode: '9042',
  lastActive: new Date().toISOString(),
  permissions: {
    canApplyDiscount: true,
    canVoidInvoice: true,
    canEditPricing: true,
    canViewCostMargin: true,
    canCloseShift: true,
    canManageInventory: true,
    canManageExpenses: true,
    canManageStaff: true,
  },
};

export interface PersistedWorkspaceState {
  schemaVersion: number;
  savedAt: string;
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
  customerTransactions?: CustomerTransaction[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates raw parsed JSON before hydrating React state.
 * Never throws or overwrites user data silently.
 */
export function validatePersistedWorkspace(raw: unknown): PersistedWorkspaceState | null {
  if (!isObject(raw)) return null;
  if (raw.schemaVersion !== LOCAL_WORKSPACE_SCHEMA_VERSION) return null;
  if (!isObject(raw.settings)) return null;

  const arrayKeys = [
    'products',
    'customers',
    'heldCarts',
    'shifts',
    'sales',
    'quotations',
    'expenses',
    'services',
    'staff',
    'auditLogs',
  ] as const;

  for (const key of arrayKeys) {
    if (!Array.isArray(raw[key])) return null;
  }

  if ('customerTransactions' in raw && raw.customerTransactions !== undefined && !Array.isArray(raw.customerTransactions)) {
    return null;
  }

  return raw as unknown as PersistedWorkspaceState;
}

export function loadLocalWorkspace(
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined
): PersistedWorkspaceState | null {
  if (!storage) return null;
  const rawString = storage.getItem(LOCAL_WORKSPACE_KEY);
  if (!rawString) return null;

  try {
    const parsed = JSON.parse(rawString);
    const validated = validatePersistedWorkspace(parsed);
    if (!validated) {
      // Preserve corrupt/incompatible payload for manual inspection instead of erasing it
      storage.setItem(`${LOCAL_WORKSPACE_KEY}-quarantine-${Date.now()}`, rawString);
      return null;
    }
    return validated;
  } catch {
    try {
      storage.setItem(`${LOCAL_WORKSPACE_KEY}-corrupt-${Date.now()}`, rawString);
    } catch {
      // ignore quota errors
    }
    return null;
  }
}

export function saveLocalWorkspace(
  state: Omit<PersistedWorkspaceState, 'schemaVersion' | 'savedAt'>,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined
): boolean {
  if (!storage) return false;
  const payload: PersistedWorkspaceState = {
    schemaVersion: LOCAL_WORKSPACE_SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    ...state,
  };
  try {
    storage.setItem(LOCAL_WORKSPACE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export const DEFAULT_COMPANY_PROFILE: ExtendedCompanyProfile = {
  tagline: 'Heavy-Duty Spare Parts & Fleet Supply',
  email: 'sales@aisheavyduty.com.gh',
  currencySymbol: 'GH₵',
  logoDataUrl: '',
  logoUrl: '',
  logoStoragePath: '',
  momoProvider: 'MTN Mobile Money (MoMo)',
  momoNumber: '0541478811',
  momoAccountName: 'AIS HEAVY DUTY SPARES LTD',
  momoMerchantId: '980767',
  momoInstructions: 'Please quote Invoice # as reference for payment confirmation.',
  bankName: '',
  bankAccountNumber: '',
  bankAccountName: 'AIS HEAVY DUTY SPARES LTD',
  bankBranchCode: '',
  bankInstructions: 'Please quote Invoice / Order # as transfer narration.',
  smsLowStock: true,
  smsShiftClose: true,
  emailDailyReport: true,
  emailLargeDiscount: false,
  discountAlertThreshold: 15,
  bulkTiers: [
    { minQty: 5, discountPct: 5, label: 'Small Fleet Order' },
    { minQty: 12, discountPct: 10, label: 'Workshop Carton Tier' },
    { minQty: 24, discountPct: 15, label: 'Wholesale Bulk Tier' },
  ],
};

export function loadLocalCompanyProfile(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined
): ExtendedCompanyProfile {
  if (!storage) return DEFAULT_COMPANY_PROFILE;
  try {
    const raw = storage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_COMPANY_PROFILE;
    const parsed = JSON.parse(raw) as Partial<ExtendedCompanyProfile>;
    return {
      ...DEFAULT_COMPANY_PROFILE,
      ...parsed,
      bulkTiers: Array.isArray(parsed.bulkTiers)
        ? parsed.bulkTiers
        : DEFAULT_COMPANY_PROFILE.bulkTiers,
    };
  } catch {
    return DEFAULT_COMPANY_PROFILE;
  }
}

export function saveLocalCompanyProfile(
  profile: ExtendedCompanyProfile,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

export function clearLocalCompanyProfile(
  storage: Pick<Storage, 'removeItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined
): void {
  if (!storage) return;
  try {
    storage.removeItem(PROFILE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function clearLocalWorkspace(
  storage: Pick<Storage, 'removeItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined
): void {
  if (!storage) return;
  try {
    storage.removeItem(LOCAL_WORKSPACE_KEY);
    storage.removeItem(PENDING_SYNC_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function loadActiveStaffSession(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined'
    ? window.sessionStorage
    : undefined
): string | null {
  if (!storage) return null;
  try {
    const val = storage.getItem(ACTIVE_STAFF_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function saveActiveStaffSession(
  staffId: string,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.sessionStorage
    : undefined
): void {
  if (!storage) return;
  try {
    storage.setItem(ACTIVE_STAFF_STORAGE_KEY, staffId);
  } catch {
    // ignore storage errors
  }
}

export function clearActiveStaffSession(
  storage: Pick<Storage, 'removeItem'> | undefined = typeof window !== 'undefined'
    ? window.sessionStorage
    : undefined
): void {
  if (storage) {
    try {
      storage.removeItem(ACTIVE_STAFF_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
  if (typeof window !== 'undefined' && storage === window.sessionStorage) {
    try {
      window.localStorage.removeItem(ACTIVE_STAFF_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
}

export function loadActiveViewPreference(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined'
    ? window.sessionStorage
    : undefined
): string | null {
  if (!storage) return null;
  try {
    const val = storage.getItem(ACTIVE_VIEW_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function saveActiveViewPreference(
  view: string,
  storage: Pick<Storage, 'setItem'> | undefined = typeof window !== 'undefined'
    ? window.sessionStorage
    : undefined
): void {
  if (!storage) return;
  try {
    storage.setItem(ACTIVE_VIEW_STORAGE_KEY, view);
  } catch {
    // ignore storage errors
  }
}

export function clearActiveViewPreference(
  storage: Pick<Storage, 'removeItem'> | undefined = typeof window !== 'undefined'
    ? window.sessionStorage
    : undefined
): void {
  if (storage) {
    try {
      storage.removeItem(ACTIVE_VIEW_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
  if (typeof window !== 'undefined' && storage === window.sessionStorage) {
    try {
      window.localStorage.removeItem(ACTIVE_VIEW_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
}

export function loadPendingCloudSync(
  storage: Pick<Storage, 'getItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(PENDING_SYNC_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function savePendingCloudSync(
  pending: boolean,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = typeof window !== 'undefined'
    ? window.localStorage
    : undefined
): void {
  if (!storage) return;
  try {
    if (pending) {
      storage.setItem(PENDING_SYNC_STORAGE_KEY, '1');
    } else {
      storage.removeItem(PENDING_SYNC_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}
