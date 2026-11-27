import React from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { formatPersianCount } from '../lib/financial-processing.ts';

export type DeleteConfirmationMode = 'all' | 'selected' | 'filtered';

interface ConfirmClearModalProps {
  isOpen: boolean;
  mode?: DeleteConfirmationMode;
  targetCount: number;
  totalRecordsCount: number;
  onClose: () => void;
  onConfirm: () => void;
  isLoading: boolean;
}

export const ConfirmClearModal: React.FC<ConfirmClearModalProps> = ({
  isOpen,
  mode = 'all',
  targetCount,
  totalRecordsCount,
  onClose,
  onConfirm,
  isLoading,
}) => {
  if (!isOpen) return null;

  const isAll = mode === 'all';
  const isFiltered = mode === 'filtered';
  const countToShow = isAll ? totalRecordsCount : targetCount;

  const title = isAll
    ? 'تایید حذف کلی تمامی رکوردها'
    : isFiltered
    ? 'تایید حذف دسته‌ای رکوردهای فیلترشده'
    : 'تایید حذف دسته‌ای رکوردهای انتخاب‌شده';

  const confirmLabel = isAll
    ? 'بله، حذف همه رکوردها'
    : `بله، حذف ${formatPersianCount(countToShow)} رکورد`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      dir="rtl"
    >
      <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4 animate-in zoom-in-95 duration-150">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-900">{title}</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {isAll ? (
                <>
                  آیا از حذف کامل تمام{' '}
                  <strong className="text-red-700 font-bold tabular-nums">
                    {formatPersianCount(countToShow)}
                  </strong>{' '}
                  تراکنش موجود در پایگاه داده اطمینان دارید؟ این عملیات غیرقابل بازگشت است.
                </>
              ) : isFiltered ? (
                <>
                  آیا از حذف دسته‌ای{' '}
                  <strong className="text-red-700 font-bold tabular-nums">
                    {formatPersianCount(countToShow)}
                  </strong>{' '}
                  تراکنش مطابق با فیلترهای فعلی (از مجموع{' '}
                  <span className="tabular-nums font-semibold">
                    {formatPersianCount(totalRecordsCount)}
                  </span>{' '}
                  رکورد) اطمینان دارید؟
                </>
              ) : (
                <>
                  آیا از حذف دسته‌ای{' '}
                  <strong className="text-red-700 font-bold tabular-nums">
                    {formatPersianCount(countToShow)}
                  </strong>{' '}
                  رکورد انتخاب‌شده اطمینان دارید؟ این عملیات غیرقابل بازگشت است.
                </>
              )}
            </p>
          </div>
        </div>

        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
          <p className="font-semibold">توصیه امنیتی:</p>
          <p className="text-[11px] text-amber-800 leading-relaxed">
            پیشنهاد می‌شود قبل از حذف دسته‌ای یا کلی، یک فایل پشتیبان (اکسل یا JSON) از طریق منوی «عملیات داده و پشتیبان» ذخیره نمایید.
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 sm:gap-2.5 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 sm:bg-transparent hover:bg-slate-200 sm:hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
          >
            انصراف
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isLoading || countToShow <= 0}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-xl shadow-xs transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>{isLoading ? 'در حال حذف...' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
