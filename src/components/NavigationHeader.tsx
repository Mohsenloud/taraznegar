import React, { useState, useRef, useEffect } from 'react';
import {
  BookOpen,
  LogIn,
  Plus,
  FileUp,
  Download,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  FileCode,
  Upload,
  Trash2,
  Menu,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { formatPersianCount } from '../lib/financial-processing.ts';
import { WorkspaceTab } from './AppSidebar.tsx';

interface NavigationHeaderProps {
  activeTab: WorkspaceTab;
  transactionTypeFilter: 'ALL' | 'deposit' | 'withdrawal';
  totalTransactionsCount: number;
  filteredCount: number;
  personsCount: number;
  receiptsCount: number;
  selectedIdsCount: number;
  currentUserRole?: 'admin' | 'accountant' | 'viewer';
  canAdd?: boolean;
  canDelete?: boolean;
  canImport?: boolean;
  canExport?: boolean;
  isDataLoading?: boolean;
  onOpenMobileMenu: () => void;
  onOpenAddModal: () => void;
  onOpenImportModal: () => void;
  onOpenRestoreModal: () => void;
  onExportBackup: (format: 'xlsx' | 'csv' | 'json') => void;
  onBatchDeleteSelected: () => void;
  onDeleteFiltered: () => void;
  onConfirmClearAll: () => void;
}

export const NavigationHeader: React.FC<NavigationHeaderProps> = ({
  activeTab,
  transactionTypeFilter,
  totalTransactionsCount,
  filteredCount,
  personsCount,
  receiptsCount,
  selectedIdsCount,
  currentUserRole = 'viewer',
  canAdd = false,
  canDelete = false,
  canImport = false,
  canExport = false,
  isDataLoading = false,
  onOpenMobileMenu,
  onOpenAddModal,
  onOpenImportModal,
  onOpenRestoreModal,
  onExportBackup,
  onBatchDeleteSelected,
  onDeleteFiltered,
  onConfirmClearAll,
}) => {
  const { user, signInWithGoogle, isFirebaseEnabled } = useAuth();
  const [dataMenuOpen, setDataMenuOpen] = useState(false);
  const dataMenuRef = useRef<HTMLDivElement>(null);

  const isAdmin = currentUserRole === 'admin';
  const canAddEffective = isAdmin || canAdd;
  const canImportEffective = isAdmin || canImport;
  const canExportEffective = isAdmin || canExport;
  const canDeleteEffective = isAdmin || canDelete;

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (dataMenuRef.current && !dataMenuRef.current.contains(e.target as Node)) {
        setDataMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDataMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const sectionTitle =
    activeTab === 'overview'
      ? 'داشبورد مالی'
      : activeTab === 'persons'
      ? 'گزارش تفکیکی اشخاص'
      : activeTab === 'receipts'
      ? 'دریافت‌های نقدی، بیعانه و چک'
      : transactionTypeFilter === 'deposit'
      ? 'دفتر تراکنش‌ها · واریزها'
      : transactionTypeFilter === 'withdrawal'
      ? 'دفتر تراکنش‌ها · برداشت‌ها'
      : 'دفتر تراکنش‌ها';

  const sectionSubtitle =
    activeTab === 'overview'
      ? totalTransactionsCount > 0
        ? `${formatPersianCount(totalTransactionsCount)} سند ثبت‌شده`
        : 'نمای کلی جریان نقدینگی'
      : activeTab === 'all'
      ? `${formatPersianCount(filteredCount)} از ${formatPersianCount(totalTransactionsCount)} سند`
      : activeTab === 'persons'
      ? `${formatPersianCount(personsCount)} طرف حساب`
      : `${formatPersianCount(receiptsCount)} فقره دریافتی`;

  if (!user) {
    return (
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/85">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </div>
            <span className="text-base font-black tracking-tight text-slate-900 whitespace-nowrap">
              ترازنگار
            </span>
          </div>

          {isFirebaseEnabled && (
            <button
              type="button"
              onClick={signInWithGoogle}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>ورود با حساب گوگل</span>
            </button>
          )}
        </div>
      </header>
    );
  }

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/85">
      <div className="w-full max-w-[1440px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-3">
        {/* Right Side (RTL start): Mobile Menu Trigger + Active Workspace Title */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="p-2 -mr-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg lg:hidden cursor-pointer shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center"
            aria-label="باز کردن منوی ناوبری"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="flex items-baseline gap-2 min-w-0">
            <h1 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
              {sectionTitle}
            </h1>
            <span
              className="text-xs text-slate-400 hidden sm:inline shrink-0"
              aria-hidden="true"
            >
              ·
            </span>
            <span className="text-xs font-medium text-slate-500 tabular-nums truncate hidden sm:inline">
              {sectionSubtitle}
            </span>
          </div>
        </div>

        {/* Left Side (RTL end): Streamlined Workspace Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Data, Export & Backup Operations Dropdown */}
          {(canExportEffective || isAdmin || canDeleteEffective) && (
            <div className="relative" ref={dataMenuRef}>
              <button
                type="button"
                onClick={() => setDataMenuOpen((prev) => !prev)}
                disabled={isDataLoading}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[38px] sm:min-h-0 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                aria-label="عملیات و پشتیبان"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden md:inline">عملیات و پشتیبان</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                    dataMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {dataMenuOpen && (
                <div className="absolute left-0 mt-2 w-[calc(100vw-1.5rem)] max-w-64 sm:w-64 max-h-[75dvh] overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 z-40 text-xs space-y-1">
                  {canExportEffective && (
                    <>
                      <div className="px-2.5 py-1 text-[11px] font-bold text-slate-400 border-b border-slate-100">
                        خروجی و پشتیبان‌گیری
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDataMenuOpen(false);
                          onExportBackup('xlsx');
                        }}
                        disabled={totalTransactionsCount === 0}
                        className="w-full px-2.5 py-2 text-right hover:bg-teal-50 rounded-lg flex items-center justify-between font-semibold text-teal-900 disabled:opacity-40 cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                          <span>خروجی فایل اکسل (XLSX)</span>
                        </div>
                        <span className="text-[10px] text-emerald-700 font-bold">RTL</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDataMenuOpen(false);
                          onExportBackup('csv');
                        }}
                        disabled={totalTransactionsCount === 0}
                        className="w-full px-2.5 py-2 text-right hover:bg-slate-50 rounded-lg flex items-center justify-between text-slate-800 disabled:opacity-40 cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-blue-600" />
                          <span>خروجی استاندارد CSV</span>
                        </div>
                        <span className="text-[10px] text-slate-500 font-bold">UTF-8</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDataMenuOpen(false);
                          onExportBackup('json');
                        }}
                        disabled={totalTransactionsCount === 0}
                        className="w-full px-2.5 py-2 text-right hover:bg-slate-50 rounded-lg flex items-center justify-between text-slate-800 disabled:opacity-40 cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <FileCode className="w-4 h-4 text-amber-600" />
                          <span>نسخه کامل پشتیبان (JSON)</span>
                        </div>
                        <span className="text-[10px] text-slate-500 font-bold">JSON</span>
                      </button>
                    </>
                  )}

                  {isAdmin && (
                    <>
                      <div className="border-t border-slate-100 my-1" />
                      <div className="px-2.5 py-1 text-[11px] font-bold text-slate-400">
                        نگهداری و بازیابی (مدیر)
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setDataMenuOpen(false);
                          onOpenRestoreModal();
                        }}
                        className="w-full px-2.5 py-2 text-right hover:bg-blue-50 text-blue-800 rounded-lg flex items-center gap-2 font-medium cursor-pointer"
                      >
                        <Upload className="w-4 h-4 text-blue-600" />
                        <span>بازیابی اطلاعات از فایل پشتیبان</span>
                      </button>
                    </>
                  )}

                  {canDeleteEffective && (
                    <>
                      <div className="border-t border-slate-100 my-1" />
                      <div className="px-2.5 py-1 text-[11px] font-bold text-slate-400">
                        حذف دسته‌ای و کلی رکوردها
                      </div>

                      {selectedIdsCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setDataMenuOpen(false);
                            onBatchDeleteSelected();
                          }}
                          className="w-full px-2.5 py-2 text-right hover:bg-rose-50 text-rose-700 rounded-lg flex items-center justify-between font-bold cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <Trash2 className="w-4 h-4 text-rose-600" />
                            <span>حذف رکوردهای انتخاب‌شده</span>
                          </div>
                          <span className="text-[11px] text-rose-700 tabular-nums font-bold">
                            {formatPersianCount(selectedIdsCount)}
                          </span>
                        </button>
                      )}

                      {filteredCount > 0 && filteredCount < totalTransactionsCount && (
                        <button
                          type="button"
                          onClick={() => {
                            setDataMenuOpen(false);
                            onDeleteFiltered();
                          }}
                          className="w-full px-2.5 py-2 text-right hover:bg-amber-50 text-amber-800 rounded-lg flex items-center justify-between font-bold cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <Trash2 className="w-4 h-4 text-amber-600" />
                            <span>حذف دسته‌ای فیلترشده‌ها</span>
                          </div>
                          <span className="text-[11px] text-amber-800 tabular-nums font-bold">
                            {formatPersianCount(filteredCount)}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setDataMenuOpen(false);
                          onConfirmClearAll();
                        }}
                        disabled={totalTransactionsCount === 0}
                        className="w-full px-2.5 py-2 text-right hover:bg-red-50 text-red-700 rounded-lg flex items-center justify-between font-bold disabled:opacity-40 cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <Trash2 className="w-4 h-4 text-red-600" />
                          <span>حذف کلی تمامی رکوردها...</span>
                        </div>
                        {totalTransactionsCount > 0 && (
                          <span className="text-[11px] text-red-700 tabular-nums font-bold">
                            {formatPersianCount(totalTransactionsCount)}
                          </span>
                        )}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Secondary Action: Import Files */}
          {canImportEffective && (
            <button
              type="button"
              onClick={onOpenImportModal}
              disabled={isDataLoading}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[38px] sm:min-h-0 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              aria-label="درون‌ریزی فایل"
            >
              <FileUp className="w-3.5 h-3.5 text-teal-700" />
              <span className="hidden sm:inline">درون‌ریزی فایل</span>
            </button>
          )}

          {/* Single Primary CTA: Add Transaction */}
          {canAddEffective && (
            <button
              type="button"
              onClick={onOpenAddModal}
              disabled={isDataLoading}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 min-h-[38px] sm:min-h-0 text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="max-[379px]:hidden">ثبت تراکنش</span>
              <span className="min-[380px]:hidden">ثبت</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
