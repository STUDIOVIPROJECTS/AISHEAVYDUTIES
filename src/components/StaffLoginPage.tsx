import { useState } from 'react';
import { Cloud, CloudOff, Eye, EyeOff, Lock, LockOpen, User } from 'lucide-react';
import {
  checkPinLockout,
  recordPinFailure,
  verifyStaffPin,
  type PinAttemptState,
} from '../lib/security';
import type { StaffMember } from '../types/pos';
import type { NotifyFn } from './ToastContainer';

interface StaffLoginPageProps {
  branchName: string;
  staff: StaffMember[];
  cloudConnected?: boolean;
  cloudUserEmail?: string | null;
  onConnectCloudSync?: () => void;
  onLoginSuccess: (
    member: StaffMember,
    verifiedPin?: string,
    needsHashUpgrade?: boolean
  ) => void;
  onNotify?: NotifyFn;
}

export function StaffLoginPage({
  branchName: _branchName,
  staff,
  cloudConnected = false,
  cloudUserEmail = null,
  onConnectCloudSync,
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
  const [attempts, setAttempts] = useState<Record<string, PinAttemptState>>({});
  const [error, setError] = useState('');

  const showError = (message: string, title = 'Login Failed') => {
    if (onNotify) {
      onNotify(message, 'error', { title, dedupeKey: 'staff-login-error' });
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

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (activeStaffList.length === 0) {
      showError('No active staff account found.');
      return;
    }

    const member = resolveStaffMember();
    if (!member) {
      showError('Staff username not found. Click the user icon to pick an account.');
      return;
    }

    const lockStatus = checkPinLockout(attempts[member.id]);
    if (lockStatus.locked) {
      showError(`Too many failed attempts. Try again in ${lockStatus.remainingSeconds}s.`, 'Account Locked');
      setPin('');
      return;
    }

    if (!pin.trim()) {
      showError('Please enter your password or PIN.', 'Missing Password');
      return;
    }

    setIsVerifying(true);
    try {
      const result = await verifyStaffPin(pin, member);
      if (result.valid) {
        setError('');
        setAttempts((prev) => {
          const next = { ...prev };
          delete next[member.id];
          return next;
        });
        const cleanPin = pin.trim();
        setPin('');
        onLoginSuccess(member, cleanPin, result.needsUpgrade);
        return;
      }

      const nextState = recordPinFailure(attempts[member.id]);
      setAttempts((prev) => ({ ...prev, [member.id]: nextState }));
      const nextLock = checkPinLockout(nextState);
      if (nextLock.locked) {
        showError(`Account temporarily locked for ${nextLock.remainingSeconds}s.`, 'Account Locked');
      } else {
        showError('Invalid username or password.');
      }
      setPin('');
    } finally {
      setIsVerifying(false);
    }
  };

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

        {/* Username Pill with Left Overlapping White Circle */}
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
            placeholder="Username"
            aria-label="Username"
            className="w-full h-[52px] sm:h-[54px] rounded-full bg-white/35 hover:bg-white/40 focus:bg-white/45 pl-[70px] sm:pl-[78px] pr-5 sm:pr-6 text-base sm:text-[15px] font-medium text-[#3B0A0A] placeholder:text-[#3B0A0A]/65 outline-none focus:ring-2 focus:ring-white/60 transition"
          />

          <button
            type="button"
            onClick={() => setShowAccountsMenu((open) => !open)}
            title="Select staff account"
            aria-label="Select staff account"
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
                    setUsername(member.fullName);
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

        {/* Password / PIN Pill with Right Overlapping White Circle */}
        <div className="relative w-full">
          <input
            type={showPin ? 'text' : 'password'}
            inputMode="numeric"
            autoComplete="current-password"
            value={pin}
            onChange={(e) => {
              setError('');
              setPin(e.target.value.slice(0, 12));
            }}
            placeholder="Password"
            aria-label="Password"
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

        {onConnectCloudSync && (
          <div className="mt-5 flex justify-center">
            {cloudConnected ? (
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 text-white/95 text-[11px] font-medium">
                <Cloud className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-[260px]">
                  Cloud Sync Active{cloudUserEmail ? ` · ${cloudUserEmail}` : ''}
                </span>
              </div>
            ) : (
              <button
                type="button"
                onClick={onConnectCloudSync}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-black/20 hover:bg-black/30 text-white/90 text-[11px] font-medium transition cursor-pointer"
              >
                <CloudOff className="w-3.5 h-3.5 shrink-0" />
                <span>Connect Google Cloud Sync</span>
              </button>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
