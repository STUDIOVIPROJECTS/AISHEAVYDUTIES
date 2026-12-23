/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutGrid,
  Menu,
  PackageSearch,
  Printer,
  ShoppingCart,
  Wallet,
  X,
} from 'lucide-react';
import { AdminBackOfficeView } from './components/AdminBackOfficeView';
import { A4Receipt } from './components/A4Receipt';
import { AuditTrailView } from './components/AuditTrailView';
import { CheckoutModal } from './components/CheckoutModal';
import { CustomersView } from './components/CustomersView';
import { DailyShiftReportView } from './components/DailyShiftReportView';
import { DashboardView } from './components/DashboardView';
import { DeveloperConsoleModal } from './components/DeveloperConsoleModal';
import { ErpSidebar } from './components/ErpSidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExpensesCashView } from './components/ExpensesCashView';
import { HeldCartsDrawer } from './components/HeldCartsDrawer';
import { InventoryView } from './components/InventoryView';
import { PosBillingView } from './components/PosBillingView';
import { QuotationsView } from './components/QuotationsView';
import { ReportsAnalyticsView } from './components/ReportsAnalyticsView';
import { ServicesPricingView } from './components/ServicesPricingView';
import { StaffLoginPage } from './components/StaffLoginPage';
import { StaffPermissionsView } from './components/StaffPermissionsView';
import { ThermalReceipt } from './components/ThermalReceipt';
import {
  ToastContainer,
  type ToastItem,
  type ToastOptions,
  type ToastTone,
} from './components/ToastContainer';
import { TopBar } from './components/TopBar';
import { APP_CONFIG } from './config/app.config';
import {
  CloudSyncProvider,
  useCloudSyncContext,
} from './context/CloudSyncContext';
import { DEFAULT_STORE_SETTINGS } from './data/seedData';
import { useNetworkStatus } from './hooks/useNetworkStatus';
import { useToastNotifications } from './hooks/useToastNotifications';
import {
  changeCurrentUserPassword,
  classifyDatabaseError,
  firebaseConfig,
  provisionStaffAuthAccount,
  sendStaffPasswordReset,
  testConnection,
  type DatabaseErrorCategory,
} from './lib/firebase';
import { buildBackupSnapshot } from './lib/backup';
import {
  CLEAN_ADMIN_STAFF,
  CLEAN_WALKIN_CUSTOMER,
  clearActiveStaffSession,
  clearActiveViewPreference,
  clearLocalCompanyProfile,
  clearLocalWorkspace,
  DEFAULT_COMPANY_PROFILE,
  loadActiveStaffSession,
  loadActiveViewPreference,
  loadLocalCompanyProfile,
  loadLocalWorkspace,
  loadPendingCloudSync,
  saveActiveStaffSession,
  saveActiveViewPreference,
  saveLocalCompanyProfile,
  saveLocalWorkspace,
  savePendingCloudSync,
} from './lib/localStore';
import { createPinCredential } from './lib/security';
import { mergeBackupDataDeterministically } from './services/business';
import {
  removeStoredFile,
  uploadStoreLogo,
} from './services/storage/file-storage.service';
import {
  loadPreferredReceiptFormat,
  savePreferredReceiptFormat,
  triggerReceiptPrint,
  type ReceiptPaperFormat,
} from './lib/printReceipt';
import {
  calculateGhanaTaxes,
  formatGHS,
  generateInvoiceNumber,
  generateSafeId,
  generateShiftCode,
  getEffectivePieces,
  getUnitPrice,
  round2,
} from './lib/pricing';
import {
  appendAuditLogInFirestore,
  archiveStaffInFirestore,
  bulkImportProductsInFirestore,
  clearStoreInFirestore,
  closeShiftInFirestore,
  completeSaleAtomic,
  createShiftInFirestore,
  deleteExpenseInFirestore,
  deleteProductInFirestore,
  deleteQuotationInFirestore,
  ensureStoreRootExists,
  exportFullStoreData,
  loadCompanyProfileFromFirestore,
  loadStoreData,
  removeHeldCart,
  saveCompanyProfileInFirestore,
  saveCustomerTransactionInFirestore,
  saveExpenseInFirestore,
  saveHeldCart,
  saveQuotationInFirestore,
  saveStoreSettings,
  seedStoreInFirestore,
  subscribeToStore,
  syncWorkspaceToFirestore,
  updateExpenseStatusInFirestore,
  updateStaffLastActiveInFirestore,
  upsertCustomer,
  upsertProduct,
  upsertServiceInFirestore,
  upsertStaffInFirestore,
  voidSaleInFirestore,
} from './lib/storeService';
import type {
  AppView,
  AuditEntry,
  AuditModule,
  CartItem,
  Customer,
  CustomerTransaction,
  DiscountMode,
  ExpenseEntry,
  ExtendedCompanyProfile,
  HeldCart,
  MomoProvider,
  PaymentMethod,
  Quotation,
  QuotationStatus,
  Sale,
  SaleItem,
  ServiceItem,
  Shift,
  SparePart,
  StaffMember,
  StaffPermissions,
  StoreBackupData,
  StoreSettings,
  TaxMode,
} from './types/pos';

const VALID_APP_VIEWS: readonly AppView[] = [
  'dashboard',
  'pos',
  'customers',
  'quotations',
  'inventory',
  'expenses',
  'shift-report',
  'reports',
  'services',
  'staff',
  'audit',
  'admin',
];

function isValidAppView(value: string | null | undefined): value is AppView {
  return Boolean(value && VALID_APP_VIEWS.includes(value as AppView));
}

