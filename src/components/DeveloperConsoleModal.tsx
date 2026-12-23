import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  GitBranch,
  HardDrive,
  Play,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { APP_CONFIG } from '../config/app.config';
import { useCloudSyncContext } from '../context/CloudSyncContext';
import {
  buildBackupSnapshot,
  parseAndValidateBackup,
  type ParsedBackupResult,
} from '../lib/backup';
import {
  ACTIVE_STAFF_STORAGE_KEY,
  ACTIVE_VIEW_STORAGE_KEY,
  LOCAL_WORKSPACE_KEY,
  PROFILE_STORAGE_KEY,
} from '../lib/localStore';
import {
  executePendingStoreMigrations,
  fetchMigrationStatus,
  fetchStoreCollectionCounts,
  fetchStoreCollectionPage,
  fetchStoreRecordById,
  loadCompanyProfileFromFirestore,
  loadStoreSettings,
  probeFirestoreConnection,
  type DatabaseErrorCategory,
  type MigrationDefinition,
  type MigrationLedgerRecord,
  type StoreCollectionKey,
} from '../lib/storeService';
import { MIGRATION_REGISTRY } from '../migrations/registry';
import type { StoreBackupData } from '../types/pos';
import type { NotifyFn } from './ToastContainer';

interface DeveloperConsoleModalProps {
  open: boolean;
  onClose: () => void;
  backupData: StoreBackupData;
  isSyncingCloud: boolean;
  onConnectCloudSync: () => void;
  onDisconnectCloudSync: () => void;
  onSyncCloudNow: () => void;
  onExportCloudBackup: () => Promise<void>;
  onApplyBackupRestore: (data: Partial<StoreBackupData>) => void;
  onSeedCloudData: () => void;
  onClearLocalCacheOnly: () => void;
  onNotify: NotifyFn;
}

type DevTab = 'overview' | 'explorer' | 'migrations' | 'storage';

const COLLECTION_OPTIONS: Array<{ key: StoreCollectionKey; label: string }> = [
  { key: 'products', label: 'products' },
  { key: 'customers', label: 'customers' },
  { key: 'sales', label: 'sales' },
  { key: 'shifts', label: 'shifts' },
  { key: 'quotations', label: 'quotations' },
  { key: 'expenses', label: 'expenses' },
  { key: 'services', label: 'services' },
  { key: 'staff', label: 'staff' },
  { key: 'heldCarts', label: 'heldCarts' },
  { key: 'auditLogs', label: 'auditLogs' },
  { key: 'customerTransactions', label: 'customerTransactions' },
];

type ExplorerTarget =
  | StoreCollectionKey
  | 'doc:settings'
  | 'doc:config/profile'
  | 'doc:config/migrations';

const LOCAL_KEYS = [
  LOCAL_WORKSPACE_KEY,
  PROFILE_STORAGE_KEY,
  ACTIVE_STAFF_STORAGE_KEY,
  ACTIVE_VIEW_STORAGE_KEY,
];

function redactSensitiveFields(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveFields(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'pinHash' || k === 'pinSalt' || k === 'pinCode') {
        out[k] = '[redacted]';
      } else {
        out[k] = redactSensitiveFields(v);
      }
    }
    return out;
  }
  return value;
}

function measureLocalStorageBytes(): Array<{ key: string; bytes: number; present: boolean }> {
  if (typeof window === 'undefined' || !window.localStorage) {
    return LOCAL_KEYS.map((key) => ({ key, bytes: 0, present: false }));
  }
  return LOCAL_KEYS.map((key) => {
    const raw = window.localStorage.getItem(key);
    return {
      key,
      bytes: raw ? new Blob([raw]).size : 0,
      present: raw !== null,
    };
  });
}

