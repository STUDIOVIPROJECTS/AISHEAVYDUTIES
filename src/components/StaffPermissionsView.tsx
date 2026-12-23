import { useState } from 'react';
import {
  Check,
  Plus,
  ShieldCheck,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import { generateSafeId } from '../lib/pricing';
import { createPinCredential } from '../lib/security';
import type {
  AppView,
  StaffMember,
  StaffPermissions,
  StaffRole,
} from '../types/pos';

interface StaffPermissionsViewProps {
  staff: StaffMember[];
  currentStaffId?: string | null;
  onSaveStaff: (member: StaffMember, isNew: boolean, loginPassword?: string) => void;
  onRemoveStaff?: (staffId: string) => void;
  onTogglePermission: (staffId: string, key: keyof StaffPermissions) => void;
  onSendPasswordReset?: (email: string) => Promise<void> | void;
}

const ALL_TABS: Array<{ id: AppView; label: string; chip: string }> = [
  { id: 'dashboard', label: 'Dashboard', chip: 'DASHBOARD' },
  { id: 'pos', label: 'POS Billing', chip: 'POS' },
  { id: 'customers', label: 'Customers', chip: 'CUSTOMERS' },
  { id: 'quotations', label: 'Quotations', chip: 'QUOTATIONS' },
  { id: 'inventory', label: 'Inventory & Stock', chip: 'INVENTORY' },
  { id: 'services', label: 'Services & Pricing', chip: 'SERVICES' },
  { id: 'expenses', label: 'Expenses & Cash', chip: 'EXPENSES' },
  { id: 'reports', label: 'Reports & Analytics', chip: 'REPORTS' },
  { id: 'shift-report', label: 'Daily Report', chip: 'DAILY_REPORT' },
  { id: 'staff', label: 'Staff Management', chip: 'STAFF' },
  { id: 'audit', label: 'Audit Trail', chip: 'AUDIT' },
  { id: 'admin', label: 'Admin Panel', chip: 'ADMIN' },
];

const PERMISSION_LABELS: Array<{ key: keyof StaffPermissions; label: string }> = [
  { key: 'canApplyDiscount', label: 'Apply Discounts' },
  { key: 'canVoidInvoice', label: 'Void Invoices' },
  { key: 'canEditPricing', label: 'Edit Prices' },
  { key: 'canViewCostMargin', label: 'View Cost / Margin' },
  { key: 'canCloseShift', label: 'Close Shift' },
  { key: 'canManageInventory', label: 'Manage Stock' },
  { key: 'canManageExpenses', label: 'Log Expenses' },
  { key: 'canManageStaff', label: 'Manage Staff' },
];

function defaultPermissionsForRole(role: StaffRole): StaffPermissions {
  if (role === 'Admin') {
    return {
      canApplyDiscount: true,
      canVoidInvoice: true,
      canEditPricing: true,
      canViewCostMargin: true,
      canCloseShift: true,
      canManageInventory: true,
      canManageExpenses: true,
      canManageStaff: true,
    };
  }
  if (role === 'Manager') {
    return {
      canApplyDiscount: true,
      canVoidInvoice: true,
      canEditPricing: true,
      canViewCostMargin: true,
      canCloseShift: true,
      canManageInventory: true,
      canManageExpenses: true,
      canManageStaff: false,
    };
  }
  if (role === 'Storekeeper') {
    return {
      canApplyDiscount: false,
      canVoidInvoice: false,
      canEditPricing: false,
      canViewCostMargin: true,
      canCloseShift: false,
      canManageInventory: true,
      canManageExpenses: false,
      canManageStaff: false,
    };
  }
  return {
    canApplyDiscount: true,
    canVoidInvoice: false,
    canEditPricing: false,
    canViewCostMargin: false,
    canCloseShift: true,
    canManageInventory: false,
    canManageExpenses: true,
    canManageStaff: false,
  };
}

function defaultTabsForRole(role: StaffRole): AppView[] {
  if (role === 'Admin') return ALL_TABS.map((t) => t.id);
  if (role === 'Manager') {
    return ALL_TABS.filter((t) => t.id !== 'admin' && t.id !== 'audit').map((t) => t.id);
  }
  if (role === 'Storekeeper') {
    return ['dashboard', 'inventory', 'services', 'quotations'];
  }
  return ['dashboard', 'pos', 'customers', 'quotations', 'expenses', 'shift-report'];
}

function defaultDepartmentForRole(role: StaffRole): string {
  if (role === 'Admin') return 'IT & Systems Support';
  if (role === 'Storekeeper') return 'Inventory & Warehouse';
  return 'General Operations';
}

function getSupportLevelLabel(role: StaffRole): string {
  if (role === 'Manager') return 'manager';
  return 'staff';
}

function getMemberTabs(member: StaffMember): AppView[] {
  if (member.role === 'Admin' && !member.accessibleTabs) {
    return ALL_TABS.map((t) => t.id);
  }
  if (Array.isArray(member.accessibleTabs)) {
    return member.accessibleTabs;
  }
  return ALL_TABS.map((t) => t.id);
}

function hasFullAccess(member: StaffMember): boolean {
  if (member.role === 'Admin' && (!member.accessibleTabs || member.accessibleTabs.length >= ALL_TABS.length)) {
    return true;
  }
  const tabs = getMemberTabs(member);
  return tabs.length >= ALL_TABS.length;
}

export function StaffPermissionsView({
  staff,
  currentStaffId,
  onSaveStaff,
  onRemoveStaff,
  onTogglePermission,
  onSendPasswordReset,
}: StaffPermissionsViewProps) {
  // Add Staff Modal
  const [addOpen, setAddOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [department, setDepartment] = useState('General Operations');
  const [role, setRole] = useState<StaffRole>('Cashier');
  const [loginPassword, setLoginPassword] = useState('');
  const [pinCode, setPinCode] = useState('');
  const [qualityAssigned, setQualityAssigned] = useState(false);
  const [selectedTabs, setSelectedTabs] = useState<AppView[]>(defaultTabsForRole('Cashier'));
  const [addError, setAddError] = useState('');

  // Edit Tabs & Profile Modal
  const [editingMember, setEditingMember] = useState<StaffMember | null>(null);
  const [editTabs, setEditTabs] = useState<AppView[]>([]);
  const [editRole, setEditRole] = useState<StaffRole>('Cashier');
  const [editDept, setEditDept] = useState('');
  const [editQuality, setEditQuality] = useState(false);
  const [editPin, setEditPin] = useState('');
  const [editLoginPassword, setEditLoginPassword] = useState('');
  const [editError, setEditError] = useState('');

  // Remove confirmation modal
  const [confirmRemove, setConfirmRemove] = useState<StaffMember | null>(null);

  const activeAdminCount = staff.filter((m) => m.role === 'Admin' && m.status === 'active').length;

  const openAddModal = () => {
    setFullName('');
    setEmail('');
    setPhone('');
    setRole('Cashier');
    setDepartment('General Operations');
    setLoginPassword('');
    setPinCode('');
    setQualityAssigned(false);
    setSelectedTabs(defaultTabsForRole('Cashier'));
    setAddError('');
    setAddOpen(true);
  };

  const handleRoleChangeInAdd = (nextRole: StaffRole) => {
    setRole(nextRole);
    setDepartment(defaultDepartmentForRole(nextRole));
    setSelectedTabs(defaultTabsForRole(nextRole));
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = fullName.trim();
    const cleanEmail = email.trim();
    if (cleanName.length < 2 || !cleanEmail.includes('@')) {
      setAddError('Full name (min 2 chars) and a valid work email address are required.');
      return;
    }
    if (loginPassword.length < 6) {
      setAddError('Login password must be at least 6 characters for browser sign-in.');
      return;
    }
    const rawPin = pinCode.replace(/\D/g, '').slice(0, 8);
    if (rawPin.length < 4) {
      setAddError('Enter a numeric Fast PIN between 4 and 8 digits.');
      return;
    }
    if (selectedTabs.length === 0) {
      setAddError('Select at least one accessible tab.');
      return;
    }
    const credential = await createPinCredential(rawPin);
    const member: StaffMember = {
      id: generateSafeId('staff'),
      fullName: cleanName.slice(0, 120),
      email: cleanEmail.slice(0, 160),
      phone: phone.trim().slice(0, 40),
      role,
      status: 'active',
      branch: 'Main Branch - Accra',
      department: (department.trim() || defaultDepartmentForRole(role)).slice(0, 80),
      qualityAssigned,
      accessibleTabs: role === 'Admin' ? ALL_TABS.map((t) => t.id) : selectedTabs,
      pinHash: credential.pinHash,
      pinSalt: credential.pinSalt,
      lastActive: new Date().toISOString(),
      permissions: defaultPermissionsForRole(role),
    };
    onSaveStaff(member, true, loginPassword);
    setAddOpen(false);
  };

  const openEditTabs = (member: StaffMember) => {
    setEditingMember(member);
    setEditTabs(getMemberTabs(member));
    setEditRole(member.role);
    setEditDept(member.department || defaultDepartmentForRole(member.role));
    setEditQuality(Boolean(member.qualityAssigned));
    setEditPin('');
    setEditLoginPassword('');
    setEditError('');
  };

  const toggleTabInList = (
    tabId: AppView,
    current: AppView[],
    setter: (next: AppView[]) => void
  ) => {
    setter(current.includes(tabId) ? current.filter((t) => t !== tabId) : [...current, tabId]);
  };

  const handleSaveEditTabs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    if (editTabs.length === 0) {
      setEditError('Select at least one accessible tab.');
      return;
    }
    if (editLoginPassword.length > 0 && editLoginPassword.length < 6) {
      setEditError('Cloud login password must be at least 6 characters.');
      return;
    }

    let updated: StaffMember = {
      ...editingMember,
      role: editRole,
      department: editDept.trim() || defaultDepartmentForRole(editRole),
      qualityAssigned: editQuality,
      accessibleTabs: editTabs,
    };

    const trimmedPin = editPin.replace(/\D/g, '').slice(0, 8);
    if (trimmedPin.length > 0) {
      if (trimmedPin.length < 4) {
        setEditError('New PIN must be 4 to 8 digits.');
        return;
      }
      const cred = await createPinCredential(trimmedPin);
      updated = {
        ...updated,
        pinHash: cred.pinHash,
        pinSalt: cred.pinSalt,
        pinCode: undefined,
      };
    }

    onSaveStaff(updated, false, editLoginPassword || undefined);
    setEditingMember(null);
  };

  const handleConfirmRemove = () => {
    if (!confirmRemove) return;
    if (onRemoveStaff) {
      onRemoveStaff(confirmRemove.id);
    } else {
      onSaveStaff({ ...confirmRemove, status: 'inactive' }, false);
    }
    setConfirmRemove(null);
  };

  const liveEditingMember = editingMember
    ? staff.find((m) => m.id === editingMember.id) ?? editingMember
    : null;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#FFFFFF] sm:bg-[#FAF9F7] overflow-y-auto px-3 py-4 sm:px-6 sm:py-5 gap-5">
      {/* Header Row matching uploaded screenshot */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-xl sm:text-[22px] font-bold text-slate-900 tracking-tight leading-tight">
            Staff Management
          </h1>
          <p className="text-xs sm:text-[13px] text-slate-500 mt-0.5">
            Add staff, assign fast-switch PINs, and choose exactly which tabs each staff member can access
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="h-10 inline-flex items-center justify-center gap-2 px-5 rounded-full bg-[#0B6B3A] hover:bg-[#09552E] text-white text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>Add Staff Member</span>
        </button>
      </div>

      {/* Single Clean Rounded Card Table */}
      <div className="bg-white border border-[#E8E3DC] rounded-2xl overflow-hidden shrink-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left border-collapse">
            <thead>
              <tr className="border-b border-[#EFEBE5] text-xs font-semibold text-slate-700">
                <th className="py-4 pl-6 pr-3 w-[22%]">Staff Member</th>
                <th className="py-4 px-3 w-[17%]">Role</th>
                <th className="py-4 px-3 text-center w-[11%]">
                  <span className="leading-tight block">
                    Quality
                    <br />
                    Status
                  </span>
                </th>
                <th className="py-4 px-3 w-[22%]">Accessible Tabs</th>
                <th className="py-4 px-3 text-center w-[10%]">Fast PIN</th>
                <th className="py-4 px-3 text-center w-[7%]">Status</th>
                <th className="py-4 pl-3 pr-6 text-right w-[11%]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFEBE5]">
              {staff.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-16 px-4 text-center">
                    <div className="text-sm font-semibold text-slate-800">
                      No staff members added yet
                    </div>
                    <p className="text-xs text-slate-500 mt-1 mb-4">
                      Add your first staff member to assign a fast-switch PIN and tab access.
                    </p>
                    <button
                      type="button"
                      onClick={openAddModal}
                      className="h-9 inline-flex items-center gap-1.5 px-4 rounded-full bg-[#0B6B3A] hover:bg-[#09552E] text-white text-xs font-semibold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Staff Member
                    </button>
                  </td>
                </tr>
              ) : (
                staff.map((m) => {
                  const initial = (m.fullName.trim()[0] || 'S').toUpperCase();
                  const full = hasFullAccess(m);
                  const memberTabs = getMemberTabs(m);
                  const deptLabel = m.department || defaultDepartmentForRole(m.role);
                  const supportLabel = getSupportLevelLabel(m.role);
                  const isAssigned = Boolean(m.qualityAssigned ?? (m.role === 'Admin' || m.role === 'Manager'));
                  const isSelf = currentStaffId === m.id;
                  const isLastAdmin = m.role === 'Admin' && m.status === 'active' && activeAdminCount <= 1;
                  const canRemove = !isSelf && !isLastAdmin;

                  return (
                    <tr key={m.id} className="hover:bg-[#FDFCFA] transition-colors align-middle">
                      {/* Staff Member */}
                      <td className="py-5 pl-6 pr-3">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-10 h-10 rounded-full bg-[#F5F2EB] border border-[#E9E4DC] text-slate-800 font-semibold text-sm flex items-center justify-center shrink-0">
                            {initial}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13.5px] font-semibold text-slate-900 truncate max-w-[200px]">
                              {m.fullName}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5 break-words leading-snug">
                              {m.email}
                              {m.phone ? (
                                <>
                                  {' · '}
                                  <span className="tabular-nums">{m.phone}</span>
                                </>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Role */}
                      <td className="py-5 px-3">
                        <span className="inline-block px-3 py-0.5 rounded-full bg-[#ECFDF3] border border-[#BBF7D0] text-[#0B6B3A] text-[11px] font-bold uppercase tracking-wide">
                          {m.role}
                        </span>
                        <div className="text-[11.5px] text-slate-500 mt-1.5 leading-snug">
                          {deptLabel} · Support: {supportLabel}
                        </div>
                      </td>

                      {/* Quality Status */}
                      <td className="py-5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            onSaveStaff({ ...m, qualityAssigned: !isAssigned }, false)
                          }
                          title="Toggle Quality Status assignment"
                          className={`inline-flex items-center justify-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                            isAssigned
                              ? 'bg-[#F5F0FF] border-[#D8B4FE] text-[#7E22CE] hover:bg-[#EDE9FE]'
                              : 'bg-[#F3F4F6] border-[#E5E7EB] text-slate-600 hover:bg-slate-200/70'
                          }`}
                        >
                          {isAssigned && <ShieldCheck className="w-3.5 h-3.5 shrink-0" />}
                          <span>{isAssigned ? 'Assigned' : 'Not Assigned'}</span>
                        </button>
                      </td>

                      {/* Accessible Tabs */}
                      <td className="py-5 px-3">
                        {full ? (
                          <span className="inline-block px-3.5 py-1 rounded-full bg-[#ECFDF3] border border-[#BBF7D0] text-[#0B6B3A] text-xs font-semibold whitespace-nowrap">
                            Full Access (All Tabs)
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {memberTabs.map((tabId) => {
                              const meta = ALL_TABS.find((t) => t.id === tabId);
                              return (
                                <span
                                  key={tabId}
                                  className="inline-block px-2 py-0.5 rounded-md bg-[#FAF6F0] border border-[#E6DFD3] text-slate-700 text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap"
                                >
                                  {meta?.chip ?? tabId.toUpperCase()}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </td>

                      {/* Fast PIN */}
                      <td className="py-5 px-3 text-center">
                        <div className="font-mono text-xs font-semibold text-slate-700 whitespace-nowrap tabular-nums">
                          ••••{' '}
                          <span className="text-slate-600 font-medium">
                            ({m.pinCode ? m.pinCode : m.pinHash ? 'Set' : '—'})
                          </span>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            if (m.status === 'active' && isLastAdmin) return;
                            onSaveStaff(
                              { ...m, status: m.status === 'active' ? 'inactive' : 'active' },
                              false
                            );
                          }}
                          title={
                            m.status === 'active' && isLastAdmin
                              ? 'Cannot disable the last active admin'
                              : 'Toggle active status'
                          }
                          className={`inline-block px-3 py-1 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap ${
                            m.status === 'active'
                              ? 'bg-[#ECFDF3] border-[#BBF7D0] text-[#0B6B3A]'
                              : 'bg-red-50 border-red-200 text-red-700'
                          } ${isLastAdmin && m.status === 'active' ? 'cursor-default' : 'cursor-pointer hover:opacity-85'}`}
                        >
                          {m.status === 'active' ? 'Active' : 'Inactive'}
                        </button>
                      </td>

                      {/* Actions */}
                      <td className="py-5 pl-3 pr-6 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openEditTabs(m)}
                            title={`Edit tabs & details for ${m.fullName}`}
                            aria-label={`Edit tabs & details for ${m.fullName}`}
                            className="w-9 h-9 inline-flex items-center justify-center rounded-xl border border-[#DFD9CE] bg-white hover:bg-[#FAF8F5] text-slate-800 transition-colors cursor-pointer"
                          >
                            <SquarePen className="w-4 h-4 text-slate-600 shrink-0" />
                          </button>
                          <button
                            type="button"
                            disabled={!canRemove}
                            onClick={() => setConfirmRemove(m)}
                            title={
                              isSelf
                                ? 'Cannot remove the currently signed-in account'
                                : isLastAdmin
                                  ? 'Cannot remove the last active Admin'
                                  : `Remove ${m.fullName}`
                            }
                            aria-label={`Remove ${m.fullName}`}
                            className="w-9 h-9 inline-flex items-center justify-center rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] disabled:opacity-45 disabled:cursor-not-allowed text-[#DC2626] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4 shrink-0" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Staff Member Modal */}
      {addOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add staff member"
        >
          <form
            onSubmit={(e) => void handleAddStaff(e)}
            className="bg-white border border-gray-200 rounded-2xl shadow-xl w-full max-w-xl overflow-hidden flex flex-col max-h-[92dvh]"
          >
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-base font-bold text-slate-900">Add Staff Member</h2>
                <p className="text-xs text-slate-500">
                  Assign a fast-switch PIN and choose accessible tabs.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-gray-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              {addError && (
                <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 font-medium">
                  {addError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
                  <input
                    autoFocus
                    required
                    minLength={2}
                    maxLength={120}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Kwame Boateng"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm text-slate-900 focus:outline-none focus:border-[#0B6B3A]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Work Email *</label>
                  <input
                    required
                    type="email"
                    minLength={3}
                    maxLength={160}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="staff@company.com"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm text-slate-900 focus:outline-none focus:border-[#0B6B3A]"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Staff use this email and password to sign in directly on any browser or device.
                  </p>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Login Password (min 6 chars) *
                  </label>
                  <input
                    required
                    type="password"
                    minLength={6}
                    maxLength={128}
                    autoComplete="new-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm text-slate-900 focus:outline-none focus:border-[#0B6B3A]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                  <input
                    maxLength={40}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="024 000 0000"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Fast PIN (4–8 digits) *</label>
                  <input
                    required
                    type="password"
                    inputMode="numeric"
                    minLength={4}
                    maxLength={8}
                    value={pinCode}
                    onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    placeholder="4821"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm font-mono text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Role</label>
                  <select
                    value={role}
                    onChange={(e) => handleRoleChangeInAdd(e.target.value as StaffRole)}
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 bg-white text-sm text-slate-900"
                  >
                    <option value="Cashier">Cashier</option>
                    <option value="Storekeeper">Storekeeper</option>
                    <option value="Manager">Manager</option>
                    <option value="Admin">Admin</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Department</label>
                  <input
                    maxLength={80}
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="General Operations"
                    className="w-full h-10 px-3 rounded-xl border border-gray-200 text-sm text-slate-900"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-gray-200 bg-slate-50/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={qualityAssigned}
                  onChange={(e) => setQualityAssigned(e.target.checked)}
                  className="rounded border-gray-300"
                />
                <span className="font-semibold text-slate-800">
                  Assign Quality Status badge
                </span>
              </label>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="font-semibold text-slate-700">
                    Accessible Tabs ({selectedTabs.length}/{ALL_TABS.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedTabs(ALL_TABS.map((t) => t.id))}
                      className="text-[11px] font-semibold text-[#0B6B3A] hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedTabs(['dashboard'])}
                      className="text-[11px] font-semibold text-slate-500 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ALL_TABS.map((tab) => {
                    const checked = selectedTabs.includes(tab.id);
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => toggleTabInList(tab.id, selectedTabs, setSelectedTabs)}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left text-xs font-semibold transition-colors cursor-pointer ${
                          checked
                            ? 'bg-[#ECFDF3] border-[#BBF7D0] text-[#0B6B3A]'
                            : 'bg-white border-gray-200 text-slate-600 hover:bg-gray-50'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                            checked
                              ? 'bg-[#0B6B3A] border-[#0B6B3A] text-white'
                              : 'border-gray-300 bg-white'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                        <span className="truncate">{tab.chip}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="h-9 px-4 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-5 rounded-full bg-[#0B6B3A] hover:bg-[#09552E] text-white text-xs font-semibold cursor-pointer"
              >
                Save Staff Member
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Tabs & Permissions Modal */}
      {liveEditingMember && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Edit tabs for ${liveEditingMember.fullName}`}
        >
          <form
            onSubmit={(e) => void handleSaveEditTabs(e)}
            className="bg-white border border-gray-200 rounded-2xl shadow-xl w-full max-w-xl overflow-hidden flex flex-col max-h-[92dvh]"
          >
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Edit Access · {liveEditingMember.fullName}
                </h2>
                <p className="text-xs text-slate-500">{liveEditingMember.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-gray-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              {editError && (
                <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-700 font-medium">
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Role</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as StaffRole)}
                    className="w-full h-9 px-3 rounded-xl border border-gray-200 bg-white text-xs text-slate-900"
                  >
                    <option value="Cashier">Cashier</option>
                    <option value="Storekeeper">Storekeeper</option>
                    <option value="Manager">Manager</option>
                    <option value="Admin">Admin</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Department</label>
                  <input
                    maxLength={80}
                    value={editDept}
                    onChange={(e) => setEditDept(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl border border-gray-200 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Reset PIN (optional)</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={editPin}
                    onChange={(e) => setEditPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    placeholder="Leave blank"
                    className="w-full h-9 px-3 rounded-xl border border-gray-200 font-mono text-xs text-slate-900"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl border border-gray-200 bg-slate-50/60 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-800">
                      Browser Login (Email + Password)
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Create an initial login password or email a password reset link.
                    </div>
                  </div>
                  {onSendPasswordReset && (
                    <button
                      type="button"
                      onClick={() => void onSendPasswordReset(liveEditingMember.email)}
                      className="h-8 px-3 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-[11px] font-semibold text-slate-700 shrink-0 cursor-pointer"
                    >
                      Send Reset Email
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  autoComplete="new-password"
                  maxLength={128}
                  value={editLoginPassword}
                  onChange={(e) => setEditLoginPassword(e.target.value)}
                  placeholder="Set new cloud login password (min 6 chars, optional)"
                  className="w-full h-9 px-3 rounded-xl border border-gray-200 bg-white text-xs text-slate-900"
                />
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-xl border border-gray-200 bg-slate-50/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editQuality}
                  onChange={(e) => setEditQuality(e.target.checked)}
                  className="rounded border-gray-300"
                />
                <span className="font-semibold text-slate-800">
                  Quality Status: Assigned
                </span>
              </label>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="font-semibold text-slate-700">
                    Accessible Tabs ({editTabs.length}/{ALL_TABS.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditTabs(ALL_TABS.map((t) => t.id))}
                      className="text-[11px] font-semibold text-[#0B6B3A] hover:underline cursor-pointer"
                    >
                      All Tabs
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditTabs(['dashboard'])}
                      className="text-[11px] font-semibold text-slate-500 hover:underline cursor-pointer"
                    >
                      Dashboard Only
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {ALL_TABS.map((tab) => {
                    const checked = editTabs.includes(tab.id);
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => toggleTabInList(tab.id, editTabs, setEditTabs)}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left text-xs font-semibold transition-colors cursor-pointer ${
                          checked
                            ? 'bg-[#ECFDF3] border-[#BBF7D0] text-[#0B6B3A]'
                            : 'bg-white border-gray-200 text-slate-600 hover:bg-gray-50'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                            checked
                              ? 'bg-[#0B6B3A] border-[#0B6B3A] text-white'
                              : 'border-gray-300 bg-white'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                        <span className="truncate">{tab.chip}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-gray-100">
                <div className="font-semibold text-slate-700 mb-2">
                  Action Permissions
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {PERMISSION_LABELS.map((perm) => {
                    const granted = liveEditingMember.permissions[perm.key];
                    return (
                      <button
                        key={perm.key}
                        type="button"
                        onClick={() => onTogglePermission(liveEditingMember.id, perm.key)}
                        className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-medium cursor-pointer ${
                          granted
                            ? 'bg-[#FAF6F0] border-[#E6DFD3] text-slate-900'
                            : 'bg-white border-gray-200 text-slate-400'
                        }`}
                      >
                        <span>{perm.label}</span>
                        <span className={`text-[10px] font-bold uppercase ${granted ? 'text-[#0B6B3A]' : 'text-slate-400'}`}>
                          {granted ? 'On' : 'Off'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="h-9 px-4 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-5 rounded-full bg-[#0B6B3A] hover:bg-[#09552E] text-white text-xs font-semibold cursor-pointer"
              >
                Save Access
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Remove Staff Confirmation Modal */}
      {confirmRemove && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm remove staff member"
        >
          <div className="bg-white border border-gray-200 rounded-2xl shadow-xl w-full max-w-sm p-5 space-y-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Remove Staff Member?</h2>
              <p className="text-xs text-slate-500 mt-1">
                Remove <strong>{confirmRemove.fullName}</strong> from the staff list? Their historical invoices and audit entries will remain untouched.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRemove(null)}
                className="h-9 px-4 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRemove}
                className="h-9 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Remove Staff
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