function resolveInitialAppView(): AppView {
  if (typeof window !== 'undefined') {
    const fromHash = window.location.hash.replace(/^#/, '').trim();
    if (isValidAppView(fromHash)) return fromHash;
  }
  const saved = loadActiveViewPreference();
  return isValidAppView(saved) ? saved : 'dashboard';
}

function PosApp() {
  const {
    user: rawAuthUser,
    authReady,
    sharedStoreId,
    signIn: signInWithGoogle,
    signOut: signOutUser,
  } = useCloudSyncContext();
  // Allow any authenticated Firebase Auth session (Email/Password or Google) to sync immediately
  const user = rawAuthUser;
  const [isSyncing, setIsSyncing] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    'idle' | 'connecting' | 'synced' | 'error'
  >('idle');
  const [lastCloudError, setLastCloudError] = useState<DatabaseErrorCategory | null>(null);
  const [syncReconnectTick, setSyncReconnectTick] = useState(0);

  const [activeView, setActiveView] = useState<AppView>(() => resolveInitialAppView());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [devConsoleOpen, setDevConsoleOpen] = useState(false);
  const [truncatedCollections, setTruncatedCollections] = useState<string[]>([]);
  const [activeStaffId, setActiveStaffId] = useState<string | null>(() =>
    loadActiveStaffSession()
  );

  // Fresh tabs/opens always start from the login page (sessionStorage is empty),
  // while refreshing the current tab preserves activeStaffId and the current view.
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem('ais-active-staff-id');
        window.localStorage.removeItem('ais-active-view-v1');
      } catch {
        // ignore storage errors
      }
      if (!activeStaffId && window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync active page view with URL hash & sessionStorage while a staff member is signed in
  useEffect(() => {
    if (!activeStaffId) return;
    saveActiveViewPreference(activeView);
    if (typeof window !== 'undefined' && window.location.hash !== `#${activeView}`) {
      window.history.replaceState(null, '', `#${activeView}`);
    }
  }, [activeView, activeStaffId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleHashChange = () => {
      const next = window.location.hash.replace(/^#/, '').trim();
      if (next === 'dev-console' || next === 'developer') {
        setDevConsoleOpen(true);
        return;
      }
      if (isValidAppView(next)) {
        setActiveView(next);
      }
    };
    const initialHash = window.location.hash.replace(/^#/, '').trim();
    if (initialHash === 'dev-console' || initialHash === 'developer') {
      setDevConsoleOpen(true);
    }
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Load durable local workspace once on mount so refreshes never lose records
  const [initialWorkspace] = useState(() => loadLocalWorkspace());
  const [companyProfile, setCompanyProfile] = useState<ExtendedCompanyProfile>(() =>
    loadLocalCompanyProfile()
  );

  // Core ERP State (starts completely clean unless restored or loaded from cloud/local workspace)
  const [settings, setSettings] = useState<StoreSettings>(
    () => initialWorkspace?.settings ?? DEFAULT_STORE_SETTINGS
  );
  const [products, setProducts] = useState<SparePart[]>(
    () => initialWorkspace?.products ?? []
  );
  const [customers, setCustomers] = useState<Customer[]>(
    () => (initialWorkspace?.customers.length ? initialWorkspace.customers : [CLEAN_WALKIN_CUSTOMER])
  );
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>(
    () => initialWorkspace?.heldCarts ?? []
  );
  const [shifts, setShifts] = useState<Shift[]>(
    () => initialWorkspace?.shifts ?? []
  );
  const [sales, setSales] = useState<Sale[]>(
    () => initialWorkspace?.sales ?? []
  );
  const [quotations, setQuotations] = useState<Quotation[]>(
    () => initialWorkspace?.quotations ?? []
  );
  const [expenses, setExpenses] = useState<ExpenseEntry[]>(
    () => initialWorkspace?.expenses ?? []
  );
  const [services, setServices] = useState<ServiceItem[]>(
    () => initialWorkspace?.services ?? []
  );
  const [staff, setStaff] = useState<StaffMember[]>(
    () => (initialWorkspace?.staff.length ? initialWorkspace.staff : [CLEAN_ADMIN_STAFF])
  );
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>(
    () => initialWorkspace?.auditLogs ?? []
  );
  const [customerTransactions, setCustomerTransactions] = useState<CustomerTransaction[]>(
    () => initialWorkspace?.customerTransactions ?? []
  );

  // Active POS Cart State
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    () => (initialWorkspace?.customers[0]?.id ?? CLEAN_WALKIN_CUSTOMER.id)
  );
  const [cart, setCart] = useState<CartItem[]>([]);
  const [discountMode, setDiscountMode] = useState<DiscountMode>('amount');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [taxMode, setTaxMode] = useState<TaxMode>(
    () => initialWorkspace?.settings.taxMode ?? DEFAULT_STORE_SETTINGS.taxMode
  );
  const [clearConfirmPending, setClearConfirmPending] = useState(false);

  // Modals & Drawers
  const [heldDrawerOpen, setHeldDrawerOpen] = useState(false);
  const [holdModalOpen, setHoldModalOpen] = useState(false);
  const [holdLabel, setHoldLabel] = useState('');
  const [holdNote, setHoldNote] = useState('');
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [completedSale, setCompletedSale] = useState<Sale | null>(null);
  const [reprintSale, setReprintSale] = useState<Sale | null>(null);
  const [reprintFormat, setReprintFormat] = useState<ReceiptPaperFormat>(() =>
    loadPreferredReceiptFormat()
  );
  const [isSubmittingSale, setIsSubmittingSale] = useState(false);

  // Stacked toast notifications
  const { toasts, notify, dismissToast } = useToastNotifications();

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const discountInputRef = useRef<HTMLInputElement | null>(null);
  const clearTimerRef = useRef<number | null>(null);
  const hasPendingLocalSyncRef = useRef<boolean>(loadPendingCloudSync());
  const syncInFlightRef = useRef(false);

  const setPendingLocalSync = useCallback((pending: boolean) => {
    hasPendingLocalSyncRef.current = pending;
    savePendingCloudSync(pending);
  }, []);

  const flushLocalChangesToCloud = useCallback(
    async (reason: 'reconnect' | 'visibility') => {
      if (!user || syncInFlightRef.current || !hasPendingLocalSyncRef.current) return;
      syncInFlightRef.current = true;
      setIsSyncing(true);
      try {
        const res = await syncWorkspaceToFirestore(
          sharedStoreId,
          latestLocalRef.current.workspace,
          latestLocalRef.current.companyProfile
        );
        setPendingLocalSync(false);
        if (res.uploadedCount > 0 || res.profileSynced) {
          notify(
            res.uploadedCount > 0
              ? `Auto-synced ${res.uploadedCount} pending record(s) to cloud.`
              : 'Auto-synced company profile to cloud.',
            'success'
          );
        } else if (reason === 'reconnect') {
          notify('Back online — cloud sync active.', 'success');
        }
      } catch (err) {
        console.error('Automatic cloud flush failed:', err);
        setPendingLocalSync(true);
        if (reason === 'reconnect') {
          notify('Back online — pending sync will retry shortly.', 'warning');
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    [user, sharedStoreId, setPendingLocalSync, notify]
  );

  const handleOnline = useCallback(() => {
    if (user) {
      if (cloudSyncStatus === 'error') {
        setSyncReconnectTick((tick) => tick + 1);
      }
      if (hasPendingLocalSyncRef.current) {
        void flushLocalChangesToCloud('reconnect');
      } else {
        notify('Back online — live cloud sync active.', 'success');
      }
    } else {
      notify('Back online — sign in with your work email & password to sync cloud records.', 'info');
    }
  }, [user, cloudSyncStatus, flushLocalChangesToCloud, notify]);

  const handleOffline = useCallback(() => {
    notify('Offline mode — changes queue locally and will auto-sync on reconnect.', 'warning');
  }, [notify]);

  const isOnline = useNetworkStatus(handleOnline, handleOffline);
  void isOnline;
  void lastCloudError;

  // Flush queued offline mutations & re-attach interrupted live listeners when tab returns to foreground
  useEffect(() => {
    if (typeof document === 'undefined' || !user) return;
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (cloudSyncStatus === 'error') {
        setSyncReconnectTick((tick) => tick + 1);
      }
      if (hasPendingLocalSyncRef.current) {
        void flushLocalChangesToCloud('visibility');
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [user, cloudSyncStatus, flushLocalChangesToCloud]);

  // Startup Firestore connectivity probe
  useEffect(() => {
    void testConnection();
  }, []);

  // Debounced durable local persistence for offline-first data safety
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveLocalWorkspace({
        settings,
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
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    settings,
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
  ]);

  // Keep latest local workspace available in a ref so cloud connect syncs without re-subscribing
  const latestLocalRef = useRef({
    workspace: {
      settings,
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
    },
    companyProfile,
  });
  useEffect(() => {
    latestLocalRef.current = {
      workspace: {
        settings,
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
      },
      companyProfile,
    };
  }, [
    settings,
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
    companyProfile,
  ]);

  const runCloudWrite = useCallback(
    async (label: string, fn: () => Promise<unknown>): Promise<boolean> => {
      if (!user) {
        if (label !== 'staff activity') {
          setPendingLocalSync(true);
        }
        if (label !== 'audit log' && label !== 'staff activity') {
          notify(
            `Saved on this device only — sign in with your work email & password or click Connect Sync to save to Firebase.`,
            'warning',
            {
              title: 'Not Connected to Firebase',
              dedupeKey: 'cloud-disconnected-save',
              durationMs: 5000,
            }
          );
        }
        return false;
      }
      try {
        await fn();
        return true;
      } catch (err) {
        if (label !== 'staff activity') {
          setPendingLocalSync(true);
        }
        const category = classifyDatabaseError(err);
        console.error(`Firestore write failed (${label}):`, category, err);
        if (category === 'permission-denied') {
          notify(
            `Cloud save blocked for ${label} — verify operator account permissions.`,
            'error',
            {
              title: 'Database Permission Denied',
              dedupeKey: `cloud-err-perm-${label}`,
            }
          );
        } else if (category === 'quota-exceeded') {
          notify(
            `Firestore daily quota reached — ${label} kept locally until reset.`,
            'warning',
            {
              title: 'Database Quota Reached',
              dedupeKey: 'cloud-err-quota',
            }
          );
        } else if (category === 'config-mismatch') {
          notify(
            `Firebase project configuration mismatch — ${label} saved locally only.`,
            'error',
            {
              title: 'Database Config Error',
              dedupeKey: 'cloud-err-config',
            }
          );
        } else {
          notify(
            `Cloud save failed for ${label} — kept in local offline cache.`,
            'warning',
            {
              title: 'Cloud Sync Warning',
              dedupeKey: `cloud-err-${label}`,
            }
          );
        }
        return false;
      }
    },
    [user, setPendingLocalSync, notify]
  );

  const syncFromCloud = useCallback(
    async (storeId: string, _displayName: string) => {
      setIsSyncing(true);
      try {
        const [data, cloudProfile] = await Promise.all([
          loadStoreData(storeId),
          loadCompanyProfileFromFirestore(storeId).catch(() => null),
        ]);
        if (!data) {
          notify('Cloud store connected. Use Admin → Add Missing Sample Records only if starting fresh.', 'info');
          return;
        }
        setTruncatedCollections(data.truncatedCollections);
        setSettings(data.settings);
        setProducts(data.products);
        setCustomers(data.customers.length ? data.customers : [CLEAN_WALKIN_CUSTOMER]);
        setHeldCarts(data.heldCarts);
        setShifts(data.shifts);
        setSales(data.sales);
        setQuotations(data.quotations);
        setExpenses(data.expenses);
        setServices(data.services);
        setStaff(data.staff.length ? data.staff : [CLEAN_ADMIN_STAFF]);
        setAuditLogs(data.auditLogs);
        setCustomerTransactions(data.customerTransactions);
        setTaxMode(data.settings.taxMode);
        if (cloudProfile) {
          setCompanyProfile((prev) => {
            const merged = { ...prev, ...cloudProfile };
            saveLocalCompanyProfile(merged);
            return merged;
          });
        }
      } catch (err) {
        const category = classifyDatabaseError(err);
        if (category === 'permission-denied') {
          notify('Cloud sync permission denied — check operator account access.', 'error');
        } else if (category === 'quota-exceeded') {
          notify('Firestore daily quota reached — working on local offline cache.', 'warning');
        } else if (category === 'config-mismatch') {
          notify('Firebase project configuration mismatch — cloud writes paused.', 'error');
        } else {
          notify('Cloud connection unavailable — showing local offline cache.', 'warning');
        }
        console.error('Cloud sync failed:', category, err);
      } finally {
        setIsSyncing(false);
      }
    },
    [notify]
  );

  // Attach real-time Firestore listeners on the shared branch store across all devices
  useEffect(() => {
    if (!authReady || !user) {
      setCloudSyncStatus('idle');
      setLastCloudError(null);
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    let lastErrorToastAt = 0;
    const truncatedMap = new Map<string, boolean>();
    setCloudSyncStatus('connecting');
    setLastCloudError(null);

    const updateTruncated = (key: string, isTruncated: boolean) => {
      truncatedMap.set(key, isTruncated);
      setTruncatedCollections(
        Array.from(truncatedMap.entries())
          .filter(([, flag]) => flag)
          .map(([name]) => name)
      );
    };

    const handleSyncError = (err: unknown, path: string) => {
      const category = classifyDatabaseError(err);
      setCloudSyncStatus('error');
      setLastCloudError(category);
      console.error(`Firestore live listener error (${path}):`, category, err);
      const now = Date.now();
      if (now - lastErrorToastAt < 8000) return;
      lastErrorToastAt = now;
      if (category === 'permission-denied') {
        notify('Cloud sync permission denied — check operator account access.', 'error');
      } else if (category === 'quota-exceeded') {
        notify('Firestore daily quota reached — showing local cache.', 'warning');
      } else if (category === 'config-mismatch') {
        notify('Firebase configuration mismatch — cloud sync paused.', 'error');
      } else {
        notify('Live cloud sync interrupted — showing cached data.', 'warning');
      }
    };

    const connect = async () => {
      setIsSyncing(true);
      let firstSnapshotReceived = false;
      const markSynced = () => {
        if (cancelled || firstSnapshotReceived) return;
        firstSnapshotReceived = true;
        setCloudSyncStatus('synced');
        setLastCloudError(null);
      };
      try {
        await ensureStoreRootExists(sharedStoreId);
        if (cancelled) return;
        // Only upload local records when this device actually has queued offline/disconnected edits;
        // fresh browsers and clean devices subscribe directly so Firestore stays the single source of truth.
        if (hasPendingLocalSyncRef.current) {
          const syncRes = await syncWorkspaceToFirestore(
            sharedStoreId,
            latestLocalRef.current.workspace,
            latestLocalRef.current.companyProfile
          );
          if (cancelled) return;
          setPendingLocalSync(false);
          if (syncRes.uploadedCount > 0 || syncRes.profileSynced) {
            notify(
              syncRes.uploadedCount > 0
                ? `Synced ${syncRes.uploadedCount} pending local record(s) to the cloud database.`
                : 'Synced company profile to the cloud database.',
              'success'
            );
          }
        }
        unsubscribe = subscribeToStore(sharedStoreId, {
          onSettings: (next) => {
            markSynced();
            setSettings(next);
            setTaxMode(next.taxMode);
          },
          onCompanyProfile: (cloudProfile) => {
            markSynced();
            setCompanyProfile((prev) => {
              const merged = { ...prev, ...cloudProfile };
              saveLocalCompanyProfile(merged);
              return merged;
            });
          },
          onProducts: (items, truncated) => {
            markSynced();
            updateTruncated('products', truncated);
            setProducts(items);
          },
          onCustomers: (items, truncated) => {
            markSynced();
            updateTruncated('customers', truncated);
            setCustomers(items.length ? items : [CLEAN_WALKIN_CUSTOMER]);
          },
          onHeldCarts: (items) => {
            markSynced();
            setHeldCarts(items);
          },
          onShifts: (items, truncated) => {
            markSynced();
            updateTruncated('shifts', truncated);
            setShifts(items);
          },
          onSales: (items, truncated) => {
            markSynced();
            updateTruncated('sales', truncated);
            setSales(items);
          },
          onQuotations: (items, truncated) => {
            markSynced();
            updateTruncated('quotations', truncated);
            setQuotations(items);
          },
          onExpenses: (items, truncated) => {
            markSynced();
            updateTruncated('expenses', truncated);
            setExpenses(items);
          },
          onServices: (items) => {
            markSynced();
            setServices(items);
          },
          onStaff: (items) => {
            markSynced();
            setStaff(items.length ? items : [CLEAN_ADMIN_STAFF]);
          },
          onAuditLogs: (items, truncated) => {
            markSynced();
            updateTruncated('auditLogs', truncated);
            setAuditLogs(items);
          },
          onCustomerTransactions: (items, truncated) => {
            markSynced();
            updateTruncated('customerTransactions', truncated);
            setCustomerTransactions(items);
          },
          onError: handleSyncError,
        });
      } catch (err) {
        handleSyncError(err, `stores/${sharedStoreId}`);
      } finally {
        if (!cancelled) setIsSyncing(false);
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [authReady, user, sharedStoreId, syncReconnectTick, setPendingLocalSync, notify]);

  const activeShift = useMemo(
    () => shifts.find((s) => s.status === 'open') ?? null,
    [shifts]
  );

  const activeStaff = useMemo(
    () => (activeStaffId ? staff.find((m) => m.id === activeStaffId && m.status === 'active') ?? null : null),
    [activeStaffId, staff]
  );

  const openHiddenDeveloperConsole = useCallback(() => {
    if (!activeStaff) return;
    if (activeStaff.role !== 'Admin') {
      notify('Admin role is required to access the Developer Console.', 'warning');
      return;
    }
    setDevConsoleOpen((prev) => !prev);
  }, [activeStaff, notify]);

  // Hidden keyboard shortcut: Ctrl+Shift+D (or Cmd+Shift+D)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        openHiddenDeveloperConsole();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openHiddenDeveloperConsole]);

  const cashierName = useMemo(
    () => activeStaff?.fullName || activeShift?.cashierName || 'Samuel Adjei',
    [activeStaff, activeShift]
  );

  const logAudit = useCallback(
    (
      module: AuditModule,
      action: string,
      details: string,
      severity: 'info' | 'warning' | 'critical' = 'info'
    ) => {
      const entry: AuditEntry = {
        id: generateSafeId('aud'),
        timestamp: new Date().toISOString(),
        actor: cashierName,
        role: activeStaff?.role ?? 'Cashier',
        module,
        action,
        details: details.slice(0, 300),
        severity,
      };
      setAuditLogs((prev) => [entry, ...prev]);
      void runCloudWrite('audit log', () => appendAuditLogInFirestore(sharedStoreId, entry));
    },
    [cashierName, activeStaff, sharedStoreId, runCloudWrite]
  );

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? customers[0] ?? CLEAN_WALKIN_CUSTOMER,
    [customers, selectedCustomerId]
  );

  const lowStockCount = useMemo(
    () => products.filter((p) => p.stockPieces <= p.lowStockThreshold).length,
    [products]
  );

  const openQuotesCount = useMemo(
    () =>
      quotations.filter(
        (q) => q.status === 'draft' || q.status === 'sent' || q.status === 'approved'
      ).length,
    [quotations]
  );

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.lineTotal, 0),
    [cart]
  );

  const taxBreakdown = useMemo(
    () => calculateGhanaTaxes(subtotal, discountMode, discountValue, taxMode, settings),
    [subtotal, discountMode, discountValue, taxMode, settings]
  );

  // Reprice cart automatically whenever customer tier changes
  const handleSelectCustomer = useCallback(
    (customerId: string) => {
      setSelectedCustomerId(customerId);
      const cust = customers.find((c) => c.id === customerId);
      if (!cust) return;
      setCart((prev) =>
        prev.map((item) => {
          const part = products.find((p) => p.id === item.productId);
          if (!part) return item;
          const nextPrice = getUnitPrice(part, cust.tier, item.unitMode);
          return {
            ...item,
            unitPrice: nextPrice,
            originalUnitPrice: nextPrice,
            lineTotal: round2(nextPrice * item.qty),
          };
        })
      );
      if (cust.id !== 'cust-walkin') {
        notify(`Switched to ${cust.name} (${cust.tier} pricing applied).`, 'info');
      }
    },
    [customers, products, notify]
  );

  const handleAddProduct = useCallback(
    (part: SparePart, unitMode: 'single' | 'pack' = 'single') => {
      if (part.stockPieces <= 0) {
        notify(`${part.sku} is out of stock.`, 'warning');
        return;
      }
      const unitPrice = getUnitPrice(part, selectedCustomer.tier, unitMode);
      setCart((prev) => {
        const existingIdx = prev.findIndex(
          (i) => i.productId === part.id && i.unitMode === unitMode && i.batchNumber === part.batchNumber
        );
        if (existingIdx >= 0) {
          return prev.map((item, idx) =>
            idx === existingIdx
              ? {
                  ...item,
                  qty: item.qty + 1,
                  lineTotal: round2((item.qty + 1) * item.unitPrice),
                }
              : item
          );
        }
        return [
          ...prev,
          {
            productId: part.id,
            sku: part.sku,
            name: part.name,
            batchNumber: part.batchNumber,
            binLocation: part.binLocation,
            unitMode,
            unitLabel: part.unitLabel,
            packUnitLabel: part.packUnitLabel,
            packSize: part.packSize,
            qty: 1,
            unitPrice,
            originalUnitPrice: unitPrice,
            lineTotal: unitPrice,
            availableStockPieces: part.stockPieces,
            lowStockThreshold: part.lowStockThreshold,
            expiryDate: part.expiryDate,
          },
        ];
      });
    },
    [selectedCustomer.tier, notify]
  );

  const handleAddServiceToCart = useCallback(
    (svc: ServiceItem) => {
      const rate =
        selectedCustomer.tier === 'distributor'
          ? svc.distributorRate
          : selectedCustomer.tier === 'fleet'
            ? svc.fleetRate
            : selectedCustomer.tier === 'wholesale'
              ? svc.wholesaleRate
              : svc.retailRate;
      setCart((prev) => {
        const idx = prev.findIndex((i) => i.productId === svc.id);
        if (idx >= 0) {
          return prev.map((item, i) =>
            i === idx
              ? { ...item, qty: item.qty + 1, lineTotal: round2((item.qty + 1) * item.unitPrice) }
              : item
          );
        }
        return [
          ...prev,
          {
            productId: svc.id,
            sku: svc.code,
            name: `${svc.name} (Service)`,
            batchNumber: 'SERVICE',
            binLocation: 'BAY',
            unitMode: 'single',
            unitLabel: 'Job',
            packUnitLabel: 'Job',
            packSize: 1,
            qty: 1,
            unitPrice: rate,
            originalUnitPrice: rate,
            lineTotal: rate,
            availableStockPieces: 999,
            lowStockThreshold: 0,
            expiryDate: '',
          },
        ];
      });
      setActiveView('pos');
      notify(`Added service ${svc.code} to POS cart.`, 'success');
    },
    [selectedCustomer.tier, notify]
  );

  const handleUpdateQty = useCallback((index: number, qty: number) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((_, idx) => idx !== index));
      return;
    }
    setCart((prev) =>
      prev.map((item, idx) =>
        idx === index
          ? { ...item, qty, lineTotal: round2(qty * item.unitPrice) }
          : item
      )
    );
  }, []);

  const handleUpdateUnitPrice = useCallback((index: number, unitPrice: number) => {
    const safePrice = round2(Math.max(0, Math.min(50000000, Number.isFinite(unitPrice) ? unitPrice : 0)));
    setCart((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const part = products.find((p) => p.id === item.productId);
        const baseline =
          item.originalUnitPrice ??
          (part ? getUnitPrice(part, selectedCustomer.tier, item.unitMode) : item.unitPrice);
        return {
          ...item,
          unitPrice: safePrice,
          originalUnitPrice: baseline,
          lineTotal: round2(safePrice * item.qty),
        };
      })
    );
  }, [products, selectedCustomer.tier]);

  const handleToggleUnit = useCallback(
    (index: number) => {
      setCart((prev) =>
        prev.map((item, idx) => {
          if (idx !== index) return item;
          const nextMode = item.unitMode === 'single' ? 'pack' : 'single';
          const part = products.find((p) => p.id === item.productId);
          const nextPrice = part
            ? getUnitPrice(part, selectedCustomer.tier, nextMode)
            : nextMode === 'pack'
              ? round2(item.unitPrice * item.packSize)
              : round2(item.unitPrice / Math.max(1, item.packSize));
          return {
            ...item,
            unitMode: nextMode,
            unitPrice: nextPrice,
            originalUnitPrice: nextPrice,
            lineTotal: round2(nextPrice * item.qty),
          };
        })
      );
    },
    [products, selectedCustomer.tier]
  );

  const handleSelectBatch = useCallback((index: number, batchNumber: string) => {
    setCart((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, batchNumber } : item))
    );
  }, []);

  const handleRemoveItem = useCallback((index: number) => {
    setCart((prev) => prev.filter((_, idx) => idx !== index));
  }, []);

  const handleClearCart = useCallback(() => {
    if (cart.length === 0) return;
    if (!clearConfirmPending) {
      setClearConfirmPending(true);
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = window.setTimeout(() => setClearConfirmPending(false), 3000);
      return;
    }
    setCart([]);
    setDiscountValue(0);
    setClearConfirmPending(false);
    if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    notify('Cart cleared.', 'info');
    searchInputRef.current?.focus();
  }, [cart.length, clearConfirmPending, notify]);

  const openHoldDialog = useCallback(() => {
    if (cart.length === 0) return;
    setHoldLabel(`${selectedCustomer.name} · ${cart.length} item${cart.length === 1 ? '' : 's'}`);
    setHoldNote('');
    setHoldModalOpen(true);
  }, [cart.length, selectedCustomer.name]);

  const confirmHoldCart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    const held: HeldCart = {
      id: generateSafeId('held'),
      label: (holdLabel.trim() || `${selectedCustomer.name} Cart`).slice(0, 80),
      customerId: selectedCustomer.id,
      customerName: selectedCustomer.name.slice(0, 120),
      items: cart.slice(0, 50),
      discountMode,
      discountValue,
      taxMode,
      subtotal: taxBreakdown.subtotal,
      total: taxBreakdown.total,
      cashierName: (cashierName || 'Cashier').trim().slice(0, 80),
      note: holdNote.trim().slice(0, 200),
      heldAt: new Date().toISOString(),
    };
    setHeldCarts((prev) => [held, ...prev]);
    setCart([]);
    setDiscountValue(0);
    setHoldModalOpen(false);
    notify(`Cart held: ${held.label}`, 'success');
    logAudit('POS', 'Cart Held', `Held cart "${held.label}" (${formatGHS(held.total)}).`);
    await runCloudWrite('held cart', () => saveHeldCart(sharedStoreId, held));
    searchInputRef.current?.focus();
  };

  const handleRestoreHeldCart = async (held: HeldCart) => {
    setCart(held.items);
    setSelectedCustomerId(held.customerId);
    setDiscountMode(held.discountMode);
    setDiscountValue(held.discountValue);
    setTaxMode(held.taxMode);
    setHeldCarts((prev) => prev.filter((h) => h.id !== held.id));
    setHeldDrawerOpen(false);
    setActiveView('pos');
    notify(`Restored held cart: ${held.label}`, 'success');
    await runCloudWrite('held cart removal', () => removeHeldCart(sharedStoreId, held.id));
  };

  const handleDiscardHeldCart = async (heldId: string) => {
    setHeldCarts((prev) => prev.filter((h) => h.id !== heldId));
    notify('Held cart discarded.', 'info');
    await runCloudWrite('held cart discard', () => removeHeldCart(sharedStoreId, heldId));
  };

  const handleOpenCheckout = useCallback(() => {
    if (cart.length === 0) return;
    setCompletedSale(null);
    setCheckoutOpen(true);
  }, [cart.length]);

  const handleCompleteSale = async (payment: {
    paymentMethod: PaymentMethod;
    cashPaid: number;
    momoPaid: number;
    momoProvider: MomoProvider;
    momoRef: string;
    bankPaid: number;
    changeDue: number;
    amountPaid?: number;
    balanceDue?: number;
  }) => {
    if (cart.length === 0) return;
    setIsSubmittingSale(true);
    try {
      const createdAutoShift = !activeShift;
      const targetShift: Shift = activeShift ?? {
        id: generateSafeId('shift'),
        shiftCode: generateShiftCode(),
        cashierName,
        status: 'open',
        openingFloat: 0,
        cashSales: 0,
        momoSales: 0,
        telecelSales: 0,
        airtelTigoSales: 0,
        bankSales: 0,
        totalSales: 0,
        totalTax: 0,
        totalDiscount: 0,
        transactionCount: 0,
        countedCash: 0,
        expectedCash: 0,
        variance: 0,
        openedAt: new Date().toISOString(),
        closedAt: '',
      };
      const saleItems: SaleItem[] = cart.map((item) => {
        const part = products.find((p) => p.id === item.productId);
        const baseline =
          item.originalUnitPrice ??
          (part ? getUnitPrice(part, selectedCustomer.tier, item.unitMode) : undefined);
        const priceChanged =
          typeof baseline === 'number' && Math.abs(item.unitPrice - baseline) >= 0.005;
        return {
          productId: item.productId,
          sku: item.sku,
          name: item.name,
          batchNumber: item.batchNumber,
          unitMode: item.unitMode,
          unitName: item.unitMode === 'pack' ? item.packUnitLabel : item.unitLabel,
          packSize: item.packSize,
          qty: item.qty,
          piecesDeducted: getEffectivePieces(item),
          unitPrice: item.unitPrice,
          ...(priceChanged ? { originalUnitPrice: baseline } : {}),
          lineTotal: item.lineTotal,
        };
      });

      const newSale: Sale = {
        id: generateSafeId('sale'),
        invoiceNumber: generateInvoiceNumber(sales.length + 1),
        shiftId: targetShift.id,
        customerId: selectedCustomer.id,
        customerName:
          selectedCustomer.company && selectedCustomer.id !== 'cust-walkin'
            ? `${selectedCustomer.name} — ${selectedCustomer.company}`
            : selectedCustomer.name,
        customerTier: selectedCustomer.tier,
        cashierName,
        items: saleItems,
        subtotal: taxBreakdown.subtotal,
        discountAmount: taxBreakdown.discountAmount,
        taxMode,
        nhilAmount: taxBreakdown.nhilAmount,
        getfundAmount: taxBreakdown.getfundAmount,
        covidAmount: taxBreakdown.covidAmount,
        vatAmount: taxBreakdown.vatAmount,
        totalTax: taxBreakdown.totalTax,
        total: taxBreakdown.total,
        paymentMethod: payment.paymentMethod,
        cashPaid: payment.cashPaid,
        momoPaid: payment.momoPaid,
        momoProvider: payment.momoProvider,
        momoRef: payment.momoRef,
        bankPaid: payment.bankPaid,
        changeDue: payment.changeDue,
        amountPaid: payment.amountPaid ?? taxBreakdown.total,
        balanceDue: payment.balanceDue ?? 0,
        status: 'completed',
        recordedAt: new Date().toISOString(),
      };

      const netCash = round2(Math.max(0, payment.cashPaid - payment.changeDue));
      const addMtn = payment.momoProvider === 'MTN MoMo' ? payment.momoPaid : 0;
      const addTelecel = payment.momoProvider === 'Telecel Cash' ? payment.momoPaid : 0;
      const addAirtel = payment.momoProvider === 'AirtelTigo Money' ? payment.momoPaid : 0;

      const updatedShift: Shift = {
        ...targetShift,
        cashSales: round2(targetShift.cashSales + netCash),
        momoSales: round2(targetShift.momoSales + addMtn),
        telecelSales: round2(targetShift.telecelSales + addTelecel),
        airtelTigoSales: round2(targetShift.airtelTigoSales + addAirtel),
        bankSales: round2(targetShift.bankSales + payment.bankPaid),
        totalSales: round2(targetShift.totalSales + newSale.total),
        totalTax: round2(targetShift.totalTax + newSale.totalTax),
        totalDiscount: round2(targetShift.totalDiscount + newSale.discountAmount),
        transactionCount: targetShift.transactionCount + 1,
        expectedCash: round2(targetShift.expectedCash + netCash),
      };

      const deductionMap = new Map<string, number>();
      for (const item of saleItems) {
        if (item.batchNumber === 'SERVICE') continue;
        deductionMap.set(
          item.productId,
          (deductionMap.get(item.productId) ?? 0) + item.piecesDeducted
        );
      }

      const updatedProductStocks: Array<{ productId: string; newStockPieces: number }> = [];
      const nextProducts = products.map((p) => {
        const deduct = deductionMap.get(p.id);
        if (!deduct) return p;
        const newStock = Math.max(0, p.stockPieces - deduct);
        updatedProductStocks.push({ productId: p.id, newStockPieces: newStock });
        return { ...p, stockPieces: newStock };
      });

      setProducts(nextProducts);
      setSales((prev) => [newSale, ...prev]);
      setShifts((prev) =>
        createdAutoShift
          ? [updatedShift, ...prev]
          : prev.map((s) => (s.id === updatedShift.id ? updatedShift : s))
      );
      setCompletedSale(newSale);

      if (user) {
        const saved = await runCloudWrite('sale checkout', async () => {
          await completeSaleAtomic(sharedStoreId, newSale, updatedShift, updatedProductStocks);
        });
        if (saved) {
          notify(`Sale completed · ${newSale.invoiceNumber}`, 'success');
        }
      } else {
        notify(`Sale completed locally · ${newSale.invoiceNumber}`, 'success');
      }
      const overriddenItems = saleItems.filter(
        (it) =>
          typeof it.originalUnitPrice === 'number' &&
          Math.abs(it.unitPrice - it.originalUnitPrice) >= 0.005
      );
      logAudit(
        'POS',
        overriddenItems.length > 0 ? 'Sale Completed (Price Changed)' : 'Sale Completed',
        overriddenItems.length > 0
          ? `Invoice ${newSale.invoiceNumber} (${formatGHS(newSale.total)}) with price changes: ${overriddenItems
              .map(
                (it) =>
                  `${it.sku} ${formatGHS(it.originalUnitPrice!, false)}->${formatGHS(it.unitPrice, false)}`
              )
              .join(', ')}.`
          : `Invoice ${newSale.invoiceNumber} settled via ${newSale.paymentMethod.toUpperCase()} (${formatGHS(newSale.total)}).`,
        overriddenItems.length > 0 ? 'warning' : 'info'
      );
    } finally {
      setIsSubmittingSale(false);
    }
  };

  const handleStartNewSale = () => {
    setCheckoutOpen(false);
    setCompletedSale(null);
    setCart([]);
    setDiscountValue(0);
    setSelectedCustomerId(customers[0]?.id ?? 'cust-walkin');
    window.setTimeout(() => searchInputRef.current?.focus(), 60);
  };

  // Global keyboard shortcuts (F2 Hold, F4 Discount, F8 Checkout, Esc Clear)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (checkoutOpen || holdModalOpen || reprintSale || heldDrawerOpen) {
        if (e.key === 'Escape') {
          if (holdModalOpen) setHoldModalOpen(false);
          else if (reprintSale) setReprintSale(null);
          else if (heldDrawerOpen) setHeldDrawerOpen(false);
          else if (checkoutOpen && !completedSale) setCheckoutOpen(false);
        }
        return;
      }

      if (activeView !== 'pos') return;

      if (e.key === 'F2') {
        e.preventDefault();
        openHoldDialog();
      } else if (e.key === 'F4') {
        e.preventDefault();
        discountInputRef.current?.focus();
        discountInputRef.current?.select();
      } else if (e.key === 'F8') {
        e.preventDefault();
        handleOpenCheckout();
      } else if (e.key === 'Escape') {
        if (cart.length > 0) {
          e.preventDefault();
          handleClearCart();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeView,
    cart.length,
    checkoutOpen,
    completedSale,
    heldDrawerOpen,
    holdModalOpen,
    reprintSale,
    openHoldDialog,
    handleOpenCheckout,
    handleClearCart,
  ]);

  // Inventory & Back Office handlers
  const handleSaveProduct = async (product: SparePart, isNew: boolean) => {
    const previous = isNew ? undefined : products.find((p) => p.id === product.id);
    setProducts((prev) =>
      isNew ? [product, ...prev] : prev.map((p) => (p.id === product.id ? product : p))
    );
    const shortName = product.name.slice(0, 100);
    const stockNote =
      previous && previous.stockPieces !== product.stockPieces
        ? `Stock: ${previous.stockPieces} -> ${product.stockPieces} ${product.unitLabel}s, Batch ${product.batchNumber}`
        : `Stock: ${product.stockPieces} ${product.unitLabel}s, Batch ${product.batchNumber}`;
    logAudit(
      'Inventory',
      isNew ? 'Part Created' : 'Part Updated',
      `${product.sku} — ${shortName} (${stockNote}).`
    );
    notify(isNew ? `Added ${product.sku}.` : `Updated ${product.sku}.`, 'success');
    await runCloudWrite('spare part', () => upsertProduct(sharedStoreId, product, isNew));
  };

  const handleQuickRestock = async (productId: string, addPieces: number, newBatch?: string) => {
    const target = products.find((p) => p.id === productId);
    if (!target) return;
    const updated: SparePart = {
      ...target,
      stockPieces: target.stockPieces + addPieces,
      batchNumber: newBatch ?? target.batchNumber,
    };
    setProducts((prev) => prev.map((p) => (p.id === productId ? updated : p)));
    const shortName = target.name.slice(0, 100);
    logAudit(
      'Inventory',
      'Batch Restocked',
      `Added +${addPieces} ${target.unitLabel}s to ${target.sku} — ${shortName} (Batch ${updated.batchNumber}, ${target.stockPieces} -> ${updated.stockPieces}).`
    );
    notify(`Restocked ${target.sku} (+${addPieces} ${target.unitLabel}s).`, 'success');
    await runCloudWrite('stock restock', () => upsertProduct(sharedStoreId, updated, false));
  };

  const handleDeleteProduct = async (productId: string): Promise<boolean> => {
    if (activeStaff?.role !== 'Admin') {
      notify('Only Admin accounts can delete products from inventory.', 'error', {
        title: 'Admin Required',
      });
      return false;
    }
    const target = products.find((p) => p.id === productId);
    if (!target) return false;

    if (user) {
      try {
        await deleteProductInFirestore(sharedStoreId, productId);
      } catch (err) {
        const category = classifyDatabaseError(err);
        console.error('Firestore write failed (delete product):', category, err);
        if (category === 'permission-denied') {
          notify(
            'Permanent product deletion from Firebase requires the Admin account (2026appmail@gmail.com).',
            'error',
            { title: 'Admin Permission Required', durationMs: 7000 }
          );
        } else if (category === 'quota-exceeded') {
          notify(
            'Firestore daily quota reached — product was not deleted.',
            'warning',
            { title: 'Database Quota Reached' }
          );
        } else {
          notify(
            'Could not delete product from Firebase right now. Please check your connection and retry.',
            'error',
            { title: 'Delete Failed' }
          );
        }
        return false;
      }
    }

    setProducts((prev) => prev.filter((p) => p.id !== productId));
    setCart((prev) => prev.filter((item) => item.productId !== productId));
    logAudit(
      'Inventory',
      'Part Deleted',
      `Permanently deleted ${target.sku} — ${target.name} (Stock was ${target.stockPieces} ${target.unitLabel}s).`,
      'critical'
    );
    notify(`Permanently deleted ${target.sku} from inventory.`, 'info');
    return true;
  };

  const handleImportProducts = async (
    imported: SparePart[]
  ): Promise<{ created: number; updated: number } | null> => {
    if (activeStaff?.role !== 'Admin') {
      notify('Only Admin accounts can import Excel files into inventory.', 'error', {
        title: 'Admin Required',
      });
      return null;
    }
    if (imported.length === 0) return { created: 0, updated: 0 };

    const existingIds = new Set(products.map((p) => p.id));
    let createdCount = 0;
    let updatedCount = 0;
    const byId = new Map<string, SparePart>();
    for (const item of imported) {
      if (existingIds.has(item.id)) updatedCount += 1;
      else createdCount += 1;
      byId.set(item.id, item);
    }

    if (user) {
      try {
        const res = await bulkImportProductsInFirestore(sharedStoreId, imported);
        createdCount = res.createdCount;
        updatedCount = res.updatedCount;
      } catch (err) {
        const category = classifyDatabaseError(err);
        console.error('Firestore write failed (bulk product import):', category, err);
        if (category === 'permission-denied') {
          notify(
            'Bulk inventory import to Firebase was blocked — verify Admin permissions.',
            'error',
            { title: 'Permission Denied', durationMs: 7000 }
          );
        } else if (category === 'quota-exceeded') {
          notify(
            'Firestore daily quota reached — products were not imported.',
            'warning',
            { title: 'Database Quota Reached' }
          );
        } else {
          notify(
            'Could not import inventory to Firebase right now. Please check your connection and retry.',
            'error',
            { title: 'Import Failed' }
          );
        }
        return null;
      }
    }

    setProducts((prev) => {
      const updated = prev.map((p) => byId.get(p.id) ?? p);
      const prevIds = new Set(prev.map((p) => p.id));
      const added = imported.filter((item) => !prevIds.has(item.id));
      return [...added, ...updated];
    });

    logAudit(
      'Inventory',
      'Excel Import',
      `Imported ${imported.length} spare part(s) from Excel (${createdCount} created, ${updatedCount} updated).`
    );
    notify(
      `Imported ${imported.length} part${imported.length === 1 ? '' : 's'} (${createdCount} new, ${updatedCount} updated)${user ? ' and synced to cloud.' : ' locally.'}`,
      'success'
    );
    return { created: createdCount, updated: updatedCount };
  };

  const handleSaveCustomer = async (customer: Customer, isNew: boolean) => {
    setCustomers((prev) =>
      isNew ? [...prev, customer] : prev.map((c) => (c.id === customer.id ? customer : c))
    );
    logAudit(
      'Customers',
      isNew ? 'Customer Added' : 'Customer Updated',
      `${customer.name} (${customer.tier} tier).`
    );
    notify(isNew ? `Added customer ${customer.name}.` : `Updated ${customer.name}.`, 'success');
    await runCloudWrite('customer', () => upsertCustomer(sharedStoreId, customer, isNew));
  };

  const handleAddCustomerTransaction = async (tx: CustomerTransaction) => {
    setCustomerTransactions((prev) => [tx, ...prev]);
    logAudit(
      'Customers',
      tx.type === 'debt_recovery' ? 'Debt Recovery Recorded' : 'Deposit Recorded',
      `${tx.refNumber} — ${tx.customerName}: ${formatGHS(tx.amount)} via ${tx.paymentMethod.toUpperCase()}.`
    );
    notify(
      tx.type === 'debt_recovery'
        ? `Recorded debt recovery ${tx.refNumber} (${formatGHS(tx.amount)}).`
        : `Recorded deposit ${tx.refNumber} (${formatGHS(tx.amount)}).`,
      'success'
    );
    await runCloudWrite('customer payment', () =>
      saveCustomerTransactionInFirestore(sharedStoreId, tx)
    );
  };

  const handleStartSaleForCustomer = (customerId: string) => {
    handleSelectCustomer(customerId);
    setActiveView('pos');
  };

  const handleSaveSettings = async (nextSettings: StoreSettings) => {
    setSettings(nextSettings);
    setTaxMode(nextSettings.taxMode);
    logAudit(
      'Settings',
      'Settings Updated',
      `Updated tax/branch settings (NHIL ${nextSettings.nhilRate}%, VAT ${nextSettings.vatRate}%).`
    );
    notify('Store & tax configuration saved.', 'success');
    await runCloudWrite('store settings', () => saveStoreSettings(sharedStoreId, nextSettings));
  };

  const handleVoidSale = async (saleId: string) => {
    const target = sales.find((s) => s.id === saleId);
    setSales((prev) => prev.map((s) => (s.id === saleId ? { ...s, status: 'voided' } : s)));
    logAudit(
      'POS',
      'Invoice Voided',
      `Voided invoice ${target?.invoiceNumber ?? saleId}.`,
      'critical'
    );
    notify('Invoice marked as voided.', 'info');
    await runCloudWrite('void sale', () => voidSaleInFirestore(sharedStoreId, saleId));
  };

  const handleCloseShift = async (shiftId: string, countedCash: number) => {
    const target = shifts.find((s) => s.id === shiftId);
    if (!target) return;
    const closed: Shift = {
      ...target,
      status: 'closed',
      countedCash: round2(countedCash),
      variance: round2(countedCash - target.expectedCash),
      closedAt: new Date().toISOString(),
    };
    setShifts((prev) => prev.map((s) => (s.id === shiftId ? closed : s)));
    logAudit(
      'Shift',
      'Shift Closed',
      `${closed.shiftCode} closed. Counted: ${formatGHS(closed.countedCash)} (Variance: ${formatGHS(closed.variance)}).`,
      Math.abs(closed.variance) > 0.01 ? 'warning' : 'info'
    );
    notify(`Shift ${closed.shiftCode} closed.`, 'success');
    await runCloudWrite('shift close', () => closeShiftInFirestore(sharedStoreId, closed));
  };

  const handleOpenNewShift = async (openingFloat: number) => {
    const newShift: Shift = {
      id: generateSafeId('shift'),
      shiftCode: generateShiftCode(),
      cashierName,
      status: 'open',
      openingFloat: round2(openingFloat),
      cashSales: 0,
      momoSales: 0,
      telecelSales: 0,
      airtelTigoSales: 0,
      bankSales: 0,
      totalSales: 0,
      totalTax: 0,
      totalDiscount: 0,
      transactionCount: 0,
      countedCash: 0,
      expectedCash: round2(openingFloat),
      variance: 0,
      openedAt: new Date().toISOString(),
      closedAt: '',
    };
    setShifts((prev) => [newShift, ...prev]);
    logAudit('Shift', 'Shift Opened', `${newShift.shiftCode} opened with ${formatGHS(openingFloat)} float.`);
    notify(`Opened shift ${newShift.shiftCode}.`, 'success');
    await runCloudWrite('new shift', () => createShiftInFirestore(sharedStoreId, newShift));
  };

  // Quotations handlers
  const handleCreateQuotation = async (quote: Quotation) => {
    setQuotations((prev) => [quote, ...prev]);
    logAudit('Quotations', 'Quotation Created', `${quote.quoteNumber} for ${quote.customerName} (${formatGHS(quote.total)}).`);
    notify(`Created quotation ${quote.quoteNumber}.`, 'success');
    await runCloudWrite('quotation', () => saveQuotationInFirestore(sharedStoreId, quote, true));
  };

  const handleUpdateQuoteStatus = async (id: string, status: QuotationStatus) => {
    const target = quotations.find((q) => q.id === id);
    if (!target) return;
    const updated: Quotation = { ...target, status };
    setQuotations((prev) => prev.map((q) => (q.id === id ? updated : q)));
    logAudit('Quotations', 'Status Updated', `${target.quoteNumber} changed to ${status.toUpperCase()}.`);
    await runCloudWrite('quotation status', () =>
      saveQuotationInFirestore(sharedStoreId, updated, false)
    );
  };

  const handleDeleteQuotation = async (id: string) => {
    const target = quotations.find((q) => q.id === id);
    setQuotations((prev) => prev.filter((q) => q.id !== id));
    logAudit('Quotations', 'Quotation Deleted', `Deleted ${target?.quoteNumber ?? id}.`, 'warning');
    notify('Quotation removed.', 'info');
    await runCloudWrite('quotation archive', () => deleteQuotationInFirestore(sharedStoreId, id));
  };

  const handleConvertQuoteToPos = async (quote: Quotation) => {
    const nextCart: CartItem[] = quote.items.map((it) => {
      const part = products.find((p) => p.id === it.productId);
      return {
        productId: it.productId,
        sku: it.sku,
        name: it.name,
        batchNumber: it.batchNumber,
        binLocation: part?.binLocation ?? 'A-01',
        unitMode: it.unitMode,
        unitLabel: it.unitLabel,
        packUnitLabel: it.packUnitLabel,
        packSize: it.packSize,
        qty: it.qty,
        unitPrice: it.unitPrice,
        originalUnitPrice: part ? getUnitPrice(part, quote.customerTier, it.unitMode) : it.unitPrice,
        lineTotal: it.lineTotal,
        availableStockPieces: part?.stockPieces ?? 0,
        lowStockThreshold: part?.lowStockThreshold ?? 5,
        expiryDate: part?.expiryDate ?? '',
      };
    });
    setCart(nextCart);
    setSelectedCustomerId(quote.customerId);
    setTaxMode(quote.taxMode);
    await handleUpdateQuoteStatus(quote.id, 'converted');
    setActiveView('pos');
    notify(`Loaded ${quote.quoteNumber} into POS Billing cart.`, 'success');
  };

  // Expenses handlers
  const handleAddExpense = async (entry: ExpenseEntry) => {
    setExpenses((prev) => [entry, ...prev]);
    logAudit(
      'Expenses',
      entry.type === 'cash-in' ? 'Cash-In Recorded' : entry.type === 'cash-out' ? 'Cash-Out Recorded' : 'Expense Logged',
      `${entry.refNumber} ${entry.category}: ${formatGHS(entry.amount)} (${entry.paymentSource}).`
    );
    notify(`Saved ${entry.refNumber}.`, 'success');
    await runCloudWrite('expense entry', () => saveExpenseInFirestore(sharedStoreId, entry));
  };

  const handleApproveExpense = async (id: string) => {
    const target = expenses.find((e) => e.id === id);
    setExpenses((prev) => prev.map((e) => (e.id === id ? { ...e, status: 'approved' } : e)));
    logAudit('Expenses', 'Expense Approved', `Approved ${target?.refNumber ?? id} (${formatGHS(target?.amount ?? 0)}).`);
    notify('Entry approved.', 'success');
    await runCloudWrite('expense approval', () =>
      updateExpenseStatusInFirestore(sharedStoreId, id, 'approved')
    );
  };

  const handleDeleteExpense = async (id: string) => {
    const target = expenses.find((e) => e.id === id);
    setExpenses((prev) => prev.filter((e) => e.id !== id));
    logAudit('Expenses', 'Entry Deleted', `Removed ${target?.refNumber ?? id}.`, 'warning');
    notify('Entry deleted.', 'info');
    await runCloudWrite('expense archive', () => deleteExpenseInFirestore(sharedStoreId, id));
  };

  // Services handlers
  const handleSaveService = async (service: ServiceItem, isNew: boolean) => {
    setServices((prev) =>
      isNew ? [...prev, service] : prev.map((s) => (s.id === service.id ? service : s))
    );
    logAudit('Services', isNew ? 'Service Added' : 'Service Updated', `${service.code} — ${service.name}.`);
    notify(isNew ? `Added ${service.code}.` : `Updated ${service.code}.`, 'success');
    await runCloudWrite('service item', () =>
      upsertServiceInFirestore(sharedStoreId, service, isNew)
    );
  };

  // Staff handlers
  const handleSaveStaff = async (
    member: StaffMember,
    isNew: boolean,
    loginPassword?: string
  ) => {
    setStaff((prev) =>
      isNew ? [...prev, member] : prev.map((m) => (m.id === member.id ? member : m))
    );
    logAudit('Staff', isNew ? 'Staff Added' : 'Staff Updated', `${member.fullName} (${member.role}, ${member.status}).`);
    notify(isNew ? `Added ${member.fullName}.` : `Updated ${member.fullName}.`, 'success');
    await runCloudWrite('staff account', () =>
      upsertStaffInFirestore(sharedStoreId, member, isNew)
    );

    if (loginPassword && loginPassword.length >= 6) {
      const authRes = await provisionStaffAuthAccount(
        member.email,
        loginPassword,
        member.fullName
      );
      if (authRes.status === 'created') {
        notify(authRes.message, 'success', { durationMs: 7000 });
      } else if (authRes.status === 'already-exists') {
        notify(authRes.message, 'info', { durationMs: 7000 });
      } else {
        notify(authRes.message, 'warning', {
          title: 'Browser Login Setup Needed',
          durationMs: 9000,
        });
      }
    }
  };

  const handleSendStaffPasswordReset = async (email: string) => {
    const clean = email.trim();
    if (!clean.includes('@')) {
      notify('Staff account must have a valid email address first.', 'warning');
      return;
    }
    try {
      await sendStaffPasswordReset(clean);
      notify(`Password reset link sent to ${clean}.`, 'success');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/user-not-found') {
        notify(
          `No browser login exists yet for ${clean}. Enter a password below and save to create one.`,
          'warning',
          { durationMs: 7000 }
        );
      } else if (code === 'auth/operation-not-allowed') {
        notify(
          'Enable Email/Password in Firebase Console → Authentication → Sign-in method first.',
          'warning',
          { durationMs: 8000 }
        );
      } else {
        notify('Could not send password reset email right now.', 'error');
      }
    }
  };

  const handleChangeOwnPassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      await changeCurrentUserPassword(currentPassword, newPassword);
      logAudit(
        'Staff',
        'Password Changed',
        `${cashierName} updated their account login password.`
      );
      notify('Your login password has been updated.', 'success');
      return { ok: true };
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        return { ok: false, error: 'Current password is incorrect.' };
      }
      if (code === 'auth/weak-password') {
        return { ok: false, error: 'New password must be at least 6 characters.' };
      }
      if (code === 'auth/too-many-requests') {
        return {
          ok: false,
          error: 'Too many attempts. Please wait a minute and try again.',
        };
      }
      if (code === 'auth/requires-recent-login') {
        return {
          ok: false,
          error: 'Please sign out and sign back in, then try changing your password again.',
        };
      }
      if (code === 'auth/network-request-failed') {
        return {
          ok: false,
          error: 'Network error. Check your internet connection and try again.',
        };
      }
      if (code === 'auth/no-password-provider' || code === 'auth/no-current-user') {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to change password right now.',
        };
      }
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Could not update password right now.',
      };
    }
  };

  const handleRemoveStaff = async (staffId: string) => {
    const target = staff.find((m) => m.id === staffId);
    if (!target) return;
    setStaff((prev) => prev.filter((m) => m.id !== staffId));
    logAudit(
      'Staff',
      'Staff Removed',
      `Removed ${target.fullName} (${target.role}) from active staff roster.`,
      'warning'
    );
    notify(`Removed ${target.fullName}.`, 'info');
    await runCloudWrite('staff archive', () => archiveStaffInFirestore(sharedStoreId, staffId));
  };

  const handleTogglePermission = async (staffId: string, key: keyof StaffPermissions) => {
    const target = staff.find((m) => m.id === staffId);
    if (!target) return;
    const nextVal = !target.permissions[key];
    const updated: StaffMember = {
      ...target,
      permissions: { ...target.permissions, [key]: nextVal },
    };
    setStaff((prev) => prev.map((m) => (m.id === staffId ? updated : m)));
    logAudit(
      'Staff',
      'Permission Changed',
      `${nextVal ? 'Granted' : 'Revoked'} ${key} for ${target.fullName}.`,
      'warning'
    );
    await runCloudWrite('staff permission', () =>
      upsertStaffInFirestore(sharedStoreId, updated, false)
    );
  };

  const handleStaffLogin = (
    member: StaffMember,
    verifiedPin?: string,
    needsHashUpgrade?: boolean
  ) => {
    setActiveStaffId(member.id);
    saveActiveStaffSession(member.id);
    const lastActiveIso = new Date().toISOString();
    setStaff((prev) => {
      const exists = prev.some((m) => m.id === member.id);
      if (!exists) {
        return [...prev, { ...member, lastActive: lastActiveIso }];
      }
      return prev.map((m) =>
        m.id === member.id ? { ...m, lastActive: lastActiveIso } : m
      );
    });

    if (user) {
      void runCloudWrite('staff activity', () =>
        updateStaffLastActiveInFirestore(sharedStoreId, member.id, lastActiveIso)
      );
    }

    // Opportunistically upgrade legacy plaintext PIN to salted SHA-256 hash on verified sign-in
    if (needsHashUpgrade && verifiedPin) {
      void (async () => {
        const cred = await createPinCredential(verifiedPin);
        const upgraded: StaffMember = {
          ...member,
          pinHash: cred.pinHash,
          pinSalt: cred.pinSalt,
          pinCode: undefined,
          lastActive: lastActiveIso,
        };
        setStaff((prev) =>
          prev.map((m) => (m.id === member.id ? upgraded : m))
        );
        await runCloudWrite('staff PIN upgrade', () =>
          upsertStaffInFirestore(sharedStoreId, upgraded, false)
        );
      })();
    }

    setActiveView('dashboard');
    saveActiveViewPreference('dashboard');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '#dashboard');
    }
    notify(`Signed in as ${member.fullName} (${member.role}).`, 'success');
  };

  const handleSignOut = () => {
    setActiveStaffId(null);
    clearActiveStaffSession();
    clearActiveViewPreference();
    if (typeof window !== 'undefined' && window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    notify('Terminal locked. Select a staff account to sign in.', 'info');
  };

  const handleSaveCompanyProfile = async (nextProfile: ExtendedCompanyProfile) => {
    setCompanyProfile(nextProfile);
    saveLocalCompanyProfile(nextProfile);
    notify('Company profile saved.', 'success');
    await runCloudWrite('company profile', () =>
      saveCompanyProfileInFirestore(sharedStoreId, nextProfile)
    );
  };

  const handleResetCompanyProfile = (): ExtendedCompanyProfile => {
    clearLocalCompanyProfile();
    setCompanyProfile(DEFAULT_COMPANY_PROFILE);
    void runCloudWrite('company profile reset', () =>
      saveCompanyProfileInFirestore(sharedStoreId, DEFAULT_COMPANY_PROFILE)
    );
    return DEFAULT_COMPANY_PROFILE;
  };

  const handleConnectCloudSync = async (options?: { silentOnCancel?: boolean }) => {
    try {
      const signedInUser = await signInWithGoogle();
      notify(`Cloud sync connected as ${signedInUser.email ?? 'admin'}.`, 'success');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/unauthorized-domain') {
        const currentHost =
          typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        notify(
          `Add "${currentHost}" to Firebase Console → Authentication → Settings → Authorized domains, then try again.`,
          'error',
          {
            title: 'Domain Not Authorized',
            durationMs: 9000,
          }
        );
      } else if (code === 'auth/popup-blocked') {
        notify(
          options?.silentOnCancel
            ? 'Popup blocked — click Connect Sync in the top bar once to enable automatic cloud sync on this device.'
            : 'Sign-in popup was blocked by the browser. Allow popups for this site and click Connect Sync again.',
          'warning'
        );
      } else if (code !== 'auth/popup-closed-by-user' && !options?.silentOnCancel) {
        notify('Cloud sign-in was cancelled or unavailable.', 'warning');
      }
    }
  };

  const handleDisconnectCloudSync = async () => {
    await signOutUser();
    setTruncatedCollections([]);
    notify('Cloud sync disconnected. Continuing on durable local storage.', 'info');
  };

  const handleSeedCloudData = async () => {
    if (!user) return;
    setIsSyncing(true);
    try {
      await runCloudWrite('sample records', async () => {
        const res = await seedStoreInFirestore(sharedStoreId, cashierName);
        await syncFromCloud(sharedStoreId, cashierName);
        notify(
          `Added ${res.createdCount} missing sample record(s); preserved ${res.skippedCount} existing record(s).`,
          'success'
        );
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleManualCloudSync = async () => {
    if (!user) return;
    setIsSyncing(true);
    try {
      await runCloudWrite('manual cloud sync', async () => {
        const res = await syncWorkspaceToFirestore(
          sharedStoreId,
          latestLocalRef.current.workspace,
          latestLocalRef.current.companyProfile
        );
        setPendingLocalSync(false);
        await syncFromCloud(sharedStoreId, cashierName);
        notify(
          res.uploadedCount > 0 || res.profileSynced
            ? `Synced ${res.uploadedCount} missing record(s) to cloud database.`
            : 'All local records are already synced with the cloud database.',
          'success'
        );
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleExportCloudBackup = async () => {
    if (!user) return;
    const full = await exportFullStoreData(sharedStoreId);
    if (!full) {
      notify('No cloud store document found to export.', 'info');
      return;
    }
    const snapshot = buildBackupSnapshot(
      {
        settings: full.settings,
        companyProfile,
        products: full.products,
        customers: full.customers,
        heldCarts: full.heldCarts,
        shifts: full.shifts,
        sales: full.sales,
        quotations: full.quotations,
        expenses: full.expenses,
        services: full.services,
        staff: full.staff,
        auditLogs: full.auditLogs,
        customerTransactions: full.customerTransactions,
      },
      'firestore-full-export'
    );
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ais-pos-cloud-archive-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleApplyBackupRestore = (partialData: Partial<StoreBackupData>) => {
    const mergedResult = mergeBackupDataDeterministically(
      {
        settings,
        companyProfile,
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
      },
      partialData
    );

    setSettings(mergedResult.next.settings);
    setCompanyProfile(mergedResult.next.companyProfile);
    saveLocalCompanyProfile(mergedResult.next.companyProfile);
    setProducts(mergedResult.next.products);
    setCustomers(mergedResult.next.customers);
    setHeldCarts(mergedResult.next.heldCarts);
    setShifts(mergedResult.next.shifts);
    setSales(mergedResult.next.sales);
    setQuotations(mergedResult.next.quotations);
    setExpenses(mergedResult.next.expenses);
    setServices(mergedResult.next.services);
    setStaff(mergedResult.next.staff);
    setAuditLogs(mergedResult.next.auditLogs);
    setCustomerTransactions(mergedResult.next.customerTransactions);

    logAudit(
      'Settings',
      'Backup Merged',
      `Merged backup snapshot non-destructively (added ${mergedResult.addedTotal}, kept ${mergedResult.skippedTotal} existing records).`,
      'info'
    );

    if (user) {
      void runCloudWrite('backup restore sync', async () => {
        if (partialData.settings) {
          await saveStoreSettings(sharedStoreId, mergedResult.next.settings);
        }
        if (partialData.companyProfile) {
          await saveCompanyProfileInFirestore(
            sharedStoreId,
            mergedResult.next.companyProfile
          );
        }
        const res = await syncWorkspaceToFirestore(
          sharedStoreId,
          partialData,
          undefined
        );
        if (
          res.uploadedCount > 0 ||
          Boolean(partialData.settings) ||
          Boolean(partialData.companyProfile)
        ) {
          notify(
            `Uploaded ${res.uploadedCount} restored record(s) to Firestore.`,
            'success'
          );
        }
      });
    }
  };

  const handleWipeSystemClean = async () => {
    // Backup current workspace automatically before wiping records
    const snapshot = buildBackupSnapshot(
      {
        settings,
        companyProfile,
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
      },
      user ? 'firestore-full-export' : 'local-state'
    );
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ais-pos-pre-wipe-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);

    let cloudDeletedCount: number | null = null;
    if (user) {
      try {
        const res = await clearStoreInFirestore(sharedStoreId);
        cloudDeletedCount = res.deletedCount;
      } catch (err) {
        const category = classifyDatabaseError(err);
        if (category === 'permission-denied') {
          notify(
            'Clearing Firebase records requires the Admin account (2026appmail@gmail.com). Backup downloaded; cloud data was not modified.',
            'error',
            { title: 'Admin Required for Cloud Clear', durationMs: 9000 }
          );
          return;
        }
        notify(
          'Could not clear Firebase records right now. Backup downloaded; please check your connection and retry.',
          'error',
          { title: 'Cloud Clear Failed', durationMs: 8000 }
        );
        return;
      }
    }

    const adminToKeep =
      activeStaff && activeStaff.role === 'Admin'
        ? activeStaff
        : staff.find((m) => m.role === 'Admin') ?? CLEAN_ADMIN_STAFF;

    clearLocalWorkspace();
    setSettings((prev) => ({ ...prev, seeded: false }));
    setProducts([]);
    setCustomers([CLEAN_WALKIN_CUSTOMER]);
    setSelectedCustomerId(CLEAN_WALKIN_CUSTOMER.id);
    setHeldCarts([]);
    setShifts([]);
    setSales([]);
    setQuotations([]);
    setExpenses([]);
    setServices([]);
    setStaff([adminToKeep]);
    setAuditLogs([]);
    setCustomerTransactions([]);
    setCart([]);
    setDiscountValue(0);
    setPendingLocalSync(false);

    if (cloudDeletedCount !== null) {
      notify(
        `Backup downloaded. Cleared ${cloudDeletedCount} cloud record(s) from Firebase and reset local workspace.`,
        'success',
        { title: 'System Cleared', durationMs: 8000 }
      );
    } else {
      notify(
        'Backup downloaded and local workspace cleared. Connect Firebase Sync as Admin to also clear cloud records.',
        'warning',
        { title: 'Local Workspace Cleared', durationMs: 8000 }
      );
    }
  };

  if (!activeStaff) {
    return (
      <>
        <StaffLoginPage
          branchName={settings.branchName}
          sharedStoreId={sharedStoreId}
          cloudConnected={Boolean(user)}
          staff={staff}
          onLoginSuccess={handleStaffLogin}
          onNotify={notify}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <div className="h-[100dvh] flex flex-col overflow-hidden bg-[#F8F9FA]">
      <TopBar
        branchName={settings.branchName}
        cashierName={cashierName}
        activeShift={activeShift}
        heldCount={heldCarts.length}
        alertCount={lowStockCount}
        activeStaff={activeStaff}
        cloudConnected={Boolean(user)}
        authUserEmail={user?.email ?? null}
        authHasPasswordProvider={Boolean(
          user?.providerData?.some((p) => p.providerId === 'password')
        )}
        onChangePassword={handleChangeOwnPassword}
        onSendPasswordReset={handleSendStaffPasswordReset}
        onConnectCloudSync={() => void handleConnectCloudSync()}
        onOpenHeldCarts={() => setHeldDrawerOpen(true)}
        onOpenMobileNav={() => setMobileNavOpen(true)}
        onNavigate={(view) => {
          setActiveView(view);
          setMobileNavOpen(false);
        }}
        onSignOut={handleSignOut}
        onBrandSecretTrigger={openHiddenDeveloperConsole}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <ErpSidebar
          activeView={activeView}
          collapsed={sidebarCollapsed}
          mobileOpen={mobileNavOpen}
          lowStockCount={lowStockCount}
          openQuotesCount={openQuotesCount}
          allowedTabs={activeStaff?.role === 'Admin' ? undefined : activeStaff?.accessibleTabs}
          onSelectView={(view) => {
            setActiveView(view);
            setMobileNavOpen(false);
          }}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          onCloseMobile={() => setMobileNavOpen(false)}
        />

        <main className="flex-1 min-w-0 min-h-0 flex overflow-hidden">
          {activeView === 'dashboard' && (
            <DashboardView
              sales={sales}
              products={products}
              customers={customers}
              quotations={quotations}
              onViewReceipt={setReprintSale}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'pos' && (
            <PosBillingView
              products={products}
              customers={customers}
              selectedCustomer={selectedCustomer}
              cart={cart}
              discountMode={discountMode}
              discountValue={discountValue}
              taxMode={taxMode}
              settings={settings}
              searchInputRef={searchInputRef}
              discountInputRef={discountInputRef}
              onSelectCustomer={handleSelectCustomer}
              onAddProduct={handleAddProduct}
              onUpdateQty={handleUpdateQty}
              onUpdateUnitPrice={handleUpdateUnitPrice}
              onToggleUnit={handleToggleUnit}
              onSelectBatch={handleSelectBatch}
              onRemoveItem={handleRemoveItem}
              onChangeDiscountMode={setDiscountMode}
              onChangeDiscountValue={setDiscountValue}
              onChangeTaxMode={setTaxMode}
              onHoldCart={openHoldDialog}
              onOpenCheckout={handleOpenCheckout}
              onClearCart={handleClearCart}
              clearConfirmPending={clearConfirmPending}
            />
          )}

          {activeView === 'customers' && (
            <CustomersView
              customers={customers}
              sales={sales}
              quotations={quotations}
              customerTransactions={customerTransactions}
              cashierName={cashierName}
              onSaveCustomer={(c, isNew) => void handleSaveCustomer(c, isNew)}
              onAddCustomerTransaction={(tx) => void handleAddCustomerTransaction(tx)}
              onStartSaleForCustomer={handleStartSaleForCustomer}
              onViewReceipt={setReprintSale}
            />
          )}

          {activeView === 'quotations' && (
            <QuotationsView
              quotations={quotations}
              customers={customers}
              products={products}
              settings={settings}
              companyProfile={companyProfile}
              cashierName={cashierName}
              onCreateQuotation={(q) => void handleCreateQuotation(q)}
              onUpdateStatus={(id, status) => void handleUpdateQuoteStatus(id, status)}
              onDeleteQuotation={(id) => void handleDeleteQuotation(id)}
              onConvertToPos={(q) => void handleConvertQuoteToPos(q)}
            />
          )}

          {activeView === 'inventory' && (
            <InventoryView
              products={products}
              auditLogs={auditLogs}
              settings={settings}
              companyProfile={companyProfile}
              canDeleteProducts={activeStaff.role === 'Admin'}
              canImportProducts={activeStaff.role === 'Admin'}
              onSaveProduct={(p, isNew) => void handleSaveProduct(p, isNew)}
              onQuickRestock={(id, qty, batch) => void handleQuickRestock(id, qty, batch)}
              onDeleteProduct={handleDeleteProduct}
              onImportProducts={handleImportProducts}
              onNotify={notify}
            />
          )}

          {activeView === 'services' && (
            <ServicesPricingView
              services={services}
              onSaveService={(svc, isNew) => void handleSaveService(svc, isNew)}
              onAddServiceToCart={handleAddServiceToCart}
            />
          )}

          {activeView === 'expenses' && (
            <ExpensesCashView
              entries={expenses}
              sales={sales}
              customers={customers}
              shifts={shifts}
              activeShift={activeShift}
              branchName={settings.branchName}
              cashierName={cashierName}
              onAddEntry={(e) => void handleAddExpense(e)}
              onApproveEntry={(id) => void handleApproveExpense(id)}
              onDeleteEntry={(id) => void handleDeleteExpense(id)}
              onNavigate={setActiveView}
              onViewReceipt={setReprintSale}
              onCloseShift={(id, cash) => void handleCloseShift(id, cash)}
              onOpenNewShift={(flt) => void handleOpenNewShift(flt)}
            />
          )}

          {activeView === 'reports' && (
            <ReportsAnalyticsView
              sales={sales}
              products={products}
              expenses={expenses}
              quotations={quotations}
              customers={customers}
            />
          )}

          {activeView === 'shift-report' && (
            <DailyShiftReportView
              shifts={shifts}
              activeShift={activeShift}
              sales={sales}
              products={products}
              expenses={expenses}
              quotations={quotations}
              customerTransactions={customerTransactions}
              auditLogs={auditLogs}
              branchName={settings.branchName}
              onCloseShift={(id, cash) => void handleCloseShift(id, cash)}
              onOpenNewShift={(flt) => void handleOpenNewShift(flt)}
              onViewReceipt={setReprintSale}
              onNavigate={setActiveView}
            />
          )}

          {activeView === 'staff' && (
            <StaffPermissionsView
              staff={staff}
              currentStaffId={activeStaff?.id ?? null}
              onSaveStaff={(m, isNew, loginPassword) =>
                void handleSaveStaff(m, isNew, loginPassword)
              }
              onRemoveStaff={(id) => void handleRemoveStaff(id)}
              onTogglePermission={(id, key) => void handleTogglePermission(id, key)}
              onSendPasswordReset={handleSendStaffPasswordReset}
            />
          )}

          {activeView === 'audit' && <AuditTrailView entries={auditLogs} />}

          {activeView === 'admin' && (
            <AdminBackOfficeView
              products={products}
              customers={customers}
              sales={sales}
              settings={settings}
              isSignedIn={Boolean(user)}
              cloudUserEmail={user?.email ?? null}
              firebaseProjectId={firebaseConfig.projectId}
              firestoreDatabaseId={firebaseConfig.firestoreDatabaseId}
              truncatedCollections={truncatedCollections}
              companyProfile={companyProfile}
              backupData={{
                settings,
                companyProfile,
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
              }}
              onSaveSettings={(s) => void handleSaveSettings(s)}
              onSaveCompanyProfile={(p) => void handleSaveCompanyProfile(p)}
              onResetCompanyProfile={handleResetCompanyProfile}
              onUploadStoreLogo={(file) => uploadStoreLogo(sharedStoreId, file)}
              onRemoveStoreLogo={(storagePath) => removeStoredFile(storagePath)}
              onSaveCustomer={(c, isNew) => void handleSaveCustomer(c, isNew)}
              onVoidSale={(id) => void handleVoidSale(id)}
              onViewReceipt={setReprintSale}
              onQuickRestock={(id, qty) => void handleQuickRestock(id, qty)}
              onSeedCloudData={() => void handleSeedCloudData()}
              onExportCloudBackup={handleExportCloudBackup}
              onApplyBackupRestore={handleApplyBackupRestore}
              onConnectCloudSync={() => void handleConnectCloudSync()}
              onDisconnectCloudSync={() => void handleDisconnectCloudSync()}
              onSyncCloudNow={() => void handleManualCloudSync()}
              isSyncingCloud={isSyncing}
              onWipeSystemClean={handleWipeSystemClean}
              onGoToInventory={() => setActiveView('inventory')}
              onNavigate={setActiveView}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Compact Mobile Bottom Quick Navigation Bar (< md) */}
      <nav
        aria-label="Quick navigation"
        className="md:hidden shrink-0 bg-white border-t border-gray-200 grid grid-cols-5 items-center h-14 px-1 no-print"
      >
        {(
          [
            { id: 'dashboard', label: 'Overview', icon: LayoutGrid },
            { id: 'pos', label: 'POS', icon: ShoppingCart },
            { id: 'inventory', label: 'Stock', icon: PackageSearch },
            { id: 'expenses', label: 'Cash', icon: Wallet },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id)}
              className={`h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                active ? 'text-red-700' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <Icon className={`w-4.5 h-4.5 ${active ? 'text-red-600' : 'text-slate-500'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          className="h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
          aria-label="Open all modules menu"
        >
          <Menu className="w-4.5 h-4.5 text-slate-500" />
          <span>More</span>
        </button>
      </nav>

      {/* Hold Cart Modal */}
      {holdModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4 no-print">
          <form
            onSubmit={confirmHoldCart}
            className="bg-white border border-gray-200 rounded-md shadow-xl w-full max-w-sm overflow-hidden"
          >
            <div className="bg-white border-b border-gray-200 text-slate-900 px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Hold Current Cart [F2]</h2>
              <button
                type="button"
                onClick={() => setHoldModalOpen(false)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Reference Label</label>
                <input
                  autoFocus
                  required
                  value={holdLabel}
                  onChange={(e) => setHoldLabel(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Note (optional)</label>
                <input
                  value={holdNote}
                  onChange={(e) => setHoldNote(e.target.value)}
                  placeholder="e.g. Waiting for driver MoMo confirmation"
                  className="w-full px-3 py-2 border border-gray-300 rounded"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHoldModalOpen(false)}
                className="px-3 py-1.5 rounded border border-gray-300 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save to Held Carts
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Split-Payment & 80mm / A4 Receipt Checkout Modal */}
      <CheckoutModal
        open={checkoutOpen}
        taxBreakdown={taxBreakdown}
        customerName={selectedCustomer.name}
        allowCredit={selectedCustomer.id !== 'cust-walkin'}
        settings={settings}
        companyProfile={companyProfile}
        completedSale={completedSale}
        isSubmitting={isSubmittingSale}
        onClose={() => setCheckoutOpen(false)}
        onCompleteSale={(payload) => void handleCompleteSale(payload)}
        onStartNewSale={handleStartNewSale}
      />

      {/* Held Carts Slide-Over Drawer */}
      <HeldCartsDrawer
        open={heldDrawerOpen}
        heldCarts={heldCarts}
        onClose={() => setHeldDrawerOpen(false)}
        onRestore={(h) => void handleRestoreHeldCart(h)}
        onDiscard={(id) => void handleDiscardHeldCart(id)}
      />

      {/* Receipt Reprint Modal (80mm Thermal or A4) */}
      {reprintSale && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-2.5 sm:p-4">
          <div
            className={`bg-white border border-gray-200 rounded-md shadow-xl w-full overflow-hidden flex flex-col max-h-[94dvh] ${
              reprintFormat === 'a4' ? 'max-w-[860px]' : 'max-w-[440px]'
            }`}
          >
            <div className="bg-white border-b border-gray-200 text-slate-900 px-4 py-3 flex items-center justify-between no-print shrink-0">
              <h2 className="text-sm font-semibold truncate">
                Receipt Preview · {reprintSale.invoiceNumber}
              </h2>
              <button
                type="button"
                onClick={() => setReprintSale(null)}
                className="text-slate-500 hover:text-slate-900 p-1 cursor-pointer"
                aria-label="Close receipt preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-4 py-2 bg-gray-50 border-b border-gray-200 flex items-center justify-between gap-2 no-print shrink-0">
              <span className="text-[11px] font-semibold text-slate-600">Paper Format</span>
              <div className="inline-flex rounded border border-gray-300 bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setReprintFormat('80mm');
                    savePreferredReceiptFormat('80mm');
                  }}
                  className={`px-3 py-1 text-xs font-semibold cursor-pointer ${
                    reprintFormat === '80mm'
                      ? 'bg-red-600 text-white'
                      : 'text-slate-700 hover:bg-gray-50'
                  }`}
                >
                  80mm
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReprintFormat('a4');
                    savePreferredReceiptFormat('a4');
                  }}
                  className={`px-3 py-1 text-xs font-semibold border-l border-gray-300 cursor-pointer ${
                    reprintFormat === 'a4'
                      ? 'bg-red-600 text-white'
                      : 'text-slate-700 hover:bg-gray-50'
                  }`}
                >
                  A4
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto bg-[#F3F4F6] p-3 sm:p-4">
              {reprintFormat === 'a4' ? (
                <A4Receipt
                  sale={reprintSale}
                  settings={settings}
                  companyProfile={companyProfile}
                />
              ) : (
                <ThermalReceipt
                  sale={reprintSale}
                  settings={settings}
                  companyProfile={companyProfile}
                />
              )}
            </div>
            <div className="px-4 py-3 bg-white border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 no-print shrink-0">
              <button
                type="button"
                onClick={() => setReprintSale(null)}
                className="px-4 py-2 rounded border border-gray-300 text-xs font-medium text-slate-700 hover:bg-gray-50 cursor-pointer"
              >
                Close
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setReprintFormat('80mm');
                    triggerReceiptPrint('80mm');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded text-xs font-semibold cursor-pointer ${
                    reprintFormat === '80mm'
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-white border border-gray-300 hover:bg-gray-50 text-slate-800'
                  }`}
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print 80mm
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReprintFormat('a4');
                    triggerReceiptPrint('a4');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded text-xs font-semibold cursor-pointer ${
                    reprintFormat === 'a4'
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-white border border-gray-300 hover:bg-gray-50 text-slate-800'
                  }`}
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print A4
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Hidden Developer Console (Admin-only via Ctrl+Shift+D, #dev-console, or 7x AIS mark click) */}
      <DeveloperConsoleModal
        open={devConsoleOpen && activeStaff.role === 'Admin'}
        onClose={() => {
          setDevConsoleOpen(false);
          if (
            typeof window !== 'undefined' &&
            (window.location.hash === '#dev-console' || window.location.hash === '#developer')
          ) {
            window.history.replaceState(null, '', `#${activeView}`);
          }
        }}
        backupData={{
          settings,
          companyProfile,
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
        }}
        isSyncingCloud={isSyncing}
        onConnectCloudSync={() => void handleConnectCloudSync()}
        onDisconnectCloudSync={() => void handleDisconnectCloudSync()}
        onSyncCloudNow={() => void handleManualCloudSync()}
        onExportCloudBackup={handleExportCloudBackup}
        onApplyBackupRestore={handleApplyBackupRestore}
        onSeedCloudData={() => void handleSeedCloudData()}
        onClearLocalCacheOnly={() => {
          clearLocalWorkspace();
          clearLocalCompanyProfile();
          notify('Browser cache cleared. Cloud records in Firestore remain intact.', 'info');
        }}
        onNotify={notify}
      />

      {/* Stacked toast notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CloudSyncProvider>
        <PosApp />
      </CloudSyncProvider>
    </ErrorBoundary>
  );
}
