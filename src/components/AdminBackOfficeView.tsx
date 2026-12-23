import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Bell,
  Building2,
  Copy,
  Download,
  FileText,
  Landmark,
  Percent,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Shield,
  Smartphone,
  Upload,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import {
  buildBackupSnapshot,
  parseAndValidateBackup,
  type ParsedBackupResult,
} from '../lib/backup';
import { APP_CONFIG } from '../config/app.config';
import {
  formatGHS,
  formatShortDateTime,
  generateSafeId,
  getTierLabel,
  isExpiringSoon,
} from '../lib/pricing';
import type {
  AppView,
  Customer,
  ExtendedCompanyProfile,
  PricingTier,
  Sale,
  SparePart,
  StoreBackupData,
  StoreSettings,
  TaxMode,
} from '../types/pos';
import type { NotifyFn, ToastTone } from './ToastContainer';

interface AdminBackOfficeViewProps {
  products: SparePart[];
  customers: Customer[];
  sales: Sale[];
  settings: StoreSettings;
  isSignedIn: boolean;
  cloudUserEmail?: string | null;
  firebaseProjectId?: string;
  firestoreDatabaseId?: string;
  truncatedCollections?: string[];
  backupData?: StoreBackupData;
  companyProfile?: ExtendedCompanyProfile;
  onSaveSettings: (settings: StoreSettings) => void;
  onSaveCompanyProfile?: (profile: ExtendedCompanyProfile) => void;
  onResetCompanyProfile?: () => ExtendedCompanyProfile;
  onUploadStoreLogo?: (file: File) => Promise<{ url: string; path: string }>;
  onRemoveStoreLogo?: (storagePath: string) => Promise<void>;
  onSaveCustomer: (customer: Customer, isNew: boolean) => void;
  onVoidSale: (saleId: string) => void;
  onViewReceipt: (sale: Sale) => void;
  onQuickRestock: (productId: string, addPieces: number) => void;
  onSeedCloudData: () => void;
  onExportCloudBackup?: () => Promise<void>;
  onApplyBackupRestore?: (data: Partial<StoreBackupData>) => void;
  onConnectCloudSync?: () => void;
  onDisconnectCloudSync?: () => void;
  onSyncCloudNow?: () => void;
  isSyncingCloud?: boolean;
  onWipeSystemClean?: () => Promise<void> | void;
  onGoToInventory: () => void;
  onNavigate?: (view: AppView) => void;
  onNotify?: NotifyFn;
}

type AdminTab =
  | 'profile'
  | 'alerts'
  | 'customers'
  | 'sales'
  | 'discounts'
  | 'notifications';

const EMPTY_CUSTOMER: Omit<Customer, 'id'> = {
  name: '',
  company: '',
  phone: '',
  location: 'Accra',
  tin: '',
  tier: 'wholesale',
  discountPercent: 10,
  creditLimit: 50000,
};

