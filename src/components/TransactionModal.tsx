import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Save,
  AlertCircle,
  Banknote,
  BookmarkCheck,
  FileCheck2,
  Search,
  ChevronDown,
  UserPlus,
  Plus,
} from 'lucide-react';
import { PersianTransactionDTO } from '../db/transactions.ts';
import {
  parsePersianNumber,
  toEnglishDigits,
  formatPersianCount,
  resolveTransactionNature,
  resolveSignedAmountByType,
  DepositPaymentMethod,
  CheckStatusType,
  PaymentDetailsData,
  normalizePaymentMethod,
  parsePaymentDetails,
  serializePaymentDetails,
  normalizePersianText,
} from '../lib/financial-processing.ts';
import {
  PersianDatePicker,
  getTodayJalali,
  formatJalaliString,
} from './PersianDatePicker.tsx';

export interface PersonSuggestionItem {
  name: string;
  count: number;
  role?: string;
}

interface TransactionModalProps {
  isOpen: boolean;
  mode: 'add' | 'edit';
  initialData: PersianTransactionDTO | null;
  nextSuggestedRowNumber: number;
  defaultType?: 'برداشت' | 'واریز';
  defaultPaymentMethod?: DepositPaymentMethod;
  defaultPersonName?: string;
  personSuggestions?: PersonSuggestionItem[];
  availableCategories?: string[];
  availableAccounts?: string[];
  onClose: () => void;
  onSave: (payload: Record<string, unknown>, id?: number) => Promise<void>;
}

const DEFAULT_CATEGORIES = [
  'اشخاص',
  'حقوق و دستمزد',
  'کارمزد',
  'پروژه',
  'حمل و نقل',
  'ابزار',
  'شرکت',
  'بانک',
  'کارخانه',
  'مواد اولیه',
  'سایر',
];

const DEFAULT_ACCOUNTS = [
  'بانک گردشگری',
  'بانک ملی',
  'بانک ملت',
  'بانک سامان',
  'بانک تجارت',
  'بانک صادرات',
  'بانک شهر',
  'صندوق شرکت',
];

const CHECK_STATUS_OPTIONS: CheckStatusType[] = [
  'در جریان وصول',
  'وصول شده',
  'برگشتی',
  'واگذار شده',
];

const normalizeSearchText = normalizePersianText;

