import { useState } from 'react';
import { Eye, EyeOff, Lock, LockOpen, MailCheck, RefreshCw, User } from 'lucide-react';
import {
  reloadCurrentUser,
  resendCurrentUserVerification,
  sendStaffPasswordReset,
  signInWithEmailPassword,
  signOutUser,
  type User as FirebaseUser,
} from '../lib/firebase';
import {
  checkPinLockout,
  recordPinFailure,
  verifyStaffPin,
  type PinAttemptState,
} from '../lib/security';
import { findStaffMemberByEmail } from '../lib/storeService';
import type { StaffMember } from '../types/pos';
import type { NotifyFn } from './ToastContainer';

interface StaffLoginPageProps {
  branchName: string;
  sharedStoreId: string;
  cloudConnected: boolean;
  staff: StaffMember[];
  onLoginSuccess: (
    member: StaffMember,
    verifiedPin?: string,
    needsHashUpgrade?: boolean
  ) => void;
  onNotify?: NotifyFn;
}

const BOOTSTRAP_ADMIN_EMAIL = '2026appmail@gmail.com';

export function StaffLoginPage({
  branchName: _branchName,
  sharedStoreId,
  cloudConnected,
  staff,
  onLoginSuccess,
  onNotify,
}: StaffLoginPageProps) {
  const activeStaffList = staff.filter((m) => m.status === 'active' && !m.archived);
  const [username, setUsername] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [showAccountsMenu, setShowAccountsMenu] = useState(false);
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(
    null
  );
  const [attempts, setAttempts] = useState<Record<string, PinAttemptState>>({});
  const [error, setError] = useState('');

  const showError = (message: string, title = 'Login Failed') => {
    if (onNotify) {
      onNotify(message, 'error', { title, dedupeKey: 'staff-login-error' });
    } else {
      setError(message);
    }
  };

  const showInfo = (message: string, title = 'Account Info') => {
    if (onNotify) {
      onNotify(message, 'info', { title, durationMs: 6500 });
    } else {
      setError(message);
    }
  };

  const resolveStaffMember = (): StaffMember | undefined => {
    if (selectedId) {
      const byId = activeStaffList.find((m) => m.id === selectedId);
      if (byId) return byId;
    }
    const q = username.trim().toLowerCase();
    if (!q) return activeStaffList[0];
    return activeStaffList.find(
      (m) =>
        m.fullName.toLowerCase() === q ||
        m.email.toLowerCase() === q ||
        m.role.toLowerCase() === q ||
        m.fullName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q)
    );
  };

  const resolveStaffForVerifiedAuthUser = async (
    authUser: FirebaseUser,
    fallbackEmail: string
  ): Promise<StaffMember | null> => {
    const email = (authUser.email || fallbackEmail).trim().toLowerCase();
    let matched: StaffMember | null = null;

    try {
      matched = await findStaffMemberByEmail(sharedStoreId, email);
    } catch {
      matched = null;
    }

    if (!matched) {
      matched =
        staff.find(
          (m) => !m.archived && m.email.trim().toLowerCase() === email
        ) ?? null;
    }

    if (!matched && email === BOOTSTRAP_ADMIN_EMAIL) {
      matched =
        activeStaffList.find((m) => m.role === 'Admin') ??
        activeStaffList[0] ??
        null;
    }

    return matched;
  };

  const completeVerifiedEmailLogin = async (
    authUser: FirebaseUser,
    fallbackEmail: string
  ) => {
    const matched = await resolveStaffForVerifiedAuthUser(authUser, fallbackEmail);
    if (!matched) {
      await signOutUser().catch(() => undefined);
      showError(
        `No staff profile found for ${authUser.email ?? fallbackEmail}. Ask an Admin to add this email in Staff Management.`,
        'Profile Not Found'
      );
      return;
    }
    if (matched.status !== 'active' || matched.archived) {
      await signOutUser().catch(() => undefined);
      showError('This staff account is inactive. Contact an Admin.', 'Account Disabled');
      return;
    }

    setPendingVerificationEmail(null);
    setError('');
    setPin('');
    onLoginSuccess(matched);
  };

  const formatAuthError = (err: unknown): { title: string; message: string } => {
    const code = (err as { code?: string })?.code ?? '';
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-email'
    ) {
      return {
        title: 'Invalid Credentials',
        message: 'Incorrect email or password. Check your details or use Forgot password.',
      };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        title: 'Email Sign-In Disabled',
        message:
          'Enable Email/Password in Firebase Console → Authentication → Sign-in method to allow new-browser login.',
      };
    }
    if (code === 'auth/too-many-requests') {
      return {
        title: 'Too Many Attempts',
        message: 'Too many login attempts. Wait a minute or reset your password.',
      };
    }
    if (code === 'auth/network-request-failed') {
      return {
        title: 'Network Unavailable',
        message: 'Check your internet connection and try signing in again.',
      };
    }
    return {
      title: 'Sign-In Failed',
      message: err instanceof Error ? err.message : 'Unable to sign in with email and password.',
    };
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const rawIdentifier = username.trim();
    const isEmailInput = rawIdentifier.includes('@');
    const localMember = resolveStaffMember();
    const attemptKey = localMember?.id || rawIdentifier.toLowerCase() || 'default';

    const lockStatus = checkPinLockout(attempts[attemptKey]);
    if (lockStatus.locked) {
      showError(
        `Too many failed attempts. Try again in ${lockStatus.remainingSeconds}s.`,
        'Account Locked'
      );
      setPin('');
      return;
    }

    if (!pin.trim()) {
      showError('Please enter your password or PIN.', 'Missing Password');
      return;
    }

    // Fast terminal switch: short numeric PIN when this staff member is already synced on this device
    if (
      localMember &&
      pin.trim().length < 6 &&
      (cloudConnected || !isEmailInput)
    ) {
      setIsVerifying(true);
      try {
        const result = await verifyStaffPin(pin, localMember);
        if (result.valid) {
          setError('');
          setAttempts((prev) => {
            const next = { ...prev };
            delete next[attemptKey];
            return next;
          });
          const cleanPin = pin.trim();
          setPin('');
          onLoginSuccess(localMember, cleanPin, result.needsUpgrade);
          return;
        }
        const nextState = recordPinFailure(attempts[attemptKey]);
        setAttempts((prev) => ({ ...prev, [attemptKey]: nextState }));
        const nextLock = checkPinLockout(nextState);
        if (nextLock.locked) {
          showError(
            `Account temporarily locked for ${nextLock.remainingSeconds}s.`,
            'Account Locked'
          );
        } else {
          showError('Invalid username or PIN.');
        }
        setPin('');
        return;
      } finally {
        setIsVerifying(false);
      }
    }

    // New-browser / Email + Password authentication (no Google Sign-In required)
    if (isEmailInput) {
      if (pin.length < 6) {
        showError(
          'Cloud login passwords are at least 6 characters. (On a synced terminal, select your profile to use a 4–8 digit Fast PIN.)',
          'Password Too Short'
        );
        return;
      }

      setIsVerifying(true);
      try {
        const authUser = await signInWithEmailPassword(rawIdentifier, pin);
        if (!authUser.emailVerified) {
          setPendingVerificationEmail(authUser.email || rawIdentifier);
          setPin('');
          return;
        }
        setAttempts((prev) => {
          const next = { ...prev };
          delete next[attemptKey];
          return next;
        });
        await completeVerifiedEmailLogin(authUser, rawIdentifier);
        return;
      } catch (err) {
        const nextState = recordPinFailure(attempts[attemptKey]);
        setAttempts((prev) => ({ ...prev, [attemptKey]: nextState }));
        const { title, message } = formatAuthError(err);
        showError(message, title);
        setPin('');
        return;
      } finally {
        setIsVerifying(false);
      }
    }

    // Username lookup on local device
    if (activeStaffList.length === 0 || !localMember) {
      showError(
        cloudConnected
          ? 'Staff username not found. Click the user icon to pick an account.'
          : 'Account not cached on this browser yet. Enter your Work Email and Password to sign in.',
        'Account Not Found'
      );
      return;
    }

    setIsVerifying(true);
    try {
      const result = await verifyStaffPin(pin, localMember);
      if (result.valid) {
        setError('');
        setAttempts((prev) => {
          const next = { ...prev };
          delete next[attemptKey];
          return next;
        });
        const cleanPin = pin.trim();
        setPin('');
        onLoginSuccess(localMember, cleanPin, result.needsUpgrade);
        return;
      }

      const nextState = recordPinFailure(attempts[attemptKey]);
      setAttempts((prev) => ({ ...prev, [attemptKey]: nextState }));
      const nextLock = checkPinLockout(nextState);
      if (nextLock.locked) {
        showError(
          `Account temporarily locked for ${nextLock.remainingSeconds}s.`,
          'Account Locked'
        );
      } else {
        showError('Invalid username or password.');
      }
      setPin('');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleRefreshVerification = async () => {
    setIsVerifying(true);
    try {
      const reloaded = await reloadCurrentUser();
      if (reloaded && reloaded.emailVerified) {
        await completeVerifiedEmailLogin(reloaded, pendingVerificationEmail || '');
      } else {
        showInfo(
          'Email not verified yet. Open the verification link in your inbox, then click Refresh & Continue.',
          'Waiting for Verification'
        );
      }
    } catch (err) {
      showError(
        err instanceof Error ? err.message : 'Could not check verification status.'
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const handleResendVerification = async () => {
    setIsVerifying(true);
    try {
      await resendCurrentUserVerification();
      if (onNotify) {
        onNotify(
          `Verification email re-sent to ${pendingVerificationEmail ?? 'your inbox'}.`,
          'success'
        );
      }
    } catch (err) {
      showError(
        err instanceof Error ? err.message : 'Wait a moment before resending the email.'
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const handleCancelVerification = async () => {
    await signOutUser().catch(() => undefined);
    setPendingVerificationEmail(null);
    setError('');
  };

  const handleForgotPassword = async () => {
    const email = username.trim();
    if (!email.includes('@')) {
      showInfo(
        'Enter your Work Email in the first box above, then click Forgot password.',
        'Enter Work Email'
      );
      return;
    }
    setIsResettingPassword(true);
    try {
      await sendStaffPasswordReset(email);
      if (onNotify) {
        onNotify(`Password reset link sent to ${email}. Check your inbox.`, 'success');
      }
    } catch (err) {
      const { title, message } = formatAuthError(err);
      showError(message, title);
    } finally {
      setIsResettingPassword(false);
    }
  };

  if (pendingVerificationEmail) {
    return (
      <div className="min-h-[100dvh] w-full flex items-center justify-center p-4 sm:p-6 select-none bg-[linear-gradient(135deg,#DC2626_0%,#DC2626_50%,#991B1B_50%,#7F1D1D_100%)] pb-safe">
        <div className="w-full max-w-[400px] rounded-3xl bg-white p-6 sm:p-7 shadow-2xl text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-red-50 flex items-center justify-center text-[#991B1B]">
            <MailCheck className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-extrabold text-slate-900">
              Verify Your Work Email
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              We sent a verification link to{' '}
              <strong className="text-slate-900">{pendingVerificationEmail}</strong>.
              Click the link in your inbox, then tap Continue below to sync your workspace.
            </p>
          </div>
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              disabled={isVerifying}
              onClick={() => void handleRefreshVerification()}
              className="w-full h-11 rounded-full bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-70"
            >
              <RefreshCw className={`w-4 h-4 ${isVerifying ? 'animate-spin' : ''}`} />
              <span>{isVerifying ? 'Checking...' : "I've Verified — Continue"}</span>
            </button>
            <button
              type="button"
              disabled={isVerifying}
              onClick={() => void handleResendVerification()}
              className="w-full h-10 rounded-full border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer disabled:opacity-70"
            >
              Resend Verification Email
            </button>
            <button
              type="button"
              disabled={isVerifying}
              onClick={() => void handleCancelVerification()}
              className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Back to Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center p-4 sm:p-6 select-none bg-[linear-gradient(135deg,#DC2626_0%,#DC2626_50%,#991B1B_50%,#7F1D1D_100%)] pb-safe">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-[380px] flex flex-col items-center"
        noValidate
      >
        <h1 className="text-white font-extrabold text-[24px] sm:text-[28px] tracking-[0.06em] uppercase mb-8 sm:mb-9 text-center">
          USER LOGIN
        </h1>

        {/* Work Email / Username Pill with Left Overlapping White Circle */}
        <div className="relative w-full mb-6 sm:mb-7">
          <input
            type="text"
            value={username}
            autoComplete="username"
            onChange={(e) => {
              setUsername(e.target.value);
              setSelectedId('');
              setError('');
            }}
            onFocus={() => setShowAccountsMenu(false)}
            placeholder="Work Email or Username"
            aria-label="Work Email or Username"
            className="w-full h-[52px] sm:h-[54px] rounded-full bg-white/35 hover:bg-white/40 focus:bg-white/45 pl-[70px] sm:pl-[78px] pr-5 sm:pr-6 text-base sm:text-[15px] font-medium text-[#3B0A0A] placeholder:text-[#3B0A0A]/65 outline-none focus:ring-2 focus:ring-white/60 transition"
          />

          <button
            type="button"
            onClick={() => setShowAccountsMenu((open) => !open)}
            title="Select cached staff account"
            aria-label="Select cached staff account"
            className="w-[60px] h-[60px] sm:w-[68px] sm:h-[68px] rounded-full bg-white shadow-md hover:bg-red-50 flex items-center justify-center absolute left-0 top-1/2 -translate-y-1/2 transition cursor-pointer"
          >
            <User className="w-6 h-6 sm:w-7 sm:h-7 stroke-[1.6] text-[#991B1B]" />
          </button>

          {showAccountsMenu && (
            <div className="absolute left-0 right-0 top-[62px] sm:top-[64px] z-20 bg-white rounded-2xl shadow-xl border border-red-100 py-1.5 max-h-56 overflow-y-auto">
              {activeStaffList.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => {
                    setUsername(cloudConnected ? member.fullName : member.email);
                    setSelectedId(member.id);
                    setShowAccountsMenu(false);
                    setError('');
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 text-left hover:bg-red-50 flex items-center justify-between transition cursor-pointer"
                >
                  <span className="text-sm font-semibold text-slate-900 truncate">
                    {member.fullName}
                  </span>
                  <span className="text-[11px] font-medium text-red-700 shrink-0 ml-2">
                    {member.role}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Password / Fast PIN Pill with Right Overlapping White Circle */}
        <div className="relative w-full">
          <input
            type={showPin ? 'text' : 'password'}
            autoComplete="current-password"
            value={pin}
            onChange={(e) => {
              setError('');
              setPin(e.target.value.slice(0, 128));
            }}
            placeholder="Password or Fast PIN"
            aria-label="Password or Fast PIN"
            className="w-full h-[52px] sm:h-[54px] rounded-full bg-white/35 hover:bg-white/40 focus:bg-white/45 pl-5 sm:pl-6 pr-[104px] sm:pr-[114px] text-base sm:text-[15px] font-medium text-[#3B0A0A] placeholder:text-[#3B0A0A]/65 outline-none focus:ring-2 focus:ring-white/60 transition"
          />
          <button
            type="button"
            onClick={() => setShowPin((v) => !v)}
            title={showPin ? 'Hide password' : 'Show password'}
            aria-label={showPin ? 'Hide password' : 'Show password'}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#3B0A0A]/80 hover:text-[#3B0A0A] hover:bg-white/25 absolute right-[64px] sm:right-[74px] top-1/2 -translate-y-1/2 transition cursor-pointer"
          >
            {showPin ? (
              <EyeOff className="w-4.5 h-4.5 stroke-[1.9]" />
            ) : (
              <Eye className="w-4.5 h-4.5 stroke-[1.9]" />
            )}
          </button>
          <div
            aria-hidden="true"
            className="w-[60px] h-[60px] sm:w-[68px] sm:h-[68px] rounded-full bg-white shadow-md flex items-center justify-center absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none"
          >
            {showPin ? (
              <LockOpen className="w-6 h-6 sm:w-7 sm:h-7 stroke-[1.6] text-[#991B1B]" />
            ) : (
              <Lock className="w-6 h-6 sm:w-7 sm:h-7 stroke-[1.6] text-[#991B1B]" />
            )}
          </div>
        </div>

        {!onNotify && error && (
          <p
            role="alert"
            className="mt-4 text-xs font-semibold text-white bg-black/25 px-4 py-1.5 rounded-full text-center"
          >
            {error}
          </p>
        )}

        {/* Solid White Pill Login Button */}
        <button
          type="submit"
          disabled={isVerifying}
          className="mt-8 sm:mt-10 w-full h-[52px] sm:h-[54px] rounded-full bg-white hover:bg-red-50 active:scale-[0.99] text-[#991B1B] font-extrabold text-[15px] tracking-[0.06em] uppercase shadow-lg transition cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
        >
          {isVerifying ? 'VERIFYING...' : 'LOGIN'}
        </button>

        <button
          type="button"
          disabled={isResettingPassword}
          onClick={() => void handleForgotPassword()}
          className="mt-4 text-xs font-semibold text-white/85 hover:text-white underline underline-offset-4 transition cursor-pointer disabled:opacity-60"
        >
          {isResettingPassword ? 'Sending reset link...' : 'Forgot password?'}
        </button>
      </form>
    </div>
  );
}
