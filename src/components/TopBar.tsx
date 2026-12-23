import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  Cloud,
  Compass,
  LogOut,
  Menu,
  Moon,
  PauseCircle,
  RotateCw,
  Sun,
  User,
  UserCircle2,
  X,
} from 'lucide-react';
import { APP_CONFIG } from '../config/app.config';
import type { AppView, Shift, StaffMember } from '../types/pos';
import { UserProfileModal } from './UserProfileModal';

interface TopBarProps {
  branchName: string;
  cashierName: string;
  activeShift: Shift | null;
  heldCount: number;
  alertCount: number;
  activeStaff: StaffMember | null;
  cloudConnected?: boolean;
  authUserEmail?: string | null;
  authHasPasswordProvider?: boolean;
  onChangePassword?: (
    currentPassword: string,
    newPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onSendPasswordReset?: (email: string) => Promise<void> | void;
  onConnectCloudSync?: () => void;
  onOpenHeldCarts: () => void;
  onOpenMobileNav?: () => void;
  onNavigate: (view: AppView) => void;
  onSignOut: () => void;
  onBrandSecretTrigger?: () => void;
}

export function TopBar({
  branchName,
  cashierName,
  activeShift,
  heldCount,
  alertCount,
  activeStaff,
  cloudConnected = false,
  authUserEmail,
  authHasPasswordProvider = false,
  onChangePassword,
  onSendPasswordReset,
  onConnectCloudSync,
  onOpenHeldCarts,
  onOpenMobileNav,
  onNavigate,
  onSignOut,
  onBrandSecretTrigger,
}: TopBarProps) {
  const shiftOpen = activeShift?.status === 'open';
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [quickTourOpen, setQuickTourOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return (
        document.documentElement.classList.contains('dark') ||
        window.localStorage.getItem('ais-theme-mode') === 'dark'
      );
    } catch {
      return false;
    }
  });
  const menuRef = useRef<HTMLDivElement>(null);
  const brandTapRef = useRef<{ count: number; startedAt: number }>({
    count: 0,
    startedAt: 0,
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.style.filter = '';
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem('ais-theme-mode', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  const handleBrandMarkClick = () => {
    if (!onBrandSecretTrigger) return;
    const now = Date.now();
    if (now - brandTapRef.current.startedAt > 2500) {
      brandTapRef.current = { count: 1, startedAt: now };
      return;
    }
    const nextCount = brandTapRef.current.count + 1;
    brandTapRef.current.count = nextCount;
    if (nextCount >= 7) {
      brandTapRef.current = { count: 0, startedAt: 0 };
      onBrandSecretTrigger();
    }
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toggleDarkMode = () => {
    setDarkMode((prev) => !prev);
  };

  const displayRoleLabel =
    activeStaff?.role === 'Admin'
      ? 'Administrator'
      : activeStaff?.role || 'Cashier';

  const avatarInitial = (
    activeStaff?.role === 'Admin' ? 'A' : cashierName.trim()[0] || 'U'
  ).toUpperCase();

  return (
    <header className="h-[52px] sm:h-14 bg-white border-b border-gray-200 text-slate-900 flex items-center justify-between px-2.5 sm:px-4 gap-2 sm:gap-3 shrink-0 select-none no-print relative z-30">
      {/* Left: Mobile drawer trigger + Store identity & cashier/shift context */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        {onOpenMobileNav && (
          <button
            type="button"
            onClick={onOpenMobileNav}
            aria-label="Open navigation menu"
            className="lg:hidden w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 shrink-0 cursor-pointer"
          >
            <Menu className="w-4.5 h-4.5" />
          </button>
        )}

        <div className="flex items-center gap-2 min-w-0 shrink">
          <img
            src={APP_CONFIG.brandLogoUrl}
            alt="AIS Heavy Dreams Company Limited"
            onClick={handleBrandMarkClick}
            className="w-9 h-9 object-contain shrink-0 select-none"
          />
          <span className="font-bold text-xs sm:text-sm text-slate-900 truncate max-w-[100px] sm:max-w-[200px] md:max-w-none tracking-tight">
            {branchName}
          </span>
        </div>

        <span className="hidden lg:inline text-gray-300" aria-hidden="true">
          |
        </span>

        <div className="hidden lg:flex items-center gap-1.5 text-xs text-slate-600 whitespace-nowrap">
          <UserCircle2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="truncate max-w-[160px] font-bold">{cashierName}</span>
        </div>

        <span
          className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap border ${
            shiftOpen
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-gray-100 border-gray-300 text-slate-600'
          }`}
        >
          <span>{shiftOpen ? 'Shift Open' : 'Shift Closed'}</span>
          {activeShift && (
            <span className="text-[10px] opacity-80 tabular-nums">
              {activeShift.shiftCode}
            </span>
          )}
        </span>
      </div>

      {/* Right: Optional Connect Cloud + Held Carts + header action cluster */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {!cloudConnected && onConnectCloudSync && (
          <button
            type="button"
            onClick={onConnectCloudSync}
            title="Connect this device to shared live cloud sync"
            aria-label="Connect cloud sync"
            className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded-xl text-xs font-bold bg-red-50 hover:bg-red-100 border border-red-200 text-[#B91C1C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Cloud className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Connect Sync</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenHeldCarts}
          className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 h-9 rounded-xl text-xs font-bold bg-white hover:bg-amber-50 border border-slate-200 text-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="View Held Carts"
          aria-label={`View ${heldCount} held carts`}
        >
          <PauseCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span className="hidden md:inline">Held</span>
          <span className="tabular-nums px-1.5 rounded-full bg-amber-500 text-white font-bold text-[10px] leading-4 min-w-[17px] text-center">
            {heldCount}
          </span>
        </button>

        {/* Dark mode toggle button */}
        <button
          type="button"
          onClick={toggleDarkMode}
          aria-pressed={darkMode}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          className="flex w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 items-center justify-center text-slate-700 transition-colors shrink-0 cursor-pointer"
        >
          {darkMode ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>

        {/* Notification bell with red numeric pill badge */}
        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          aria-label={`${alertCount} stock alerts`}
          title={`${alertCount} low-stock alerts — click to view inventory`}
          className="relative w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 transition-colors shrink-0 cursor-pointer"
        >
          <Bell className="w-4 h-4" />
          {alertCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#B91C1C] text-white text-[10px] font-bold flex items-center justify-center tabular-nums leading-none shadow-xs">
              {alertCount}
            </span>
          )}
        </button>

        {/* New Order button */}
        <button
          type="button"
          onClick={() => onNavigate('pos')}
          aria-label="New Order"
          className="h-9 inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCw className="w-3.5 h-3.5 text-slate-600 shrink-0" />
          <span className="hidden sm:inline">New Order</span>
        </button>

        {/* Solid Red Pill User Account Dropdown */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Account menu"
            className="h-9 sm:h-10 inline-flex items-center gap-1.5 sm:gap-2.5 pl-1 pr-2 sm:pl-1.5 sm:pr-3.5 rounded-full bg-[#B91C1C] hover:bg-[#991B1B] text-white text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="w-7 h-7 rounded-full bg-[#E2E8F0] text-slate-900 font-bold text-xs flex items-center justify-center shrink-0">
              {avatarInitial}
            </span>
            <span className="hidden md:inline">{displayRoleLabel}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 sm:w-4 sm:h-4 text-white/90 shrink-0 transition-transform ${
                menuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-2 w-56 bg-white border border-gray-100 rounded-2xl shadow-lg py-2 z-50 text-sm">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  if (activeStaff && onChangePassword) {
                    setProfileOpen(true);
                  } else {
                    onNavigate('admin');
                  }
                }}
                className="w-full flex items-center gap-3.5 px-5 py-3 text-left text-slate-700 hover:bg-slate-50 font-bold transition-colors cursor-pointer"
              >
                <User className="w-[18px] h-[18px] text-slate-500 shrink-0" />
                <span>Profile</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setQuickTourOpen(true);
                }}
                className="w-full flex items-center gap-3.5 px-5 py-3 text-left text-slate-700 hover:bg-slate-50 font-bold transition-colors cursor-pointer"
              >
                <Compass className="w-[18px] h-[18px] text-[#B91C1C] shrink-0" />
                <span>System Quick Tour</span>
              </button>

              <div className="my-1.5 border-t border-gray-100" />

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onSignOut();
                }}
                className="w-full flex items-center gap-3.5 px-5 py-3 text-left text-slate-700 hover:bg-slate-50 font-bold transition-colors cursor-pointer"
              >
                <LogOut className="w-[18px] h-[18px] text-slate-500 shrink-0" />
                <span>Logout</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* System Quick Tour Modal */}
      {quickTourOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-2xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Compass className="w-5 h-5 text-[#B91C1C]" />
                <h2 className="text-base font-bold text-slate-900">
                  System Quick Tour
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setQuickTourOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close quick tour"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600">
              <div className="p-3 rounded-xl bg-slate-50 border border-gray-100">
                <div className="font-bold text-slate-900 mb-0.5">Dashboard</div>
                <p>Track revenue, sales orders, stock health, and recent order statuses at a glance.</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-gray-100">
                <div className="font-bold text-slate-900 mb-0.5">POS Billing Shortcuts</div>
                <p>Press <strong>F2</strong> to Hold Cart, <strong>F4</strong> to apply discount, <strong>F8</strong> to Checkout (Cash / MoMo split), and <strong>Esc</strong> to clear.</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-gray-100">
                <div className="font-bold text-slate-900 mb-0.5">Expenses, Reports &amp; Admin</div>
                <p>Review unified cash transactions, 30-day revenue charts, MoMo/Bank receipt details, and JSON backups.</p>
              </div>
            </div>
            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex justify-end">
              <button
                type="button"
                onClick={() => setQuickTourOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#B91C1C] hover:bg-[#991B1B] text-white text-xs font-semibold cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
      {/* User Profile & Change Password Modal */}
      {profileOpen && activeStaff && onChangePassword && (
        <UserProfileModal
          activeStaff={activeStaff}
          branchName={branchName}
          authUserEmail={authUserEmail}
          authHasPasswordProvider={authHasPasswordProvider}
          onChangePassword={onChangePassword}
          onSendPasswordReset={onSendPasswordReset}
          onOpenAdminBackOffice={
            activeStaff.role === 'Admin' ? () => onNavigate('admin') : undefined
          }
          onClose={() => setProfileOpen(false)}
        />
      )}
    </header>
  );
}