export function DeveloperConsoleModal({
  open,
  onClose,
  backupData,
  isSyncingCloud,
  onConnectCloudSync,
  onDisconnectCloudSync,
  onSyncCloudNow,
  onExportCloudBackup,
  onApplyBackupRestore,
  onSeedCloudData,
  onClearLocalCacheOnly,
  onNotify,
}: DeveloperConsoleModalProps) {
  const {
    user,
    authReady,
    isOnline,
    sharedStoreId,
    projectId,
    databaseId,
    configSource,
  } = useCloudSyncContext();

  const [tab, setTab] = useState<DevTab>('overview');

  // Overview / probe state
  const [probeState, setProbeState] = useState<{
    running: boolean;
    connected?: boolean;
    latencyMs?: number;
    category?: DatabaseErrorCategory;
    checkedAt?: string;
  }>({ running: false });

  // Explorer state
  const [explorerTarget, setExplorerTarget] = useState<ExplorerTarget>('products');
  const [pageSize, setPageSize] = useState<number>(25);
  const [lookupId, setLookupId] = useState('');
  const [filterText, setFilterText] = useState('');
  const [explorerLoading, setExplorerLoading] = useState(false);
  const [explorerError, setExplorerError] = useState<string | null>(null);
  const [explorerDocs, setExplorerDocs] = useState<Array<Record<string, unknown>>>([]);
  const [lastDocId, setLastDocId] = useState<string | null>(null);
  const [hasMoreDocs, setHasMoreDocs] = useState(false);
  const [selectedDocIndex, setSelectedDocIndex] = useState<number>(0);
  const [serverCounts, setServerCounts] = useState<Record<StoreCollectionKey, number> | null>(null);
  const [countsLoading, setCountsLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Migrations state
  const [migrationLoading, setMigrationLoading] = useState(false);
  const [migrationRunning, setMigrationRunning] = useState(false);
  const [migrationLedger, setMigrationLedger] = useState<MigrationLedgerRecord | null>(null);
  const [pendingMigrations, setPendingMigrations] = useState<MigrationDefinition[]>([]);
  const [appliedVersions, setAppliedVersions] = useState<string[]>([]);
  const [migrationError, setMigrationError] = useState<string | null>(null);

  // Backup & cache state
  const [exportingCloud, setExportingCloud] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<ParsedBackupResult | null>(null);
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [storageMetrics, setStorageMetrics] = useState(() => measureLocalStorageBytes());
  const restoreFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setStorageMetrics(measureLocalStorageBytes());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleRunProbe = useCallback(async () => {
    setProbeState({ running: true });
    try {
      const res = await probeFirestoreConnection();
      setProbeState({
        running: false,
        connected: res.connected,
        latencyMs: res.latencyMs,
        category: res.category,
        checkedAt: new Date().toLocaleTimeString(),
      });
    } catch {
      setProbeState({
        running: false,
        connected: false,
        category: 'unknown',
        checkedAt: new Date().toLocaleTimeString(),
      });
    }
  }, []);

  const handleLoadCounts = useCallback(async () => {
    if (!user) {
      setExplorerError('Connect Google Cloud Sync to query Firestore server counts.');
      return;
    }
    setCountsLoading(true);
    setExplorerError(null);
    try {
      const counts = await fetchStoreCollectionCounts(sharedStoreId);
      setServerCounts(counts);
    } catch (err) {
      setExplorerError(err instanceof Error ? err.message : 'Failed to fetch counts.');
    } finally {
      setCountsLoading(false);
    }
  }, [user, sharedStoreId]);

  const handleQueryExplorer = useCallback(
    async (appendPage = false) => {
      if (!user) {
        setExplorerError('Connect Google Cloud Sync to read live Firestore documents.');
        return;
      }
      setExplorerLoading(true);
      setExplorerError(null);
      try {
        if (explorerTarget === 'doc:settings') {
          const docData = await loadStoreSettings(sharedStoreId);
          setExplorerDocs(docData ? [{ id: sharedStoreId, ...docData }] : []);
          setLastDocId(null);
          setHasMoreDocs(false);
          setSelectedDocIndex(0);
          return;
        }
        if (explorerTarget === 'doc:config/profile') {
          const docData = await loadCompanyProfileFromFirestore(sharedStoreId);
          setExplorerDocs(docData ? [{ id: 'profile', ...docData }] : []);
          setLastDocId(null);
          setHasMoreDocs(false);
          setSelectedDocIndex(0);
          return;
        }
        if (explorerTarget === 'doc:config/migrations') {
          const status = await fetchMigrationStatus(sharedStoreId);
          setExplorerDocs(status.ledger ? [{ id: 'migrations', ...status.ledger }] : []);
          setLastDocId(null);
          setHasMoreDocs(false);
          setSelectedDocIndex(0);
          return;
        }

        if (lookupId.trim()) {
          const single = await fetchStoreRecordById(
            sharedStoreId,
            explorerTarget,
            lookupId.trim()
          );
          setExplorerDocs(single ? [single as unknown as Record<string, unknown>] : []);
          setLastDocId(null);
          setHasMoreDocs(false);
          setSelectedDocIndex(0);
          return;
        }

        const page = await fetchStoreCollectionPage(
          sharedStoreId,
          explorerTarget,
          pageSize,
          appendPage ? lastDocId : null
        );
        const rows = page.items as unknown as Array<Record<string, unknown>>;
        setExplorerDocs((prev) => (appendPage ? [...prev, ...rows] : rows));
        setLastDocId(page.lastId);
        setHasMoreDocs(page.hasMore);
        if (!appendPage) setSelectedDocIndex(0);
      } catch (err) {
        setExplorerError(err instanceof Error ? err.message : 'Query failed.');
      } finally {
        setExplorerLoading(false);
      }
    },
    [user, explorerTarget, sharedStoreId, lookupId, pageSize, lastDocId]
  );

  const handleLoadMigrationStatus = useCallback(async () => {
    if (!user) {
      setMigrationError('Connect Google Cloud Sync to read migration ledger.');
      return;
    }
    setMigrationLoading(true);
    setMigrationError(null);
    try {
      const status = await fetchMigrationStatus(sharedStoreId);
      setMigrationLedger(status.ledger);
      setPendingMigrations(status.pending);
      setAppliedVersions(status.alreadyApplied);
    } catch (err) {
      setMigrationError(err instanceof Error ? err.message : 'Unable to read migration ledger.');
    } finally {
      setMigrationLoading(false);
    }
  }, [user, sharedStoreId]);

  useEffect(() => {
    if (!open) return;
    if (tab === 'migrations' && user) {
      void handleLoadMigrationStatus();
    }
  }, [open, tab, user, handleLoadMigrationStatus]);

  const handleRunMigrations = async () => {
    if (!user) {
      onNotify('Connect Google Cloud Sync as an Admin before running migrations.', 'warning');
      return;
    }
    setMigrationRunning(true);
    setMigrationError(null);
    try {
      const summary = await executePendingStoreMigrations(
        sharedStoreId,
        APP_CONFIG.environment
      );
      await handleLoadMigrationStatus();
      onNotify(
        summary.applied.length > 0
          ? `Applied ${summary.applied.length} migration(s); skipped ${summary.skipped.length}.`
          : `All ${summary.skipped.length} registered migration(s) are already applied.`,
        'success'
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Migration execution failed.';
      setMigrationError(message);
      onNotify('Migration run failed — verify Admin Google account permissions.', 'error');
    } finally {
      setMigrationRunning(false);
    }
  };

  const filteredDocs = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return explorerDocs;
    return explorerDocs.filter((row) =>
      JSON.stringify(row).toLowerCase().includes(q)
    );
  }, [explorerDocs, filterText]);

  const activeDoc = filteredDocs[selectedDocIndex] ?? filteredDocs[0] ?? null;

  const localCounts = useMemo(
    () => ({
      products: backupData.products.length,
      customers: backupData.customers.length,
      sales: backupData.sales.length,
      shifts: backupData.shifts.length,
      quotations: backupData.quotations.length,
      expenses: backupData.expenses.length,
      services: backupData.services.length,
      staff: backupData.staff.length,
      heldCarts: backupData.heldCarts.length,
      auditLogs: backupData.auditLogs.length,
      customerTransactions: backupData.customerTransactions?.length ?? 0,
    }),
    [backupData]
  );

  const handleCopyJson = async (payload: unknown, id: string) => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(redactSensitiveFields(payload), null, 2)
      );
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      onNotify('Clipboard access unavailable in this browser.', 'warning');
    }
  };

  const handleDownloadLocalSnapshot = () => {
    const snapshot = buildBackupSnapshot(backupData, 'local-state');
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ais-pos-dev-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Local workspace snapshot downloaded.', 'success');
  };

  const handleSelectBackupFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseAndValidateBackup(text);
      if (!parsed.ok) {
        onNotify(parsed.error || 'Invalid backup file.', 'error');
        return;
      }
      setPendingRestore(parsed);
    } catch {
      onNotify('Failed to read selected JSON file.', 'error');
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Developer Console"
    >
      <div className="bg-white border border-slate-200 rounded-xl shadow-2xl w-full max-w-5xl max-h-[90dvh] flex flex-col overflow-hidden text-slate-900">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold tracking-tight">
              Developer Console
            </h2>
            <p className="text-[11px] text-slate-300 font-mono tabular-nums truncate">
              {projectId} · {databaseId} · store/{sharedStoreId}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Developer Console"
            className="w-10 h-10 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {(
            [
              { id: 'overview', label: 'Environment & Sync', icon: Server },
              { id: 'explorer', label: 'Firestore Explorer', icon: Database },
              { id: 'migrations', label: 'Migrations', icon: GitBranch },
              { id: 'storage', label: 'Backup & Cache', icon: HardDrive },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
          {tab === 'overview' && (
            <div className="space-y-5">
              {/* Runtime Summary */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-lg border border-slate-200 bg-white space-y-2.5">
                  <h3 className="text-xs font-bold text-slate-900">
                    Runtime &amp; Firebase Configuration
                  </h3>
                  <dl className="grid grid-cols-[135px_1fr] gap-y-1.5 text-xs">
                    <dt className="text-slate-500">Environment</dt>
                    <dd className="font-mono font-semibold text-slate-900">
                      {APP_CONFIG.environment}
                    </dd>
                    <dt className="text-slate-500">Config Source</dt>
                    <dd className="font-mono text-slate-800">{configSource}</dd>
                    <dt className="text-slate-500">Store Branch ID</dt>
                    <dd className="font-mono text-slate-800">{sharedStoreId}</dd>
                    <dt className="text-slate-500">Project ID</dt>
                    <dd className="font-mono text-slate-800 break-all">{projectId}</dd>
                    <dt className="text-slate-500">Database ID</dt>
                    <dd className="font-mono text-slate-800 break-all">{databaseId}</dd>
                  </dl>
                </div>

                <div className="p-4 rounded-lg border border-slate-200 bg-white space-y-3">
                  <h3 className="text-xs font-bold text-slate-900">
                    Cloud Auth &amp; Server Connectivity
                  </h3>
                  <dl className="grid grid-cols-[120px_1fr] gap-y-1.5 text-xs">
                    <dt className="text-slate-500">Network</dt>
                    <dd className="inline-flex items-center gap-1.5 font-medium text-slate-900">
                      {isOnline ? (
                        <>
                          <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Online</span>
                        </>
                      ) : (
                        <>
                          <WifiOff className="w-3.5 h-3.5 text-amber-600" />
                          <span>Offline</span>
                        </>
                      )}
                    </dd>
                    <dt className="text-slate-500">Auth Ready</dt>
                    <dd className="font-mono text-slate-800">{String(authReady)}</dd>
                    <dt className="text-slate-500">Google User</dt>
                    <dd className="font-mono text-slate-800 truncate">
                      {user?.email ?? 'Not connected'}
                    </dd>
                    <dt className="text-slate-500">Auth UID</dt>
                    <dd className="font-mono text-slate-700 truncate">
                      {user?.uid ?? '—'}
                    </dd>
                  </dl>

                  <div className="pt-1 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleRunProbe()}
                      disabled={probeState.running}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${probeState.running ? 'animate-spin' : ''}`}
                      />
                      <span>Test Server Connection</span>
                    </button>

                    {user ? (
                      <>
                        <button
                          type="button"
                          onClick={onSyncCloudNow}
                          disabled={isSyncingCloud}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`}
                          />
                          <span>Force Sync</span>
                        </button>
                        <button
                          type="button"
                          onClick={onDisconnectCloudSync}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                        >
                          <span>Disconnect Auth</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={onConnectCloudSync}
                        className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-bold cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Connect Google Sync</span>
                      </button>
                    )}
                  </div>

                  {probeState.checkedAt && (
                    <div className="text-xs font-mono text-slate-600 pt-1">
                      Last probe ({probeState.checkedAt}):{' '}
                      <span
                        className={
                          probeState.connected
                            ? 'text-emerald-700 font-semibold'
                            : 'text-red-700 font-semibold'
                        }
                      >
                        {probeState.connected ? 'Reachable' : 'Unreachable'}
                      </span>
                      {probeState.latencyMs !== undefined && ` · ${probeState.latencyMs} ms`}
                      {probeState.category && ` · ${probeState.category}`}
                    </div>
                  )}
                </div>
              </div>

              {/* Active Workspace Counts */}
              <div className="p-4 rounded-lg border border-slate-200 bg-white space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-900">
                    Active Workspace Record Counts
                  </h3>
                  <button
                    type="button"
                    onClick={() => void handleLoadCounts()}
                    disabled={countsLoading || !user}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${countsLoading ? 'animate-spin' : ''}`}
                    />
                    <span>Compare Server Counts</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
                  {COLLECTION_OPTIONS.map(({ key, label }) => (
                    <div
                      key={key}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80"
                    >
                      <div className="text-[11px] font-medium text-slate-500 truncate">
                        {label}
                      </div>
                      <div className="mt-1 font-mono tabular-nums text-sm font-bold text-slate-900">
                        {localCounts[key]}
                        {serverCounts && (
                          <span className="text-[11px] font-normal text-slate-500">
                            {' '}
                            / {serverCounts[key]}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'explorer' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-end gap-2.5 p-3.5 rounded-lg border border-slate-200 bg-slate-50">
                <div className="flex flex-col gap-1 min-w-[190px]">
                  <label className="text-[11px] font-bold text-slate-600">
                    Collection / Document
                  </label>
                  <select
                    value={explorerTarget}
                    onChange={(e) => {
                      setExplorerTarget(e.target.value as ExplorerTarget);
                      setExplorerDocs([]);
                      setLastDocId(null);
                      setHasMoreDocs(false);
                    }}
                    className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900"
                  >
                    {COLLECTION_OPTIONS.map((c) => (
                      <option key={c.key} value={c.key}>
                        stores/{sharedStoreId}/{c.label}
                      </option>
                    ))}
                    <option value="doc:settings">stores/{sharedStoreId} (settings)</option>
                    <option value="doc:config/profile">
                      stores/{sharedStoreId}/config/profile
                    </option>
                    <option value="doc:config/migrations">
                      stores/{sharedStoreId}/config/migrations
                    </option>
                  </select>
                </div>

                {!explorerTarget.startsWith('doc:') && (
                  <>
                    <div className="flex flex-col gap-1 w-24">
                      <label className="text-[11px] font-bold text-slate-600">
                        Page Size
                      </label>
                      <select
                        value={pageSize}
                        onChange={(e) => setPageSize(Number(e.target.value))}
                        className="h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900"
                      >
                        <option value={10}>10</option>
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                      </select>
                    </div>

                    <div className="flex flex-col gap-1 flex-1 min-w-[170px]">
                      <label className="text-[11px] font-bold text-slate-600">
                        Document ID (optional)
                      </label>
                      <input
                        type="text"
                        value={lookupId}
                        onChange={(e) => setLookupId(e.target.value)}
                        placeholder="Exact doc ID..."
                        className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900"
                      />
                    </div>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => void handleQueryExplorer(false)}
                  disabled={explorerLoading}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{explorerLoading ? 'Querying...' : 'Fetch from Firestore'}</span>
                </button>

                {hasMoreDocs && (
                  <button
                    type="button"
                    onClick={() => void handleQueryExplorer(true)}
                    disabled={explorerLoading}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    <span>Next Page</span>
                  </button>
                )}
              </div>

              {explorerError && (
                <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 font-medium">
                  {explorerError}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-4 min-h-[320px]">
                <div className="border border-slate-200 rounded-lg flex flex-col overflow-hidden bg-white">
                  <div className="p-2.5 border-b border-slate-200 flex items-center gap-2">
                    <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={filterText}
                      onChange={(e) => {
                        setFilterText(e.target.value);
                        setSelectedDocIndex(0);
                      }}
                      placeholder="Filter loaded documents..."
                      className="w-full text-xs bg-transparent outline-none text-slate-900"
                    />
                  </div>
                  <div className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-[360px]">
                    {filteredDocs.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500">
                        {explorerLoading
                          ? 'Loading documents...'
                          : 'Click "Fetch from Firestore" to inspect live records.'}
                      </div>
                    ) : (
                      filteredDocs.map((row, idx) => {
                        const rowId = String(row.id ?? `doc-${idx}`);
                        const selected = idx === selectedDocIndex;
                        return (
                          <button
                            key={`${rowId}-${idx}`}
                            type="button"
                            onClick={() => setSelectedDocIndex(idx)}
                            className={`w-full min-h-[42px] px-3 py-2 text-left text-xs font-mono truncate transition-colors cursor-pointer ${
                              selected
                                ? 'bg-slate-900 text-white font-semibold'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {rowId}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-lg bg-slate-950 text-slate-100 flex flex-col overflow-hidden">
                  <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2">
                    <span className="text-xs font-mono text-slate-300 truncate">
                      {activeDoc ? String(activeDoc.id ?? 'Document') : 'JSON Payload'}
                    </span>
                    {activeDoc && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyJson(activeDoc, String(activeDoc.id ?? 'doc'))
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                      >
                        {copiedId === String(activeDoc.id ?? 'doc') ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy JSON</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <pre className="p-4 text-xs font-mono overflow-auto max-h-[360px] leading-relaxed">
                    {activeDoc
                      ? JSON.stringify(redactSensitiveFields(activeDoc), null, 2)
                      : 'Select a document to view its fields.'}
                  </pre>
                </div>
              </div>
            </div>
          )}

          {tab === 'migrations' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-lg border border-slate-200 bg-slate-50">
                <div className="space-y-0.5">
                  <h3 className="text-xs font-bold text-slate-900">
                    Non-Destructive Schema Migration Ledger
                  </h3>
                  <p className="text-xs text-slate-600">
                    Tracks applied migration versions under{' '}
                    <span className="font-mono">stores/{sharedStoreId}/config/migrations</span>.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleLoadMigrationStatus()}
                    disabled={migrationLoading || !user}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${migrationLoading ? 'animate-spin' : ''}`}
                    />
                    <span>Refresh</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRunMigrations()}
                    disabled={migrationRunning || !user}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>
                      {migrationRunning
                        ? 'Applying...'
                        : `Run Pending (${pendingMigrations.length})`}
                    </span>
                  </button>
                </div>
              </div>

              {migrationError && (
                <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 font-medium">
                  {migrationError}
                </div>
              )}

              {migrationLedger && (
                <div className="p-3.5 rounded-lg border border-slate-200 bg-white text-xs space-y-1">
                  <div className="font-semibold text-slate-900">
                    Last Applied:{' '}
                    <span className="font-mono">{migrationLedger.lastAppliedVersion}</span>
                  </div>
                  <div className="text-slate-600">{migrationLedger.lastDescription}</div>
                </div>
              )}

              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white">
                {MIGRATION_REGISTRY.map((mig) => {
                  const isApplied = appliedVersions.includes(mig.version);
                  return (
                    <div key={mig.version} className="p-4 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900">
                          {mig.version}
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            user
                              ? isApplied
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {!user ? 'Connect Cloud Sync to check' : isApplied ? 'Applied' : 'Pending'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700">{mig.description}</p>
                      <p className="text-[11px] text-slate-500">
                        Recovery: {mig.recoveryNote}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'storage' && (
            <div className="space-y-5">
              {/* Cloud Backup & Restore Actions */}
              <div className="p-4 rounded-lg border border-slate-200 bg-white space-y-3">
                <h3 className="text-xs font-bold text-slate-900">
                  Cloud Backup, Restore &amp; Seed Controls
                </h3>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setExportingCloud(true);
                      void onExportCloudBackup().finally(() => setExportingCloud(false));
                    }}
                    disabled={!user || exportingCloud}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {exportingCloud ? 'Exporting Cloud Archive...' : 'Export Cloud Archive'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadLocalSnapshot}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Local Snapshot</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => restoreFileRef.current?.click()}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import / Merge JSON</span>
                  </button>
                  <input
                    ref={restoreFileRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => {
                      void handleSelectBackupFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />

                  <button
                    type="button"
                    onClick={onSeedCloudData}
                    disabled={!user}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>Add Missing Sample Records</span>
                  </button>
                </div>

                {pendingRestore && pendingRestore.ok && (
                  <div className="p-3.5 rounded-lg border border-amber-200 bg-amber-50 space-y-2.5">
                    <div className="text-xs font-bold text-slate-900">
                      Backup Validated (
                      {Object.values(pendingRestore.counts).reduce((a, b) => a + b, 0)}{' '}
                      records)
                    </div>
                    <p className="text-xs text-slate-700">
                      Non-destructive merge will add missing records and preserve existing records.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onApplyBackupRestore(pendingRestore.partialData);
                          setPendingRestore(null);
                        }}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                      >
                        Apply Non-Destructive Merge
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingRestore(null)}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Browser LocalStorage Diagnostics */}
              <div className="p-4 rounded-lg border border-slate-200 bg-white space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-900">
                    Browser Local Cache Keys
                  </h3>
                  <button
                    type="button"
                    onClick={() => setStorageMetrics(measureLocalStorageBytes())}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {storageMetrics.map((entry) => (
                    <div
                      key={entry.key}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="font-mono text-slate-800 truncate">{entry.key}</span>
                      <span className="font-mono tabular-nums text-slate-600 shrink-0">
                        {entry.present
                          ? `${(entry.bytes / 1024).toFixed(2)} KB`
                          : 'Not stored'}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="pt-1 flex flex-wrap items-center gap-2.5">
                  {!confirmClearCache ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClearCache(true)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear Browser Cache Only</span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-red-700">
                        Clears local cache only (Firestore cloud data stays untouched). Confirm?
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onClearLocalCacheOnly();
                          setConfirmClearCache(false);
                          setStorageMetrics(measureLocalStorageBytes());
                        }}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Confirm Clear Cache
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearCache(false)}
                        className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
