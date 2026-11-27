import React from 'react';
import {
  LayoutDashboard,
  Layers,
  Users,
  Banknote,
  ShieldCheck,
  LogOut,
  X,
  BookOpen,
} from 'lucide-react';
import { formatPersianCount } from '../lib/financial-processing.ts';

export type WorkspaceTab = 'overview' | 'all' | 'persons' | 'receipts';

interface AppSidebarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  totalTransactionsCount: number;
  personsCount: number;
  receiptsCount: number;
  currentUserName?: string;
  currentUserEmail?: string | null;
  currentUsername?: string | null;
  currentUserRole?: 'admin' | 'accountant' | 'viewer';
  canViewDashboard?: boolean;
  canViewLedger?: boolean;
  canViewPersons?: boolean;
  canViewReceipts?: boolean;
  onOpenUserManagementModal: () => void;
  onSignOut: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  activeTab,
  onSelectTab,
  totalTransactionsCount,
  personsCount,
  receiptsCount,
  currentUserName,
  currentUserEmail,
  currentUsername,
  currentUserRole = 'accountant',
  canViewDashboard = true,
  canViewLedger = true,
  canViewPersons = true,
  canViewReceipts = true,
  onOpenUserManagementModal,
  onSignOut,
  mobileOpen,
  onCloseMobile,
}) => {
  const isAdmin = currentUserRole === 'admin';
  const roleLabel =
    currentUserRole === 'admin'
      ? 'مدیر ارشد'
      : currentUserRole === 'accountant'
      ? 'حسابدار'
      : 'مشاهده‌گر';

  const allNavItems: Array<{
    id: WorkspaceTab;
    label: string;
    icon: React.ReactNode;
    count?: number;
    visible: boolean;
  }> = [
    {
      id: 'overview',
      label: 'داشبورد',
      icon: <LayoutDashboard className="w-4 h-4 shrink-0" />,
      visible: isAdmin || canViewDashboard,
    },
    {
      id: 'all',
      label: 'دفتر تراکنش‌ها',
      icon: <Layers className="w-4 h-4 shrink-0" />,
      count: totalTransactionsCount,
      visible: isAdmin || canViewLedger,
    },
    {
      id: 'persons',
      label: 'گزارش اشخاص',
      icon: <Users className="w-4 h-4 shrink-0" />,
      count: personsCount,
      visible: isAdmin || canViewPersons,
    },
    {
      id: 'receipts',
      label: 'دریافت‌های نقدی و چک',
      icon: <Banknote className="w-4 h-4 shrink-0" />,
      count: receiptsCount,
      visible: isAdmin || canViewReceipts,
    },
  ];

  const navItems = allNavItems.filter((item) => item.visible);

  const handleNavClick = (tab: WorkspaceTab) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between bg-white">
      {/* Top: Brand + Primary Navigation */}
      <div>
        <div className="h-14 px-4 border-b border-slate-200/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <span className="text-base font-black tracking-tight text-slate-900 whitespace-nowrap">
              ترازنگار
            </span>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="p-2 text-slate-500 hover:text-slate-700 rounded-lg lg:hidden cursor-pointer min-w-[40px] min-h-[40px] flex items-center justify-center"
            aria-label="بستن منو"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="p-3 space-y-1" aria-label="ناوبری اصلی">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 min-h-[44px] lg:min-h-0 rounded-lg text-xs transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-teal-700 text-white font-bold'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-medium'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </div>
                {item.count !== undefined && item.count > 0 && (
                  <span
                    className={`text-[11px] tabular-nums shrink-0 ${
                      isActive ? 'text-teal-100 font-semibold' : 'text-slate-400'
                    }`}
                  >
                    {formatPersianCount(item.count)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {isAdmin && (
          <div className="px-3 pt-2 mt-1 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                onCloseMobile();
                onOpenUserManagementModal();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 min-h-[44px] lg:min-h-0 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" />
              <span>مدیریت کاربران و دسترسی‌ها</span>
            </button>
          </div>
        )}
      </div>

      {/* Bottom: Account Profile & Sign Out */}
      <div className="p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-slate-200/80 space-y-2.5">
        <div className="px-2 py-1.5 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center text-xs font-bold shrink-0">
            {(currentUserName || currentUsername || currentUserEmail || 'U')
              .slice(0, 1)
              .toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-slate-900 truncate">
              {currentUserName || currentUsername || 'کاربر سامانه'}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {roleLabel}
              {currentUserEmail
                ? ` · ${currentUserEmail}`
                : currentUsername
                ? ` · @${currentUsername}`
                : ''}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center gap-2 px-3 py-2.5 lg:py-2 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>خروج از حساب</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <aside className="hidden lg:block w-60 xl:w-64 shrink-0 border-l border-slate-200/85 bg-white sticky top-0 h-screen z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative w-72 max-w-[82vw] h-[100dvh] bg-white border-l border-slate-200 shadow-xl z-10">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
};