export function AdminBackOfficeView({
  products,
  customers,
  sales,
  settings,
  isSignedIn,
  cloudUserEmail,
  firebaseProjectId = APP_CONFIG.expectedProductionProjectId,
  firestoreDatabaseId = APP_CONFIG.expectedProductionDatabaseId,
  truncatedCollections = [],
  backupData,
  companyProfile,
  onSaveSettings,
  onSaveCompanyProfile,
  onResetCompanyProfile,
  onUploadStoreLogo,
  onRemoveStoreLogo,
  onSaveCustomer,
  onVoidSale,
  onViewReceipt,
  onQuickRestock,
  onSeedCloudData,
  onExportCloudBackup,
  onApplyBackupRestore,
  onConnectCloudSync,
  onDisconnectCloudSync,
  onSyncCloudNow,
  isSyncingCloud = false,
  onWipeSystemClean,
  onGoToInventory,
  onNavigate,
  onNotify,
}: AdminBackOfficeViewProps) {
  const [tab, setTab] = useState<AdminTab>('profile');
  const [saleSearch, setSaleSearch] = useState('');
  const [settingsDraft, setSettingsDraft] = useState<StoreSettings>(settings);
  const [profile, setProfile] = useState<ExtendedCompanyProfile>(() =>
    companyProfile ?? {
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
      bulkTiers: [],
    }
  );
  const [confirmModal, setConfirmModal] = useState<null | 'reset-profile' | 'wipe-clean'>(null);
  const [pendingRestore, setPendingRestore] = useState<ParsedBackupResult | null>(null);
  const [isExportingCloud, setIsExportingCloud] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isWiping, setIsWiping] = useState(false);

  const logoInputRef = useRef<HTMLInputElement>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const lastTruncatedToastRef = useRef<string>('');

  useEffect(() => {
    if (!onNotify || truncatedCollections.length === 0) {
      lastTruncatedToastRef.current = '';
      return;
    }
    const key = truncatedCollections.join(',');
    if (lastTruncatedToastRef.current === key) return;
    lastTruncatedToastRef.current = key;
    onNotify(
      `Showing the most recent loaded batch for: ${truncatedCollections.join(', ')}. Use “Export Complete Cloud Archive” to back up every record.`,
      'warning',
      {
        title: 'Partial Batch Loaded',
        dedupeKey: 'admin-truncated-collections',
        durationMs: 7000,
      }
    );
  }, [truncatedCollections, onNotify]);

  useEffect(() => {
    setSettingsDraft(settings);
  }, [settings]);

  useEffect(() => {
    if (companyProfile) {
      setProfile(companyProfile);
    }
  }, [companyProfile]);

  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [editingCustId, setEditingCustId] = useState<string | null>(null);
  const [custDraft, setCustDraft] = useState<Omit<Customer, 'id'>>(EMPTY_CUSTOMER);

  const lowStockItems = useMemo(
    () =>
      products
        .filter(
          (p) => p.stockPieces <= p.lowStockThreshold || isExpiringSoon(p.expiryDate)
        )
        .sort((a, b) => a.stockPieces - b.stockPieces),
    [products]
  );

  const valuation = useMemo(() => {
    const costValue = products.reduce((sum, p) => sum + p.stockPieces * p.costPrice, 0);
    const retailValue = products.reduce(
      (sum, p) => sum + p.stockPieces * p.retailPrice,
      0
    );
    const totalPieces = products.reduce((sum, p) => sum + p.stockPieces, 0);
    const completedSales = sales.filter((s) => s.status === 'completed');
    const totalRevenue = completedSales.reduce((sum, s) => sum + s.total, 0);
    return {
      costValue,
      retailValue,
      totalPieces,
      totalRevenue,
      salesCount: completedSales.length,
    };
  }, [products, sales]);

  const filteredSales = useMemo(() => {
    const q = saleSearch.trim().toLowerCase();
    if (!q) return sales;
    return sales.filter(
      (s) =>
        s.invoiceNumber.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        s.paymentMethod.toLowerCase().includes(q) ||
        s.momoRef.toLowerCase().includes(q)
    );
  }, [sales, saleSearch]);

  const combinedTaxRate = useMemo(() => {
    if (settingsDraft.taxMode === 'exempt') return 0;
    const levies =
      settingsDraft.nhilRate +
      settingsDraft.getfundRate +
      settingsDraft.covidRate;
    const effective =
      ((1 + levies / 100) * (1 + settingsDraft.vatRate / 100) - 1) * 100;
    return Math.round(effective * 100) / 100;
  }, [settingsDraft]);

  const flashNotice = (msg: string, tone: ToastTone = 'success') => {
    if (onNotify) {
      onNotify(msg, tone);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      flashNotice('Logo file exceeds 2MB limit.', 'error');
      return;
    }

    if (isSignedIn && onUploadStoreLogo) {
      const prevStoragePath = profile.logoStoragePath || '';
      setIsUploadingLogo(true);
      try {
        const uploaded = await onUploadStoreLogo(file);
        const nextProfile: ExtendedCompanyProfile = {
          ...profile,
          logoUrl: uploaded.url,
          logoStoragePath: uploaded.path,
          logoDataUrl: '',
        };
        setProfile(nextProfile);
        onSaveCompanyProfile?.(nextProfile);
        if (prevStoragePath && prevStoragePath !== uploaded.path && onRemoveStoreLogo) {
          void onRemoveStoreLogo(prevStoragePath).catch(() => undefined);
        }
        flashNotice('Store logo uploaded and synced to cloud storage.', 'success');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Logo upload failed.';
        flashNotice(message, 'error');
      } finally {
        setIsUploadingLogo(false);
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const nextProfile: ExtendedCompanyProfile = {
          ...profile,
          logoDataUrl: reader.result,
          logoUrl: '',
          logoStoragePath: '',
        };
        setProfile(nextProfile);
        onSaveCompanyProfile?.(nextProfile);
        flashNotice('Logo saved locally. Connect Google Cloud Sync to upload to cloud storage.', 'info');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveLogo = () => {
    const prevStoragePath = profile.logoStoragePath || '';
    if (isSignedIn && prevStoragePath && onRemoveStoreLogo) {
      void onRemoveStoreLogo(prevStoragePath).catch(() => undefined);
    }
    const nextProfile: ExtendedCompanyProfile = {
      ...profile,
      logoUrl: '',
      logoStoragePath: '',
      logoDataUrl: '',
    };
    setProfile(nextProfile);
    onSaveCompanyProfile?.(nextProfile);
    flashNotice('Store logo removed.', 'info');
  };

  const handleSaveAllSettings = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const branchName = settingsDraft.branchName.trim();
    const address = settingsDraft.address.trim();
    const phone = settingsDraft.phone.trim();
    if (branchName.length < 2) {
      flashNotice('Company / Store name must be at least 2 characters.', 'error');
      return;
    }
    if (address.length < 2) {
      flashNotice('Official address must be at least 2 characters.', 'error');
      return;
    }
    if (phone.length < 4) {
      flashNotice('Phone number must be at least 4 characters.', 'error');
      return;
    }

    const clampedSettings: StoreSettings = {
      ...settingsDraft,
      branchName: branchName.slice(0, 120),
      address: address.slice(0, 200),
      phone: phone.slice(0, 40),
      tin: settingsDraft.tin.trim().slice(0, 40),
      nhilRate: Math.max(0, Math.min(50, Number(settingsDraft.nhilRate) || 0)),
      getfundRate: Math.max(0, Math.min(50, Number(settingsDraft.getfundRate) || 0)),
      covidRate: Math.max(0, Math.min(50, Number(settingsDraft.covidRate) || 0)),
      vatRate: Math.max(0, Math.min(50, Number(settingsDraft.vatRate) || 0)),
      receiptFooter: settingsDraft.receiptFooter.trim().slice(0, 300),
    };
    const sanitizedProfile: ExtendedCompanyProfile = {
      ...profile,
      tagline: profile.tagline.trim().slice(0, 140),
      email: profile.email.trim().slice(0, 160),
      currencySymbol: (profile.currencySymbol.trim() || 'GH₵').slice(0, 8),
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
      discountAlertThreshold: Math.max(0, Math.min(100, Number(profile.discountAlertThreshold) || 0)),
      bulkTiers: profile.bulkTiers.slice(0, 12),
    };

    setSettingsDraft(clampedSettings);
    setProfile(sanitizedProfile);
    if (onSaveCompanyProfile) {
      onSaveCompanyProfile(sanitizedProfile);
    }
    onSaveSettings(clampedSettings);
    flashNotice('System settings saved successfully.', 'success');
  };

  const handleDownloadSnapshot = () => {
    const payloadData: StoreBackupData = backupData
      ? { ...backupData, settings: settingsDraft, companyProfile: profile }
      : {
          settings: settingsDraft,
          companyProfile: profile,
          products,
          customers,
          heldCarts: [],
          shifts: [],
          sales,
          quotations: [],
          expenses: [],
          services: [],
          staff: [],
          auditLogs: [],
        };
    const snapshot = buildBackupSnapshot(payloadData, 'local-state');
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ais-pos-full-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flashNotice('Full JSON backup snapshot downloaded (all collections included).', 'success');
  };

  const handleDownloadCloudSnapshot = async () => {
    if (!onExportCloudBackup) return;
    setIsExportingCloud(true);
    try {
      await onExportCloudBackup();
      flashNotice('Full cloud database archive exported.', 'success');
    } catch {
      flashNotice('Cloud archive export failed. Check your connection.', 'error');
    } finally {
      setIsExportingCloud(false);
    }
  };

  const handleRestoreSnapshot = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseAndValidateBackup(String(reader.result));
      if (!parsed.ok) {
        flashNotice(`Restore blocked: ${parsed.error}`, 'error');
        return;
      }
      setPendingRestore(parsed);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmMergeRestore = () => {
    if (!pendingRestore) return;
    const { partialData } = pendingRestore;
    if (partialData.settings) {
      setSettingsDraft((prev) => ({ ...prev, ...partialData.settings }));
    }
    if (partialData.companyProfile) {
      const mergedProfile = { ...profile, ...partialData.companyProfile };
      setProfile(mergedProfile);
      if (onSaveCompanyProfile) {
        onSaveCompanyProfile(mergedProfile);
      }
    }
    if (onApplyBackupRestore) {
      onApplyBackupRestore(partialData);
    }
    setPendingRestore(null);
    flashNotice('Backup merged safely — existing records were preserved.', 'success');
  };

  const handleConfirmAction = async () => {
    if (confirmModal === 'reset-profile') {
      if (isSignedIn && profile.logoStoragePath && onRemoveStoreLogo) {
        void onRemoveStoreLogo(profile.logoStoragePath).catch(() => undefined);
      }
      if (onResetCompanyProfile) {
        const nextDefaults = onResetCompanyProfile();
        setProfile(nextDefaults);
      }
      flashNotice('Letterhead & profile preferences reset to defaults. Business records untouched.', 'info');
      setConfirmModal(null);
    } else if (confirmModal === 'wipe-clean') {
      if (onWipeSystemClean) {
        setIsWiping(true);
        try {
          await onWipeSystemClean();
        } finally {
          setIsWiping(false);
        }
      }
      setConfirmModal(null);
    }
  };

  const openNewCustomer = () => {
    setEditingCustId(null);
    setCustDraft(EMPTY_CUSTOMER);
    setCustomerModalOpen(true);
  };

  const openEditCustomer = (c: Customer) => {
    setEditingCustId(c.id);
    const { id: _id, ...rest } = c;
    setCustDraft(rest);
    setCustomerModalOpen(true);
  };

  const handleCustomerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = custDraft.name.trim();
    if (cleanName.length < 2) {
      flashNotice('Customer contact name must be at least 2 characters.', 'error');
      return;
    }
    onSaveCustomer(
      {
        id: editingCustId ?? generateSafeId('cust'),
        ...custDraft,
        name: cleanName.slice(0, 120),
        company: custDraft.company.trim().slice(0, 120),
        phone: custDraft.phone.trim().slice(0, 40),
        location: custDraft.location.trim().slice(0, 120),
        tin: custDraft.tin.trim().slice(0, 40),
        discountPercent: Math.max(0, Math.min(50, Number(custDraft.discountPercent) || 0)),
        creditLimit: Math.max(0, Number(custDraft.creditLimit) || 0),
      },
      !editingCustId
    );
    setCustomerModalOpen(false);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#F8F9FA] overflow-y-auto p-3 sm:p-4 gap-3">
      {/* Compact Horizontal Tab Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 bg-white border border-gray-200 rounded-lg p-1 w-full sm:w-auto overflow-x-auto no-scrollbar sm:flex-wrap">
          {(
            [
              { id: 'profile', label: 'Company Profile', icon: Building2 },
              {
                id: 'alerts',
                label: `Alerts & Reorder (${lowStockItems.length})`,
                icon: AlertTriangle,
              },
              {
                id: 'customers',
                label: `Customers (${customers.length})`,
                icon: UserPlus,
              },
              { id: 'sales', label: `Sales Ledger (${sales.length})`, icon: FileText },
              { id: 'discounts', label: 'Quantity Discounts', icon: Percent },
              { id: 'notifications', label: 'SMS & Email Alerts', icon: Bell },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-red-600 text-white'
                    : 'text-slate-600 hover:bg-gray-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}

          {onNavigate && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('services')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap text-slate-600 hover:bg-gray-100 hover:text-slate-900 cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5 shrink-0" />
                <span>Services &amp; Pricing</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('staff')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap text-slate-600 hover:bg-gray-100 hover:text-slate-900 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5 shrink-0" />
                <span>Staff &amp; Permissions</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('audit')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap text-slate-600 hover:bg-gray-100 hover:text-slate-900 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Audit Trail</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* TAB 1: Company Profile (exact layout from uploaded image) */}
      {tab === 'profile' && (
        <form
          onSubmit={handleSaveAllSettings}
          className="w-full max-w-[760px] space-y-4 pb-8"
        >
          {/* Card 1: Business Identity & Letterhead */}
          <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-3.5">
            <h2 className="text-sm font-bold text-slate-900">
              Business Identity &amp; Letterhead
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Company / Store Name
                </label>
                <input
                  required
                  value={settingsDraft.branchName}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, branchName: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Tagline / Slogan
                </label>
                <input
                  value={profile.tagline}
                  onChange={(e) =>
                    setProfile({ ...profile, tagline: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-slate-900"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Official Address
              </label>
              <input
                value={settingsDraft.address}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, address: e.target.value })
                }
                placeholder="e.g. Abossey Okai Spare Parts Hub, Accra, Ghana"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-slate-900"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Phone Number
                </label>
                <input
                  value={settingsDraft.phone}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, phone: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white font-mono text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  value={profile.email}
                  onChange={(e) =>
                    setProfile({ ...profile, email: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  GRA TIN Number
                </label>
                <input
                  value={settingsDraft.tin}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, tin: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white font-mono text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Currency Symbol
                </label>
                <input
                  value={profile.currencySymbol}
                  onChange={(e) =>
                    setProfile({ ...profile, currencySymbol: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white font-mono text-slate-900"
                />
              </div>
            </div>

            {/* Official Invoice & Thermal Slip Header Logo */}
            <div className="pt-2 border-t border-gray-100 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-slate-800">
                    Official Invoice &amp; Thermal Slip Header Logo
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Upload your store emblem or business logo to appear on all printed A4 Tax Invoices, Letterheads, quotes, and thermal slips.
                  </div>
                </div>
                {(profile.logoUrl || profile.logoDataUrl) && (
                  <button
                    type="button"
                    onClick={handleRemoveLogo}
                    className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer shrink-0"
                  >
                    Remove Logo
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="w-28 h-20 rounded-lg border border-gray-200 bg-white flex items-center justify-center overflow-hidden shrink-0">
                  {profile.logoUrl || profile.logoDataUrl ? (
                    <img
                      src={profile.logoUrl || profile.logoDataUrl}
                      alt="Store logo preview"
                      className="max-w-full max-h-full object-contain p-1"
                    />
                  ) : (
                    <div className="text-center">
                      <div className="inline-flex w-9 h-9 rounded-lg bg-red-600 text-white font-mono font-bold text-sm items-center justify-center">
                        AIS
                      </div>
                      <div className="text-[9px] font-bold tracking-wider uppercase text-slate-500 mt-1">
                        Heavy Duty
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="hidden"
                    onChange={handleLogoUpload}
                  />
                  <button
                    type="button"
                    disabled={isUploadingLogo}
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-300 bg-white hover:bg-red-50 disabled:opacity-60 text-red-700 text-[11px] font-semibold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {isUploadingLogo ? 'Uploading Logo...' : 'Change Invoice Logo Image'}
                  </button>
                  <div className="text-[10px] text-slate-400">
                    Supports PNG, JPG, WebP, SVG up to 2MB. Transparent background recommended.
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Card 2: Mobile Money (MoMo) Information */}
          <section className="bg-amber-50/35 border-2 border-amber-300 rounded-xl p-5 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-400 text-slate-900 flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Mobile Money (MoMo) Information for Invoices &amp; Receipts
                  </h2>
                  <p className="text-[10px] text-slate-600">
                    These details appear automatically on all printed A4 Tax Invoices, Thermal Slips, and WhatsApp notices.
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-[9px] font-bold uppercase tracking-wide">
                Invoice / Receipt Info
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Mobile Provider / Network *
                </label>
                <select
                  value={profile.momoProvider}
                  onChange={(e) =>
                    setProfile({ ...profile, momoProvider: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-amber-300 rounded-lg bg-white text-slate-900"
                >
                  <option value="MTN Mobile Money (MoMo)">MTN Mobile Money (MoMo)</option>
                  <option value="Telecel Cash">Telecel Cash</option>
                  <option value="AirtelTigo Money">AirtelTigo Money</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Mobile Phone / Merchant Number *
                </label>
                <input
                  value={profile.momoNumber}
                  onChange={(e) =>
                    setProfile({ ...profile, momoNumber: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-amber-300 rounded-lg bg-white font-mono text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  MoMo Registered Account Name *
                </label>
                <input
                  value={profile.momoAccountName}
                  onChange={(e) =>
                    setProfile({ ...profile, momoAccountName: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-amber-300 rounded-lg bg-white text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Merchant ID / Till Number (Optional)
                </label>
                <input
                  value={profile.momoMerchantId}
                  onChange={(e) =>
                    setProfile({ ...profile, momoMerchantId: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-amber-300 rounded-lg bg-white font-mono text-slate-900"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                Payment Reference Instructions for Customers
              </label>
              <input
                value={profile.momoInstructions}
                onChange={(e) =>
                  setProfile({ ...profile, momoInstructions: e.target.value })
                }
                className="w-full px-3 py-2 border border-amber-300 rounded-lg bg-white text-slate-900"
              />
            </div>

            <div className="bg-white border border-amber-300 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div>
                <div className="text-[9px] font-bold uppercase tracking-wide text-amber-700">
                  Invoice / SMS / Receipt Live Preview:
                </div>
                <div className="font-semibold text-slate-900">
                  {profile.momoProvider} · {profile.momoNumber || '—'}
                </div>
                <div className="text-[10px] text-slate-600">
                  Account: {profile.momoAccountName || '—'}
                  {profile.momoMerchantId ? ` · Till ID: ${profile.momoMerchantId}` : ''}
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-amber-100 border border-amber-300 text-amber-800 text-[10px] font-bold">
                MTN / MoMo Ready
              </span>
            </div>
          </section>

          {/* Card 3: Bank Account Details */}
          <section className="bg-red-50/30 border-2 border-red-300 rounded-xl p-5 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
                  <Landmark className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Bank Account Details for Invoices &amp; Receipts
                  </h2>
                  <p className="text-[10px] text-slate-600">
                    Configure your company bank account details so they appear automatically on printed A4 Tax Invoices, Thermal Slips, Quotations, and Proforma Invoices.
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-red-100 border border-red-300 text-red-700 text-[9px] font-bold uppercase tracking-wide">
                Visible on Bank Info
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Bank Name *
                </label>
                <input
                  value={profile.bankName}
                  onChange={(e) =>
                    setProfile({ ...profile, bankName: e.target.value })
                  }
                  placeholder="e.g. Ecobank Ghana / GCB Bank / Fidelity Bank / Stanbic Bank"
                  className="w-full px-3 py-2 border border-red-200 rounded-lg bg-white text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Bank Account Number *
                </label>
                <input
                  value={profile.bankAccountNumber}
                  onChange={(e) =>
                    setProfile({ ...profile, bankAccountNumber: e.target.value })
                  }
                  placeholder="e.g. 1441002345678"
                  className="w-full px-3 py-2 border border-red-200 rounded-lg bg-white font-mono text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Bank Account Name (Beneficiary) *
                </label>
                <input
                  value={profile.bankAccountName}
                  onChange={(e) =>
                    setProfile({ ...profile, bankAccountName: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-red-200 rounded-lg bg-white text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 mb-1">
                  Branch / Sort Code / SWIFT (Optional)
                </label>
                <input
                  value={profile.bankBranchCode}
                  onChange={(e) =>
                    setProfile({ ...profile, bankBranchCode: e.target.value })
                  }
                  placeholder="e.g. Ring Road Central Branch"
                  className="w-full px-3 py-2 border border-red-200 rounded-lg bg-white text-slate-900"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-[11px] font-medium text-slate-700 mb-1">
                Bank Transfer Reference / Narration Instructions
              </label>
              <input
                value={profile.bankInstructions}
                onChange={(e) =>
                  setProfile({ ...profile, bankInstructions: e.target.value })
                }
                className="w-full px-3 py-2 border border-red-200 rounded-lg bg-white text-slate-900"
              />
            </div>

            <div className="bg-white border border-red-300 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div>
                <div className="text-[9px] font-bold uppercase tracking-wide text-red-700">
                  Invoice / Bank / Quote Live Preview:
                </div>
                <div className="font-semibold text-slate-900">
                  {profile.bankName || 'Your Bank Name'} ({profile.bankAccountNumber || 'XXXX XXXX XXXX'})
                </div>
                <div className="text-[10px] text-slate-600">
                  Account Name: {profile.bankAccountName || '—'}
                  {profile.bankBranchCode ? ` · ${profile.bankBranchCode}` : ''}
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-red-50 border border-red-300 text-red-700 text-[10px] font-bold">
                Bank Transfer Ready
              </span>
            </div>
          </section>

          {/* Card 4: Taxation & Invoicing Defaults */}
          <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-3.5">
            <h2 className="text-sm font-bold text-slate-900">
              Taxation &amp; Invoicing Defaults
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs items-end">
              <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg border border-red-200 bg-red-50/40 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsDraft.taxMode === 'exempt'}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      taxMode: e.target.checked ? 'exempt' : 'exclusive',
                    })
                  }
                  className="accent-red-600 w-4 h-4"
                />
                <span className="text-[11px] font-semibold text-red-800">
                  GRA Levies &amp; VAT Set to 0% (Exempt)
                </span>
              </label>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Combined Tax Rate (%)
                </label>
                <div className="px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 font-mono text-xs font-semibold text-slate-800">
                  {combinedTaxRate.toFixed(2)}% ({profile.currencySymbol}
                  {(combinedTaxRate).toFixed(2)} per {profile.currencySymbol}100)
                </div>
              </div>
            </div>

            {settingsDraft.taxMode !== 'exempt' && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs pt-1">
                <div>
                  <label className="block text-[10px] font-medium text-slate-600 mb-1">
                    Tax Mode
                  </label>
                  <select
                    value={settingsDraft.taxMode}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        taxMode: e.target.value as TaxMode,
                      })
                    }
                    className="w-full px-2 py-1.5 border border-gray-300 rounded-lg bg-white"
                  >
                    <option value="exclusive">Exclusive</option>
                    <option value="inclusive">Inclusive</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-slate-600 mb-1">
                    NHIL %
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={settingsDraft.nhilRate}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        nhilRate: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full px-2 py-1.5 border border-gray-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-slate-600 mb-1">
                    GETFund %
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={settingsDraft.getfundRate}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        getfundRate: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full px-2 py-1.5 border border-gray-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-slate-600 mb-1">
                    COVID-19 %
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={settingsDraft.covidRate}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        covidRate: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full px-2 py-1.5 border border-gray-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-slate-600 mb-1">
                    VAT %
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={settingsDraft.vatRate}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...settingsDraft,
                        vatRate: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full px-2 py-1.5 border border-gray-300 rounded-lg font-mono"
                  />
                </div>
              </div>
            )}

            <div className="text-xs">
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Invoice / Receipt Footer Notes
              </label>
              <textarea
                rows={2}
                value={settingsDraft.receiptFooter}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, receiptFooter: e.target.value })
                }
                placeholder="Thank you for your business!"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-white text-slate-900"
              />
            </div>
          </section>

          {/* Card 5: Database Backup, Snapshot & Restore */}
          <section className="bg-red-50/20 border-2 border-red-200 rounded-xl p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Database Backup, Snapshot &amp; Restore
                </h2>
                <p className="text-[11px] text-slate-600">
                  Download an offline JSON snapshot of your data, or upload a previously saved snapshot to restore the system.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadSnapshot}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Full JSON Backup
              </button>
              {isSignedIn && onExportCloudBackup && (
                <button
                  type="button"
                  disabled={isExportingCloud}
                  onClick={() => void handleDownloadCloudSnapshot()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-red-700 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  {isExportingCloud ? 'Exporting Cloud...' : 'Export Complete Cloud Archive'}
                </button>
              )}
              <input
                ref={restoreInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleRestoreSnapshot}
              />
              <button
                type="button"
                onClick={() => restoreInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-red-700 text-[11px] font-semibold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Merge Restore from JSON
              </button>
              {isSignedIn && (
                <button
                  type="button"
                  onClick={onSeedCloudData}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-slate-700 text-[11px] font-semibold cursor-pointer"
                >
                  Add Missing Sample Records
                </button>
              )}
            </div>
          </section>

          {/* Card 6: Cloud Sync & Safe Local Reset */}
          <section className="bg-rose-50/40 border border-rose-200 rounded-xl p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-red-700 text-white flex items-center justify-center shrink-0">
                <Shield className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Data Protection &amp; Local Preferences Reset
                </h2>
                <p className="text-[11px] text-slate-600">
                  Sales invoices, shifts, quotations, expenses, and audit logs are protected against accidental wipes.
                  {isSignedIn && cloudUserEmail
                    ? ` Cloud sync connected as ${cloudUserEmail}.`
                    : ' Running on durable local storage.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isSignedIn && onConnectCloudSync && (
                <button
                  type="button"
                  onClick={onConnectCloudSync}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-slate-800 text-[11px] font-semibold cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5 text-red-600" />
                  Connect Admin Cloud Sync
                </button>
              )}
              {isSignedIn && onSyncCloudNow && (
                <button
                  type="button"
                  disabled={isSyncingCloud}
                  onClick={onSyncCloudNow}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`} />
                  {isSyncingCloud ? 'Syncing...' : 'Sync Now'}
                </button>
              )}
              {isSignedIn && onDisconnectCloudSync && (
                <button
                  type="button"
                  onClick={onDisconnectCloudSync}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-slate-700 text-[11px] font-semibold cursor-pointer"
                >
                  Disconnect Cloud Sync
                </button>
              )}
              <button
                type="button"
                onClick={() => setConfirmModal('reset-profile')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-red-700 text-[11px] font-semibold cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Local Letterhead Preferences
              </button>
              {onWipeSystemClean && (
                <button
                  type="button"
                  onClick={() => setConfirmModal('wipe-clean')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Wipe System Clean (Backup First)
                </button>
              )}
              <a
                href={`https://console.firebase.google.com/project/${firebaseProjectId}/firestore/databases/${firestoreDatabaseId}/data`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-slate-700 text-[11px] font-semibold"
              >
                Open Firestore Data Console
              </a>
              <a
                href={`https://console.firebase.google.com/project/${firebaseProjectId}/authentication/settings`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-slate-700 text-[11px] font-semibold"
              >
                Authorized Domains Settings
              </a>
            </div>

            {typeof window !== 'undefined' && (
              <div className="pt-2 border-t border-rose-200/70 space-y-2">
                <div className="text-[11px] font-semibold text-slate-800">
                  Access From Other Devices &amp; Browsers
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const url = window.location.origin;
                      void navigator.clipboard?.writeText(url).then(
                        () => onNotify?.(`Copied app link: ${url}`, 'success'),
                        () => onNotify?.(`Share this link: ${url}`, 'info')
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-slate-700 text-[11px] font-semibold cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-red-600" />
                    Copy App Link
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const host = window.location.hostname;
                      void navigator.clipboard?.writeText(host).then(
                        () => onNotify?.(`Copied domain: ${host}`, 'success'),
                        () => onNotify?.(`Domain: ${host}`, 'info')
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-slate-700 text-[11px] font-semibold cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-slate-500" />
                    Copy Domain ({window.location.hostname})
                  </button>
                </div>
                <p className="text-[10px] text-slate-600 leading-relaxed">
                  For staff to sign in from any device, enable <strong>Email/Password</strong> in Firebase Authentication → Sign-in method and add your live domain under Authorized Domains. When hosting externally (e.g. Vercel), set{' '}
                  <code className="font-mono bg-white px-1 py-0.5 rounded border border-rose-200 text-slate-800">
                    VITE_FIREBASE_DATABASE_ID={firestoreDatabaseId}
                  </code>.
                </p>
              </div>
            )}
          </section>

          {/* Save System Settings (Bottom Right) */}
          <div className="flex justify-end pt-1">
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              <Save className="w-4 h-4" />
              Save System Settings
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: Alerts & Reorder */}
      {tab === 'alerts' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="bg-white border border-gray-200 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-500">Stock Valuation (Cost)</div>
              <div className="font-mono text-base font-bold tabular-nums text-slate-900 mt-1">
                {formatGHS(valuation.costValue)}
              </div>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-500">Stock Valuation (Retail)</div>
              <div className="font-mono text-base font-bold tabular-nums text-red-700 mt-1">
                {formatGHS(valuation.retailValue)}
              </div>
            </div>
            <div className="bg-white border border-gray-200 rounded-xl p-3.5">
              <div className="text-[11px] text-slate-500">Total Recorded Sales</div>
              <div className="font-mono text-base font-bold tabular-nums text-slate-900 mt-1">
                {formatGHS(valuation.totalRevenue)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                {valuation.salesCount} completed invoices
              </div>
            </div>
            <div className="bg-white border border-red-200 rounded-xl p-3.5">
              <div className="text-[11px] text-red-700 font-medium">Active Alerts</div>
              <div className="font-mono text-base font-bold tabular-nums text-red-700 mt-1">
                {lowStockItems.length}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Low stock or nearing expiry
              </div>
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <AlertTriangle className="w-4 h-4 text-red-600" />
                <span>Low-Stock &amp; Expiry Action Queue</span>
              </div>
              <button
                type="button"
                onClick={onGoToInventory}
                className="text-xs font-semibold text-red-700 hover:underline cursor-pointer"
              >
                Open Full Inventory
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left border-collapse text-xs">
                <thead className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="py-2 pl-4 pr-2">SKU</th>
                    <th className="py-2 px-2">Spare Part</th>
                    <th className="py-2 px-2">Batch #</th>
                    <th className="py-2 px-2 text-right">Stock / Threshold</th>
                    <th className="py-2 px-2">Alert Reason</th>
                    <th className="py-2 pl-2 pr-4 text-right">Quick Reorder</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {lowStockItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        All spare part batches are currently above threshold levels.
                      </td>
                    </tr>
                  ) : (
                    lowStockItems.map((part) => {
                      const out = part.stockPieces <= 0;
                      const low = part.stockPieces <= part.lowStockThreshold;
                      const exp = isExpiringSoon(part.expiryDate);
                      return (
                        <tr key={part.id} className="hover:bg-red-50/20">
                          <td className="py-2 pl-4 pr-2 font-mono font-semibold text-slate-800">
                            {part.sku}
                          </td>
                          <td className="py-2 px-2 font-medium text-slate-900">
                            {part.name}
                          </td>
                          <td className="py-2 px-2 font-mono text-[11px] text-slate-600">
                            {part.batchNumber}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">
                            <span
                              className={
                                out || low ? 'font-bold text-red-700' : 'text-slate-900'
                              }
                            >
                              {part.stockPieces}
                            </span>{' '}
                            <span className="text-slate-400">
                              / {part.lowStockThreshold}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-[11px] font-semibold text-red-700">
                            {out
                              ? 'Out of stock'
                              : low && exp
                                ? `Low stock · Exp ${part.expiryDate}`
                                : low
                                  ? 'Below threshold'
                                  : `Expiring ${part.expiryDate}`}
                          </td>
                          <td className="py-2 pl-2 pr-4 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                onQuickRestock(part.id, Math.max(part.packSize * 2, 12))
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />+{Math.max(part.packSize * 2, 12)}{' '}
                              {part.unitLabel}s
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Customers */}
      {tab === 'customers' && (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800">
              Customer Accounts &amp; Custom Pricing Tiers
            </span>
            <button
              type="button"
              onClick={openNewCustomer}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add Customer
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-left border-collapse text-xs">
              <thead className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="py-2 pl-4 pr-2">Account Name</th>
                  <th className="py-2 px-2">Company</th>
                  <th className="py-2 px-2">Phone</th>
                  <th className="py-2 px-2">Location / TIN</th>
                  <th className="py-2 px-2">Pricing Tier</th>
                  <th className="py-2 px-2 text-right">Credit Limit (GHS)</th>
                  <th className="py-2 pl-2 pr-4 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-red-50/20">
                    <td className="py-2 pl-4 pr-2 font-semibold text-slate-900">{c.name}</td>
                    <td className="py-2 px-2 text-slate-700">{c.company || '—'}</td>
                    <td className="py-2 px-2 font-mono text-[11px] text-slate-700">
                      {c.phone || '—'}
                    </td>
                    <td className="py-2 px-2 text-[11px] text-slate-600">
                      {c.location || '—'}
                      {c.tin ? ` · TIN: ${c.tin}` : ''}
                    </td>
                    <td className="py-2 px-2 text-[11px] font-semibold text-red-700">
                      {getTierLabel(c.tier)} ({c.discountPercent}%)
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-800">
                      {formatGHS(c.creditLimit, false)}
                    </td>
                    <td className="py-2 pl-2 pr-4 text-right">
                      <button
                        type="button"
                        onClick={() => openEditCustomer(c)}
                        className="px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 text-slate-700 text-[11px] font-medium cursor-pointer"
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: Sales Ledger */}
      {tab === 'sales' && (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800">
              Complete Sales Ledger
            </span>
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={saleSearch}
                onChange={(e) => setSaleSearch(e.target.value)}
                placeholder="Search invoice, customer, MoMo ref..."
                className="w-full pl-8 pr-2.5 py-1 border border-gray-300 rounded-lg text-xs bg-white"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-left border-collapse text-xs">
              <thead className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="py-2 pl-4 pr-2">Invoice #</th>
                  <th className="py-2 px-2">Date/Time</th>
                  <th className="py-2 px-2">Customer</th>
                  <th className="py-2 px-2">Tender</th>
                  <th className="py-2 px-2 text-right">Total (GHS)</th>
                  <th className="py-2 px-2">Status</th>
                  <th className="py-2 pl-2 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredSales.map((sale) => (
                  <tr
                    key={sale.id}
                    className={`hover:bg-red-50/20 ${
                      sale.status === 'voided' ? 'opacity-60 bg-gray-50' : ''
                    }`}
                  >
                    <td className="py-2 pl-4 pr-2 font-mono font-semibold text-slate-900">
                      {sale.invoiceNumber}
                    </td>
                    <td className="py-2 px-2 font-mono text-[11px] text-slate-600">
                      {formatShortDateTime(sale.recordedAt)}
                    </td>
                    <td className="py-2 px-2 text-slate-800">{sale.customerName}</td>
                    <td className="py-2 px-2 text-[11px] text-slate-700 uppercase">
                      {sale.paymentMethod}
                      {sale.momoRef ? ` · ${sale.momoRef}` : ''}
                    </td>
                    <td className="py-2 px-2 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatGHS(sale.total, false)}
                    </td>
                    <td className="py-2 px-2 text-[11px] font-semibold">
                      <span
                        className={
                          sale.status === 'completed' ? 'text-emerald-700' : 'text-red-700'
                        }
                      >
                        {sale.status === 'completed' ? 'Completed' : 'Voided'}
                      </span>
                    </td>
                    <td className="py-2 pl-2 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onViewReceipt(sale)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-300 bg-white hover:bg-gray-100 text-slate-700 text-[11px] cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          Receipt
                        </button>
                        {sale.status === 'completed' && (
                          <button
                            type="button"
                            onClick={() => onVoidSale(sale.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-red-200 bg-white hover:bg-red-50 text-red-700 text-[11px] cursor-pointer"
                          >
                            <Ban className="w-3 h-3" />
                            Void
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: Quantity Discounts */}
      {tab === 'discounts' && (
        <div className="bg-white border border-gray-200 rounded-xl p-5 max-w-2xl space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Wholesale Quantity Discount Tiers
              </h2>
              <p className="text-[11px] text-slate-500">
                Configure recommended volume discounts for heavy-duty fleet and carton purchases.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSaveAllSettings()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Save Tiers
            </button>
          </div>
          <div className="space-y-2">
            {profile.bulkTiers.map((tier, idx) => (
              <div
                key={idx}
                className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-center bg-gray-50 border border-gray-200 rounded-lg p-2.5 text-xs"
              >
                <div className="col-span-2 sm:col-span-5">
                  <label className="block text-[10px] text-slate-500 mb-0.5">Tier Label</label>
                  <input
                    value={tier.label}
                    onChange={(e) => {
                      const next = [...profile.bulkTiers];
                      next[idx] = { ...next[idx], label: e.target.value };
                      setProfile({ ...profile, bulkTiers: next });
                    }}
                    className="w-full px-2 py-1 border border-gray-300 rounded bg-white"
                  />
                </div>
                <div className="col-span-1 sm:col-span-3">
                  <label className="block text-[10px] text-slate-500 mb-0.5">Min Qty</label>
                  <input
                    type="number"
                    min={1}
                    value={tier.minQty}
                    onChange={(e) => {
                      const next = [...profile.bulkTiers];
                      next[idx] = { ...next[idx], minQty: Number(e.target.value) || 1 };
                      setProfile({ ...profile, bulkTiers: next });
                    }}
                    className="w-full px-2 py-1 border border-gray-300 rounded bg-white font-mono"
                  />
                </div>
                <div className="col-span-1 sm:col-span-4">
                  <label className="block text-[10px] text-slate-500 mb-0.5">Discount %</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={tier.discountPct}
                    onChange={(e) => {
                      const next = [...profile.bulkTiers];
                      next[idx] = { ...next[idx], discountPct: Number(e.target.value) || 0 };
                      setProfile({ ...profile, bulkTiers: next });
                    }}
                    className="w-full px-2 py-1 border border-gray-300 rounded bg-white font-mono"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: SMS & Email Alerts */}
      {tab === 'notifications' && (
        <div className="bg-white border border-gray-200 rounded-xl p-5 max-w-2xl space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                SMS &amp; Email Notification Rules
              </h2>
              <p className="text-[11px] text-slate-500">
                Toggle automated operational alert preferences for branch managers.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSaveAllSettings()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              Save Rules
            </button>
          </div>
          <div className="divide-y divide-gray-100 text-xs">
            {(
              [
                {
                  key: 'smsLowStock',
                  title: 'Low-Stock SMS Alert',
                  desc: 'Trigger alert when any batch drops below reorder threshold.',
                },
                {
                  key: 'smsShiftClose',
                  title: 'Shift Closing Summary SMS',
                  desc: 'Prepare closing cash variance notice when cashier closes shift.',
                },
                {
                  key: 'emailDailyReport',
                  title: 'Daily Sales Digest Email',
                  desc: 'Summary of invoiced totals, MoMo collections, and operating expenses.',
                },
                {
                  key: 'emailLargeDiscount',
                  title: 'High Discount Override Alert',
                  desc: 'Flag invoices exceeding the manager discount threshold.',
                },
              ] as const
            ).map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between gap-3 py-3 cursor-pointer"
              >
                <div>
                  <div className="font-semibold text-slate-900">{item.title}</div>
                  <div className="text-[11px] text-slate-500">{item.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={profile[item.key]}
                  onChange={(e) =>
                    setProfile({ ...profile, [item.key]: e.target.checked })
                  }
                  className="accent-red-600 w-4 h-4 shrink-0"
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Customer Modal */}
      {customerModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-2.5 sm:p-4">
          <form
            onSubmit={handleCustomerSubmit}
            className="bg-white border border-gray-200 rounded-xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[92dvh]"
          >
            <div className="bg-white border-b border-gray-200 text-slate-900 px-4 py-3 flex items-center justify-between shrink-0">
              <h2 className="text-sm font-semibold">
                {editingCustId ? 'Edit Customer Account' : 'Add Wholesale Customer'}
              </h2>
              <button
                type="button"
                onClick={() => setCustomerModalOpen(false)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">
                  Contact Name *
                </label>
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={custDraft.name}
                  onChange={(e) => setCustDraft({ ...custDraft, name: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">
                  Company / Workshop
                </label>
                <input
                  maxLength={120}
                  value={custDraft.company}
                  onChange={(e) =>
                    setCustDraft({ ...custDraft, company: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Phone</label>
                <input
                  maxLength={40}
                  value={custDraft.phone}
                  onChange={(e) => setCustDraft({ ...custDraft, phone: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Location</label>
                <input
                  maxLength={120}
                  value={custDraft.location}
                  onChange={(e) =>
                    setCustDraft({ ...custDraft, location: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">TIN</label>
                <input
                  maxLength={40}
                  value={custDraft.tin}
                  onChange={(e) => setCustDraft({ ...custDraft, tin: e.target.value })}
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Pricing Tier
                </label>
                <select
                  value={custDraft.tier}
                  onChange={(e) =>
                    setCustDraft({
                      ...custDraft,
                      tier: e.target.value as PricingTier,
                    })
                  }
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
                >
                  <option value="retail">Retail</option>
                  <option value="wholesale">Wholesale</option>
                  <option value="fleet">Fleet</option>
                  <option value="distributor">Distributor</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Tier Discount %
                </label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={custDraft.discountPercent}
                  onChange={(e) =>
                    setCustDraft({
                      ...custDraft,
                      discountPercent: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Credit Limit (GHS)
                </label>
                <input
                  type="number"
                  min={0}
                  value={custDraft.creditLimit}
                  onChange={(e) =>
                    setCustDraft({
                      ...custDraft,
                      creditLimit: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg font-mono"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCustomerModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg border border-gray-300 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Customer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirmation Modal for Safe Merge Restore */}
      {pendingRestore && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-white border border-gray-200 rounded-xl shadow-xl w-full max-w-md overflow-hidden max-h-[92dvh] flex flex-col">
            <div className="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Confirm Non-Destructive Backup Merge
              </h2>
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 text-xs text-slate-700 space-y-2.5">
              <p>
                Schema v{pendingRestore.schemaVersion} snapshot validated. Existing records will
                <strong> not</strong> be deleted or overwritten — only missing IDs will be added.
              </p>
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 grid grid-cols-2 gap-1.5 text-[11px]">
                {Object.entries(pendingRestore.counts).map(([key, count]) => (
                  <div key={key} className="flex justify-between">
                    <span className="capitalize text-slate-600">{key}</span>
                    <span className="font-bold text-slate-900 tabular-nums">{count}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="px-3.5 py-1.5 rounded-lg border border-gray-300 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmMergeRestore}
                className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Merge Backup Safely
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Local Profile Preferences Reset / Backup-First Wipe */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-2.5 sm:p-4">
          <div className="bg-white border border-red-200 rounded-xl shadow-xl w-full max-w-sm overflow-hidden max-h-[92dvh] flex flex-col">
            <div className="bg-white border-b border-gray-200 px-4 py-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-red-700">
                {confirmModal === 'wipe-clean'
                  ? 'Confirm Clean System Wipe'
                  : 'Reset Local Letterhead Preferences'}
              </h2>
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 text-xs text-slate-700 space-y-2">
              <p>
                {confirmModal === 'wipe-clean'
                  ? isSignedIn
                    ? 'A full JSON backup will download automatically first. Then ALL products, customers, sales, shifts, quotations, expenses, services, held carts, staff, customer payments, and audit logs will be permanently cleared from BOTH this device and Firebase Firestore (keeping your Admin login and Walk-in Customer ready). Requires the Admin account.'
                    : 'A full JSON backup will download automatically first. Then all local records on this device will be cleared (keeping your Admin login and Walk-in Customer). Connect Firebase Sync as Admin to also clear cloud database records.'
                  : 'This resets only local letterhead, MoMo, bank, discount tier, and alert preferences to defaults. Your sales, inventory, customers, quotations, expenses, and audit logs will remain untouched.'}
              </p>
            </div>
            <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end gap-2">
              <button
                type="button"
                disabled={isWiping}
                onClick={() => setConfirmModal(null)}
                className="px-3.5 py-1.5 rounded-lg border border-gray-300 text-xs font-medium text-slate-700 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isWiping}
                onClick={() => void handleConfirmAction()}
                className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {confirmModal === 'wipe-clean'
                  ? isWiping
                    ? 'Clearing System...'
                    : isSignedIn
                      ? 'Backup & Clear Everything'
                      : 'Backup & Clear Local'
                  : 'Reset Preferences'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
