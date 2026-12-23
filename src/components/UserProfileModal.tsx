import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { StaffMember } from '../types/pos';

interface UserProfileModalProps {
  activeStaff: StaffMember;
  branchName: string;
  authUserEmail?: string | null;
  authHasPasswordProvider?: boolean;
  onChangePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onSendPasswordReset?: (email: string) => Promise<void> | void;
  onOpenAdminBackOffice?: () => void;
  onClose: () => void;
}

export function UserProfileModal({
  activeStaff,
  branchName,
  authUserEmail,
  authHasPasswordProvider = false,
  onChangePassword,
  onSendPasswordReset,
  onOpenAdminBackOffice,
  onClose,
}: UserProfileModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const normalizedStaffEmail = activeStaff.email.trim().toLowerCase();
  const normalizedAuthEmail = (authUserEmail ?? '').trim().toLowerCase();
  const isSameAuthAccount =
    Boolean(normalizedAuthEmail) && normalizedAuthEmail === normalizedStaffEmail;
  const canUpdateDirectly = isSameAuthAccount && authHasPasswordProvider;

  const avatarInitial = (
    activeStaff.fullName.trim()[0] ||
    activeStaff.role[0] ||
    'U'
  ).toUpperCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!currentPassword) {
      setErrorMsg('Enter your current password.');
      return;
    }
    if (newPassword.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setErrorMsg('New password must be different from your current password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await onChangePassword(currentPassword, newPassword);
      if (res.ok) {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setSuccessMsg('Your password has been updated. Use your new password next time you sign in.');
      } else {
        setErrorMsg(res.error || 'Could not update password. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReset = async () => {
    if (!onSendPasswordReset || !activeStaff.email.trim().includes('@')) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSendingReset(true);
    try {
      await onSendPasswordReset(activeStaff.email.trim());
    } finally {
      setSendingReset(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div className="bg-white border border-gray-200 rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-[#B91C1C] text-white font-bold text-sm flex items-center justify-center shrink-0">
              {avatarInitial}
            </div>
            <div className="min-w-0">
              <h2
                id="profile-modal-title"
                className="text-sm font-bold text-slate-900 truncate"
              >
                {activeStaff.fullName}
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {activeStaff.role} · {activeStaff.branch || branchName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-gray-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Account Info Summary */}
          <div className="rounded-xl bg-slate-50 border border-gray-200 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Work Email</span>
              <span className="font-medium text-slate-900 truncate">{activeStaff.email || '—'}</span>
            </div>
            {activeStaff.phone && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Phone</span>
                <span className="font-mono font-medium text-slate-900">{activeStaff.phone}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Role</span>
              <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                <ShieldCheck className="w-3.5 h-3.5 text-[#B91C1C]" />
                {activeStaff.role}
              </span>
            </div>
          </div>

          {/* Change Password Section */}
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#B91C1C]" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Change Password
              </h3>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{successMsg}</span>
              </div>
            )}

            {canUpdateDirectly ? (
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Current Password
                  </label>
                  <div className="relative">
                    <input
                      type={showCurrent ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      className="w-full pl-3 pr-9 py-2 border border-gray-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-[#B91C1C]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrent((v) => !v)}
                      aria-label={showCurrent ? 'Hide current password' : 'Show current password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      type={showNew ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full pl-3 pr-9 py-2 border border-gray-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-[#B91C1C]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNew((v) => !v)}
                      aria-label={showNew ? 'Hide new password' : 'Show new password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <input
                      type={showConfirm ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="w-full pl-3 pr-9 py-2 border border-gray-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-[#B91C1C]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((v) => !v)}
                      aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {onSendPasswordReset && activeStaff.email.includes('@') ? (
                    <button
                      type="button"
                      disabled={sendingReset}
                      onClick={() => void handleSendReset()}
                      className="text-[11px] font-medium text-slate-600 hover:text-[#B91C1C] underline-offset-2 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {sendingReset ? 'Sending reset link...' : 'Forgot current password?'}
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    {submitting ? 'Updating...' : 'Update Password'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-2.5 text-xs text-amber-900">
                <p>
                  {isSameAuthAccount && !authHasPasswordProvider
                    ? 'You are signed in with Google. Change your password directly in your Google Account settings, or send a password reset email if you also have a work email password.'
                    : authUserEmail
                    ? `This browser is connected as ${authUserEmail}. To change the password for ${activeStaff.email}, send a password reset link to your email or sign in directly with your work email and password.`
                    : `Sign in with your work email and password to update it directly, or send a password reset link to ${activeStaff.email}.`}
                </p>
                {onSendPasswordReset && activeStaff.email.includes('@') && (
                  <button
                    type="button"
                    disabled={sendingReset}
                    onClick={() => void handleSendReset()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 font-semibold text-xs cursor-pointer disabled:opacity-60"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    {sendingReset ? 'Sending reset link...' : `Send Reset Link to ${activeStaff.email}`}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 flex items-center justify-between gap-2 shrink-0">
          <div>
            {activeStaff.role === 'Admin' && onOpenAdminBackOffice && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdminBackOffice();
                }}
                className="text-xs font-semibold text-slate-600 hover:text-[#B91C1C] cursor-pointer"
              >
                Admin Back Office
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 text-slate-700 text-xs font-medium cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