export const TransactionModal: React.FC<TransactionModalProps> = ({
  isOpen,
  mode,
  initialData,
  nextSuggestedRowNumber,
  defaultType = 'برداشت',
  defaultPaymentMethod = 'نقدی',
  defaultPersonName = '',
  personSuggestions = [],
  availableCategories = [],
  availableAccounts = [],
  onClose,
  onSave,
}) => {
  const [rowNumber, setRowNumber] = useState<string>('');
  const [date, setDate] = useState<string>('');
  const [type, setType] = useState<string>('برداشت');
  const [account, setAccount] = useState<string>('بانک گردشگری');
  const [category, setCategory] = useState<string>('اشخاص');
  const [personOrPlace, setPersonOrPlace] = useState<string>('');
  const [amount, setAmount] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [sourceFile, setSourceFile] = useState<string>('ثبت دستی');
  const [paymentMethod, setPaymentMethod] = useState<DepositPaymentMethod>('نقدی');
  const [paymentDetails, setPaymentDetails] = useState<PaymentDetailsData>({});
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Live search dropdown state for category
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState<boolean>(false);
  const [categoryFilterActive, setCategoryFilterActive] = useState<boolean>(false);
  const [highlightedCategoryIdx, setHighlightedCategoryIdx] = useState<number>(-1);
  const categoryContainerRef = useRef<HTMLDivElement>(null);

  // Live search dropdown state for person / place
  const [personDropdownOpen, setPersonDropdownOpen] = useState<boolean>(false);
  const [highlightedPersonIdx, setHighlightedPersonIdx] = useState<number>(-1);
  const personContainerRef = useRef<HTMLDivElement>(null);

  const mergedCategories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const c of availableCategories) {
      if (c && c.trim()) set.add(c.trim());
    }
    return Array.from(set);
  }, [availableCategories]);

  const filteredCategorySuggestions = useMemo(() => {
    if (!categoryFilterActive) {
      return mergedCategories;
    }
    const q = normalizeSearchText(category);
    if (!q) {
      return mergedCategories;
    }

    const prefixMatches: string[] = [];
    const containsMatches: string[] = [];

    for (const item of mergedCategories) {
      const normalized = normalizeSearchText(item);
      if (normalized.startsWith(q)) {
        prefixMatches.push(item);
      } else if (normalized.includes(q)) {
        containsMatches.push(item);
      }
    }

    return [...prefixMatches, ...containsMatches];
  }, [mergedCategories, category, categoryFilterActive]);

  const hasExactCategoryMatch = useMemo(() => {
    const q = normalizeSearchText(category);
    if (!q) return false;
    return mergedCategories.some((item) => normalizeSearchText(item) === q);
  }, [mergedCategories, category]);

  const mergedAccounts = useMemo(() => {
    const set = new Set<string>(DEFAULT_ACCOUNTS);
    for (const a of availableAccounts) {
      if (a && a.trim()) set.add(a.trim());
    }
    return Array.from(set);
  }, [availableAccounts]);

  const filteredPersonSuggestions = useMemo(() => {
    const q = normalizeSearchText(personOrPlace);
    if (!q) {
      return personSuggestions.slice(0, 30);
    }

    const prefixMatches: PersonSuggestionItem[] = [];
    const containsMatches: PersonSuggestionItem[] = [];

    for (const item of personSuggestions) {
      const normalizedName = normalizeSearchText(item.name);
      if (normalizedName.startsWith(q)) {
        prefixMatches.push(item);
      } else if (
        normalizedName.includes(q) ||
        (item.role && normalizeSearchText(item.role).includes(q))
      ) {
        containsMatches.push(item);
      }
    }

    return [...prefixMatches, ...containsMatches].slice(0, 30);
  }, [personSuggestions, personOrPlace]);

  const hasExactPersonMatch = useMemo(() => {
    const q = normalizeSearchText(personOrPlace);
    if (!q) return false;
    return personSuggestions.some((item) => normalizeSearchText(item.name) === q);
  }, [personSuggestions, personOrPlace]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        categoryContainerRef.current &&
        !categoryContainerRef.current.contains(e.target as Node)
      ) {
        setCategoryDropdownOpen(false);
        setCategoryFilterActive(false);
        setHighlightedCategoryIdx(-1);
      }
      if (
        personContainerRef.current &&
        !personContainerRef.current.contains(e.target as Node)
      ) {
        setPersonDropdownOpen(false);
        setHighlightedPersonIdx(-1);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setCategoryDropdownOpen(false);
    setCategoryFilterActive(false);
    setHighlightedCategoryIdx(-1);
    setPersonDropdownOpen(false);
    setHighlightedPersonIdx(-1);
    const defaultToday = formatJalaliString(...getTodayJalali());

    if (mode === 'edit' && initialData) {
      const initAmount = Number(initialData['مبلغ (ریال/تومان)']) || 0;
      const initNature = resolveTransactionNature(
        initialData['نوع تراکنش'],
        initAmount
      );
      setRowNumber(String(initialData['ردیف'] ?? 1));
      setDate(initialData['تاریخ'] || defaultToday);
      const originalType = (initialData['نوع تراکنش'] || '').trim();
      setType(
        initNature === 'withdrawal'
          ? 'برداشت'
          : originalType === 'پرداخت'
          ? 'پرداخت'
          : 'واریز'
      );
      setAccount(initialData['حساب/صندوق'] || 'بانک گردشگری');
      setCategory(initialData['دسته‌بندی'] || 'اشخاص');
      setPersonOrPlace(initialData['شخص / محل'] ?? '');
      setAmount(String(Math.abs(initAmount)));
      setNote(initialData['توضیحات'] ?? '');
      setSourceFile(initialData['نام فایل'] || 'ثبت دستی');
      const existingMethod = normalizePaymentMethod(initialData['روش پرداخت']);
      setPaymentMethod(existingMethod || (initNature === 'deposit' ? 'نقدی' : ''));
      setPaymentDetails(parsePaymentDetails(initialData['جزییات پرداخت']));
    } else {
      setRowNumber(String(nextSuggestedRowNumber));
      setDate(defaultToday);
      setType(defaultType);
      setAccount('بانک گردشگری');
      setCategory('اشخاص');
      setPersonOrPlace(defaultPersonName || '');
      setAmount('');
      setNote('');
      setSourceFile('ثبت دستی');
      setPaymentMethod(defaultType === 'واریز' ? defaultPaymentMethod || 'نقدی' : 'نقدی');
      setPaymentDetails({ checkStatus: 'در جریان وصول' });
    }
  }, [
    isOpen,
    mode,
    initialData,
    nextSuggestedRowNumber,
    defaultType,
    defaultPaymentMethod,
    defaultPersonName,
  ]);

  if (!isOpen) return null;

  const isWithdrawal = resolveTransactionNature(type) === 'withdrawal';

  const updateDetailField = <K extends keyof PaymentDetailsData>(
    key: K,
    val: PaymentDetailsData[K]
  ) => {
    setPaymentDetails((prev) => ({ ...prev, [key]: val }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedRawAmount = Math.abs(parsePersianNumber(amount));
    if (!amount.trim() || parsedRawAmount === 0) {
      setFormError(
        'لطفاً مبلغ معتبر (غیر صفر) وارد نمایید. ماهیت هزینه یا واریز بر اساس ستون «نوع تراکنش» تعیین می‌گردد.'
      );
      return;
    }

    if (!personOrPlace.trim()) {
      setFormError('وارد کردن فیلد «شخص / محل» الزامی است.');
      return;
    }

    const finalType = type.trim() || 'برداشت';
    const finalSignedAmount = resolveSignedAmountByType(
      parsedRawAmount,
      finalType
    );
    const finalIsDeposit = resolveTransactionNature(finalType) === 'deposit';
    const finalMethod: DepositPaymentMethod = finalIsDeposit
      ? paymentMethod || 'نقدی'
      : '';
    const finalDetailsStr = finalIsDeposit
      ? serializePaymentDetails({
          ...paymentDetails,
          checkDueDate: paymentDetails.checkDueDate
            ? toEnglishDigits(paymentDetails.checkDueDate)
            : undefined,
          settlementDueDate: paymentDetails.settlementDueDate
            ? toEnglishDigits(paymentDetails.settlementDueDate)
            : undefined,
          checkNumber: paymentDetails.checkNumber
            ? toEnglishDigits(paymentDetails.checkNumber)
            : undefined,
          sayadId: paymentDetails.sayadId
            ? toEnglishDigits(paymentDetails.sayadId)
            : undefined,
          receiptNumber: paymentDetails.receiptNumber
            ? toEnglishDigits(paymentDetails.receiptNumber)
            : undefined,
        })
      : '';

    setSubmitting(true);
    try {
      await onSave(
        {
          'ردیف': parsePersianNumber(rowNumber) || nextSuggestedRowNumber,
          'تاریخ':
            toEnglishDigits(date.trim()) ||
            formatJalaliString(...getTodayJalali()),
          'نوع تراکنش': finalType,
          'حساب/صندوق': account.trim() || 'بانک گردشگری',
          'دسته‌بندی': category.trim() || 'اشخاص',
          'شخص / محل': personOrPlace.trim(),
          'مبلغ (ریال/تومان)': finalSignedAmount,
          'توضیحات': note.trim(),
          'نام فایل': sourceFile.trim() || 'ثبت دستی',
          'روش پرداخت': finalMethod,
          'جزییات پرداخت': finalDetailsStr,
        },
        initialData?.id
      );
      onClose();
    } catch (err: any) {
      setFormError(err?.message || 'خطا در ذخیره اطلاعات تراکنش.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs p-0 sm:p-4 overflow-hidden sm:overflow-y-auto"
      dir="rtl"
    >
      <div className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-xl shadow-xl w-full max-w-3xl max-h-[95dvh] sm:max-h-none flex flex-col overflow-hidden sm:my-auto">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
              {mode === 'add'
                ? 'افزودن دستی تراکنش جدید'
                : `ویرایش تراکنش (ردیف ${formatPersianCount(initialData?.['ردیف'] || 0)})`}
            </h2>
            <p className="hidden sm:block text-[11px] text-slate-500 mt-0.5">
              چیدمان فیلدها: ردیف، تاریخ، نوع تراکنش، حساب/صندوق، دسته‌بندی، شخص / محل، مبلغ (ریال/تومان)، توضیحات، نام فایل
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 sm:p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 rounded-lg transition-colors shrink-0"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body arranged in exact CSV column order */}
        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {formError && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs leading-relaxed">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Row 1: ۱. ردیف & ۲. تاریخ & ۳. نوع تراکنش & ۴. حساب/صندوق */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ۱. ردیف *
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={rowNumber}
                onChange={(e) => setRowNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 tabular-nums text-left"
                dir="ltr"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ۲. تاریخ *
              </label>
              <PersianDatePicker
                value={date}
                onChange={setDate}
                placeholder="1405/08/07"
                required
              />
            </div>

            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ۳. نوع تراکنش *
              </label>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setType('برداشت')}
                  className={`py-2 sm:py-1.5 px-2 text-xs font-bold rounded-md transition-colors ${
                    isWithdrawal
                      ? 'bg-red-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  برداشت
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setType('واریز');
                    if (!paymentMethod) {
                      setPaymentMethod('نقدی');
                    }
                  }}
                  className={`py-2 sm:py-1.5 px-2 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                    !isWithdrawal
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  واریز
                </button>
              </div>
            </div>

            <div className="col-span-2 sm:col-span-1">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ۴. حساب/صندوق *
              </label>
              <input
                type="text"
                list="account-options"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                placeholder="بانک گردشگری..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                required
              />
              <datalist id="account-options">
                {mergedAccounts.map((acc) => (
                  <option key={acc} value={acc} />
                ))}
              </datalist>
            </div>
          </div>

          {/* Row 2: ۵. دسته‌بندی & ۶. شخص / محل & ۷. مبلغ (ریال/تومان) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="relative" ref={categoryContainerRef}>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ۵. دسته‌بندی *
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  role="combobox"
                  aria-expanded={categoryDropdownOpen}
                  aria-autocomplete="list"
                  placeholder="جستجو یا تایپ دسته‌بندی..."
                  value={category}
                  onFocus={() => {
                    setCategoryDropdownOpen(true);
                    setCategoryFilterActive(false);
                  }}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    setCategoryDropdownOpen(true);
                    setCategoryFilterActive(true);
                    setHighlightedCategoryIdx(-1);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setCategoryDropdownOpen(true);
                      setHighlightedCategoryIdx((prev) =>
                        filteredCategorySuggestions.length === 0
                          ? -1
                          : prev < filteredCategorySuggestions.length - 1
                          ? prev + 1
                          : 0
                      );
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setCategoryDropdownOpen(true);
                      setHighlightedCategoryIdx((prev) =>
                        filteredCategorySuggestions.length === 0
                          ? -1
                          : prev > 0
                          ? prev - 1
                          : filteredCategorySuggestions.length - 1
                      );
                    } else if (
                      e.key === 'Enter' &&
                      categoryDropdownOpen &&
                      highlightedCategoryIdx >= 0 &&
                      filteredCategorySuggestions[highlightedCategoryIdx]
                    ) {
                      e.preventDefault();
                      setCategory(
                        filteredCategorySuggestions[highlightedCategoryIdx]
                      );
                      setCategoryDropdownOpen(false);
                      setCategoryFilterActive(false);
                      setHighlightedCategoryIdx(-1);
                    } else if (e.key === 'Escape' && categoryDropdownOpen) {
                      e.preventDefault();
                      e.stopPropagation();
                      setCategoryDropdownOpen(false);
                      setCategoryFilterActive(false);
                      setHighlightedCategoryIdx(-1);
                    }
                  }}
                  className="w-full pr-8 pl-12 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  required
                />
                <div className="absolute left-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                  {category && (
                    <button
                      type="button"
                      onClick={() => {
                        setCategory('');
                        setCategoryDropdownOpen(true);
                        setCategoryFilterActive(true);
                        setHighlightedCategoryIdx(-1);
                      }}
                      className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                      title="پاک کردن"
                      tabIndex={-1}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryDropdownOpen((prev) => !prev);
                      setCategoryFilterActive(false);
                    }}
                    className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                    title="نمایش لیست دسته‌بندی‌ها"
                    tabIndex={-1}
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        categoryDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Live Search Suggestions Dropdown for Category */}
              {categoryDropdownOpen &&
                (filteredCategorySuggestions.length > 0 || category.trim().length > 0) && (
                  <div className="absolute right-0 left-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                      {filteredCategorySuggestions.map((item, idx) => {
                        const isHighlighted = idx === highlightedCategoryIdx;
                        const isExact =
                          normalizeSearchText(item) === normalizeSearchText(category);
                        return (
                          <button
                            key={item}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setCategory(item);
                              setCategoryDropdownOpen(false);
                              setCategoryFilterActive(false);
                              setHighlightedCategoryIdx(-1);
                            }}
                            className={`w-full px-3 py-2.5 sm:py-2 text-right flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                              isHighlighted || isExact
                                ? 'bg-teal-50 text-teal-900 font-bold'
                                : 'text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            <span className="truncate font-semibold">{item}</span>
                          </button>
                        );
                      })}

                      {category.trim() && !hasExactCategoryMatch && (
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setCategory(category.trim());
                            setCategoryDropdownOpen(false);
                            setCategoryFilterActive(false);
                            setHighlightedCategoryIdx(-1);
                          }}
                          className="w-full px-3 py-2.5 sm:py-2 text-right flex items-center gap-1.5 text-xs text-teal-700 bg-teal-50/40 hover:bg-teal-50 font-semibold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            ثبت دسته‌بندی جدید: «{category.trim()}»
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
            </div>

            <div className="relative" ref={personContainerRef}>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ۶. شخص / محل *
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  role="combobox"
                  aria-expanded={personDropdownOpen}
                  aria-autocomplete="list"
                  placeholder="جستجو یا تایپ نام شخص / محل..."
                  value={personOrPlace}
                  onFocus={() => setPersonDropdownOpen(true)}
                  onChange={(e) => {
                    setPersonOrPlace(e.target.value);
                    setPersonDropdownOpen(true);
                    setHighlightedPersonIdx(-1);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      setPersonDropdownOpen(true);
                      setHighlightedPersonIdx((prev) =>
                        filteredPersonSuggestions.length === 0
                          ? -1
                          : prev < filteredPersonSuggestions.length - 1
                          ? prev + 1
                          : 0
                      );
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      setPersonDropdownOpen(true);
                      setHighlightedPersonIdx((prev) =>
                        filteredPersonSuggestions.length === 0
                          ? -1
                          : prev > 0
                          ? prev - 1
                          : filteredPersonSuggestions.length - 1
                      );
                    } else if (
                      e.key === 'Enter' &&
                      personDropdownOpen &&
                      highlightedPersonIdx >= 0 &&
                      filteredPersonSuggestions[highlightedPersonIdx]
                    ) {
                      e.preventDefault();
                      setPersonOrPlace(
                        filteredPersonSuggestions[highlightedPersonIdx].name
                      );
                      setPersonDropdownOpen(false);
                      setHighlightedPersonIdx(-1);
                    } else if (e.key === 'Escape' && personDropdownOpen) {
                      e.preventDefault();
                      e.stopPropagation();
                      setPersonDropdownOpen(false);
                      setHighlightedPersonIdx(-1);
                    }
                  }}
                  className="w-full pr-8 pl-12 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
                  required
                />
                <div className="absolute left-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                  {personOrPlace && (
                    <button
                      type="button"
                      onClick={() => {
                        setPersonOrPlace('');
                        setPersonDropdownOpen(true);
                        setHighlightedPersonIdx(-1);
                      }}
                      className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                      title="پاک کردن"
                      tabIndex={-1}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPersonDropdownOpen((prev) => !prev)}
                    className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                    title="نمایش لیست اشخاص و محل‌ها"
                    tabIndex={-1}
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        personDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Live Search Suggestions Dropdown */}
              {personDropdownOpen &&
                (filteredPersonSuggestions.length > 0 || personOrPlace.trim().length > 0) && (
                  <div className="absolute right-0 left-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                      {filteredPersonSuggestions.map((item, idx) => {
                        const isHighlighted = idx === highlightedPersonIdx;
                        const isExact =
                          normalizeSearchText(item.name) ===
                          normalizeSearchText(personOrPlace);
                        return (
                          <button
                            key={item.name}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setPersonOrPlace(item.name);
                              setPersonDropdownOpen(false);
                              setHighlightedPersonIdx(-1);
                            }}
                            className={`w-full px-3 py-2.5 sm:py-2 text-right flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                              isHighlighted || isExact
                                ? 'bg-teal-50 text-teal-900 font-bold'
                                : 'text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="truncate font-semibold">{item.name}</span>
                              {item.role && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] shrink-0">
                                  {item.role}
                                </span>
                              )}
                            </div>
                            {item.count > 0 && (
                              <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                                {formatPersianCount(item.count)} تراکنش
                              </span>
                            )}
                          </button>
                        );
                      })}

                      {personOrPlace.trim() && !hasExactPersonMatch && (
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setPersonOrPlace(personOrPlace.trim());
                            setPersonDropdownOpen(false);
                            setHighlightedPersonIdx(-1);
                          }}
                          className="w-full px-3 py-2.5 sm:py-2 text-right flex items-center gap-1.5 text-xs text-teal-700 bg-teal-50/40 hover:bg-teal-50 font-semibold cursor-pointer"
                        >
                          <UserPlus className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">
                            ثبت مورد جدید: «{personOrPlace.trim()}»
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ۷. مبلغ (ریال/تومان) *{' '}
                <span
                  className={`font-semibold ${
                    isWithdrawal ? 'text-red-600' : 'text-emerald-600'
                  }`}
                >
                  ({isWithdrawal ? 'هزینه' : 'واریز'})
                </span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                placeholder="50,000,000"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={`w-full px-3 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 tabular-nums text-left font-bold ${
                  isWithdrawal
                    ? 'border-red-300 focus:ring-red-600 text-red-700 bg-red-50/30'
                    : 'border-emerald-300 focus:ring-emerald-600 text-emerald-700 bg-emerald-50/30'
                }`}
                dir="ltr"
                required
              />
            </div>
          </div>

          {/* Deposit Payment Method & Payment Details Section (نقدی / بیعانه / چک) */}
          {!isWithdrawal && (
            <div className="p-3.5 sm:p-4 rounded-xl border border-emerald-200 bg-emerald-50/35 space-y-3.5 animate-in fade-in duration-150">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-950">
                  نحوه واریز و دریافت مبلغ *
                </span>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-white border border-emerald-200/80 rounded-lg w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('نقدی')}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                      paymentMethod === 'نقدی'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-800'
                    }`}
                  >
                    <Banknote className="w-3.5 h-3.5" />
                    <span>نقدی</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('بیعانه')}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                      paymentMethod === 'بیعانه'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-amber-50 hover:text-amber-800'
                    }`}
                  >
                    <BookmarkCheck className="w-3.5 h-3.5" />
                    <span>بیعانه</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('چک')}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-bold rounded-md transition-all cursor-pointer ${
                      paymentMethod === 'چک'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-indigo-50 hover:text-indigo-800'
                    }`}
                  >
                    <FileCheck2 className="w-3.5 h-3.5" />
                    <span>چک</span>
                  </button>
                </div>
              </div>

              {/* Dynamic Payment Details Fields */}
              {paymentMethod === 'نقدی' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-emerald-200/60">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      تحویل‌دهنده / واریزکننده
                    </label>
                    <input
                      type="text"
                      value={paymentDetails.payerOrDeliverer || ''}
                      onChange={(e) => updateDetailField('payerOrDeliverer', e.target.value)}
                      placeholder="نام پرداخت‌کننده یا تحویل‌دهنده"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      شماره رسید / پیگیری
                    </label>
                    <input
                      type="text"
                      value={paymentDetails.receiptNumber || ''}
                      onChange={(e) => updateDetailField('receiptNumber', e.target.value)}
                      placeholder="مثال: 124578"
                      dir="ltr"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 tabular-nums text-left"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      جزییات پرداخت نقدی
                    </label>
                    <input
                      type="text"
                      value={paymentDetails.detailsNote || ''}
                      onChange={(e) => updateDetailField('detailsNote', e.target.value)}
                      placeholder="توضیحات رسید یا محل تحویل..."
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>
              )}

              {paymentMethod === 'بیعانه' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-amber-200/70">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      بابت قرارداد / سفارش
                    </label>
                    <input
                      type="text"
                      value={paymentDetails.contractOrOrder || ''}
                      onChange={(e) => updateDetailField('contractOrOrder', e.target.value)}
                      placeholder="مثال: سفارش شیشه پروژه..."
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      تاریخ تسویه باقی‌مانده
                    </label>
                    <PersianDatePicker
                      value={paymentDetails.settlementDueDate || ''}
                      onChange={(val) => updateDetailField('settlementDueDate', val)}
                      placeholder="1405/09/01"
                      className="w-full pl-3 pr-9 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-600 tabular-nums text-left"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      شماره رسید / پیگیری
                    </label>
                    <input
                      type="text"
                      value={paymentDetails.receiptNumber || ''}
                      onChange={(e) => updateDetailField('receiptNumber', e.target.value)}
                      placeholder="شماره فیش یا رسید"
                      dir="ltr"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-600 tabular-nums text-left"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      جزییات بیعانه
                    </label>
                    <input
                      type="text"
                      value={paymentDetails.detailsNote || ''}
                      onChange={(e) => updateDetailField('detailsNote', e.target.value)}
                      placeholder="توضیحات بیعانه..."
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-600"
                    />
                  </div>
                </div>
              )}

              {paymentMethod === 'چک' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-indigo-200/70">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      شماره چک
                    </label>
                    <input
                      type="text"
                      value={paymentDetails.checkNumber || ''}
                      onChange={(e) => updateDetailField('checkNumber', e.target.value)}
                      placeholder="مثال: 482910"
                      dir="ltr"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600 tabular-nums text-left"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      شناسه صیادی (۱۶ رقمی)
                    </label>
                    <input
                      type="text"
                      value={paymentDetails.sayadId || ''}
                      onChange={(e) => updateDetailField('sayadId', e.target.value)}
                      placeholder="شناسه صیادی چک"
                      dir="ltr"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600 tabular-nums text-left"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      بانک صادرکننده چک
                    </label>
                    <input
                      type="text"
                      value={paymentDetails.checkBank || ''}
                      onChange={(e) => updateDetailField('checkBank', e.target.value)}
                      placeholder="مثال: بانک ملت"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      تاریخ سررسید چک
                    </label>
                    <PersianDatePicker
                      value={paymentDetails.checkDueDate || ''}
                      onChange={(val) => updateDetailField('checkDueDate', val)}
                      placeholder="1405/09/15"
                      className="w-full pl-3 pr-9 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600 tabular-nums text-left"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      نام صاحب / صادرکننده چک
                    </label>
                    <input
                      type="text"
                      value={paymentDetails.checkOwner || ''}
                      onChange={(e) => updateDetailField('checkOwner', e.target.value)}
                      placeholder="نام صاحب حساب چک"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      وضعیت چک
                    </label>
                    <select
                      value={paymentDetails.checkStatus || 'در جریان وصول'}
                      onChange={(e) =>
                        updateDetailField('checkStatus', e.target.value as CheckStatusType)
                      }
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600 font-medium cursor-pointer"
                    >
                      {CHECK_STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      جزییات تکمیلی چک
                    </label>
                    <input
                      type="text"
                      value={paymentDetails.detailsNote || ''}
                      onChange={(e) => updateDetailField('detailsNote', e.target.value)}
                      placeholder="توضیحات تکمیلی چک (بابت، واگذاری، شماره شعبه...)"
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Row 3: ۸. توضیحات & ۹. نام فایل */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="sm:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ۸. توضیحات (شرح سند بانکی)
              </label>
              <input
                type="text"
                placeholder="مثال: کارگری - انتقال از کارت ... به کارت ... شماره پیگیری ..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="sm:col-span-1">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                ۹. نام فایل مرجع
              </label>
              <input
                type="text"
                placeholder="ثبت دستی"
                value={sourceFile}
                onChange={(e) => setSourceFile(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          </div>

          <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
            <span className="hidden sm:inline text-xs text-slate-500">
              نام فایل مرجع برای ردیابی منبع هر تراکنش ذخیره می‌گردد
            </span>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-medium text-slate-700 bg-white sm:bg-slate-100 border border-slate-300 sm:border-transparent hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'در حال ذخیره...'
                    : mode === 'add'
                    ? 'ثبت تراکنش'
                    : 'ذخیره تغییرات'}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
