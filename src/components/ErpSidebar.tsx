import {
  Activity,
  BarChart3,
  ClipboardList,
  FileText,
  LayoutGrid,
  PackageSearch,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  ShoppingCart,
  UserRound,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import type { AppView } from '../types/pos';

interface ErpSidebarProps {
  activeView: AppView;
  collapsed: boolean;
  mobileOpen?: boolean;
  lowStockCount: number;
  openQuotesCount: number;
  allowedTabs?: AppView[];
  onSelectView: (view: AppView) => void;
  onToggleCollapse: () => void;
  onCloseMobile?: () => void;
}

const NAV_GROUPS: Array<{
  heading: string;
  items: Array<{
    id: AppView;
    label: string;
    icon: typeof ShoppingCart;
  }>;
}> = [
  {
    heading: 'Operations',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid },
      { id: 'pos', label: 'POS Billing', icon: ShoppingCart },
      { id: 'customers', label: 'Customers', icon: UserRound },
      { id: 'quotations', label: 'Quotations', icon: FileText },
      { id: 'inventory', label: 'Inventory & Stock', icon: PackageSearch },
      { id: 'services', label: 'Services & Pricing', icon: Wrench },
    ],
  },
  {
    heading: 'Finance & Reports',
    items: [
      { id: 'expenses', label: 'Expenses & Cash', icon: Wallet },
      { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
      { id: 'shift-report', label: 'Daily Report', icon: ClipboardList },
    ],
  },
  {
    heading: 'Administration',
    items: [
      { id: 'staff', label: 'Staff & Permissions', icon: Users },
      { id: 'audit', label: 'Audit Trail', icon: Activity },
      { id: 'admin', label: 'Admin Panel', icon: Settings2 },
    ],
  },
];

export function ErpSidebar({
  activeView,
  collapsed,
  mobileOpen = false,
  lowStockCount,
  openQuotesCount,
  allowedTabs,
  onSelectView,
  onToggleCollapse,
  onCloseMobile,
}: ErpSidebarProps) {
  const handleSelect = (view: AppView) => {
    onSelectView(view);
    onCloseMobile?.();
  };

  const renderNavGroups = (forceExpanded: boolean) => (
    <nav className="flex-1 py-2 px-1.5 space-y-3 overflow-y-auto">
      {NAV_GROUPS.map((group) => {
        const visibleItems = allowedTabs
          ? group.items.filter((item) => allowedTabs.includes(item.id))
          : group.items;
        if (visibleItems.length === 0) return null;
        return (
        <div key={group.heading} className="space-y-0.5">
          {(!collapsed || forceExpanded) && (
            <div className="px-2.5 pt-1 pb-1 text-[10px] font-bold tracking-wider uppercase text-slate-400 whitespace-nowrap">
              {group.heading}
            </div>
          )}
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            const badgeCount =
              item.id === 'inventory'
                ? lowStockCount
                : item.id === 'quotations'
                  ? openQuotesCount
                  : 0;
            const badgeColor =
              item.id === 'inventory'
                ? 'bg-red-600 text-white'
                : 'bg-amber-500 text-white';

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                title={collapsed && !forceExpanded ? item.label : undefined}
                className={`w-full flex items-center gap-2.5 px-2.5 rounded text-xs font-bold transition-colors cursor-pointer ${
                  forceExpanded ? 'min-h-[44px] py-2.5 text-[13px]' : 'py-2'
                } ${
                  isActive
                    ? 'bg-red-50 text-red-700 border border-red-200'
                    : 'text-slate-700 hover:bg-gray-100 hover:text-slate-900 border border-transparent'
                } ${collapsed && !forceExpanded ? 'justify-center px-0' : ''}`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-red-600' : 'text-slate-500'}`} />
                {(!collapsed || forceExpanded) && (
                  <span className="truncate whitespace-nowrap flex-1 text-left">
                    {item.label}
                  </span>
                )}
                {(!collapsed || forceExpanded) && badgeCount > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[10px] px-1.5 rounded font-semibold leading-4 ${badgeColor}`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Desktop collapsible rail (lg+) */}
      <aside
        className={`hidden lg:flex bg-white border-r border-gray-200 text-slate-700 flex-col shrink-0 transition-[width] duration-150 select-none no-print ${
          collapsed ? 'w-[58px]' : 'w-[206px]'
        }`}
      >
        {renderNavGroups(false)}

        <div className="p-1.5 border-t border-gray-200 shrink-0">
          <button
            type="button"
            onClick={onToggleCollapse}
            className={`w-full flex items-center gap-2 px-2.5 py-2 rounded text-xs font-bold text-slate-500 hover:text-slate-900 hover:bg-gray-100 transition-colors cursor-pointer ${
              collapsed ? 'justify-center px-0' : ''
            }`}
            title={collapsed ? 'Expand ERP rail' : 'Collapse ERP rail'}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4 shrink-0" />
            ) : (
              <>
                <PanelLeftClose className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">Collapse Rail</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Mobile & portrait tablet slide-over drawer (< lg) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[272px] max-w-[82vw] bg-white border-r border-gray-200 text-slate-700 flex flex-col h-full shadow-2xl pb-safe">
            <div className="h-14 px-3.5 border-b border-gray-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src="/assets/aistudio/AIS_Heavy_Dreams_Logo_Transparent_556cbae8.png"
                  alt="AIS Heavy Dreams Company Limited"
                  className="w-9 h-9 object-contain shrink-0"
                />
                <span className="font-bold text-sm text-slate-900 truncate">
                  Navigation
                </span>
              </div>
              <button
                type="button"
                onClick={onCloseMobile}
                className="w-10 h-10 -mr-1.5 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-gray-100 cursor-pointer"
                aria-label="Close navigation menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNavGroups(true)}
          </aside>
        </div>
      )}
    </>
  );
}
