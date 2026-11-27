import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Search,
  Download,
  ExternalLink,
  Calendar,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  PlusCircle,
  Briefcase,
  CreditCard,
  AlertCircle,
  Sparkles,
  Pencil,
  Trash2,
  RotateCcw,
  FileEdit,
  Maximize2,
  Minimize2,
  UserCheck,
  Phone,
  Building2,
  Calculator,
  Printer,
  Zap,
  Save,
  Copy,
  Check,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { PersianTransactionDTO } from '../db/transactions.ts';
import { PersonProfileRecord } from '../db/schema.ts';
import { PersonProfileInput } from '../db/person-profiles.ts';
import {
  PersonReportItem,
  formatPersianRial,
  formatPersianCount,
  formatPersianDate,
  toPersianDigits,
  parsePersianNumber,
  toEnglishDigits,
  PERSIAN_COLUMNS,
  normalizePersianText,
  compareJalaliDates,
  getTodayJalaliString,
} from '../lib/financial-processing.ts';
import { PersianDatePicker } from './PersianDatePicker.tsx';

interface PersonDetailModalProps {
  isOpen: boolean;
  person: PersonReportItem | null;
  allTransactions: PersianTransactionDTO[];
  personProfile?: PersonProfileRecord | null;
  onSavePersonProfile?: (payload: PersonProfileInput) => Promise<PersonProfileRecord>;
  onClose: () => void;
  onNavigateToJournal: (personName: string) => void;
  onAddTransaction?: (payload: Record<string, unknown>, id?: number) => Promise<any>;
  onEditTransaction?: (payload: Record<string, unknown>, id?: number) => Promise<any>;
  onDeleteTransaction?: (id: number) => Promise<void>;
  onBatchDeleteTransactions?: (ids: number[]) => Promise<void>;
  nextSuggestedRowNumber?: number;
  canAdd?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canExport?: boolean;
  canViewLedger?: boolean;
}

const DEFAULT_ACCOUNTS = [
  'بانک گردشگری',
  'بانک ملی',
  'بانک ملت',
  'بانک سامان',
  'صندوق نقدی شرکت',
  'تنخواه گردان',
];

export const PERSON_ROLES = [
  'کارگر / پرسنل',
  'پیمانکار',
  'تأمین‌کننده / فروشنده',
  'مشتری',
  'راننده / حمل‌ونقل',
  'سایر',
] as const;

const PERSIAN_MONTH_NAMES: Record<string, string> = {
  '01': 'فروردین',
  '02': 'اردیبهشت',
  '03': 'خرداد',
  '04': 'تیر',
  '05': 'مرداد',
  '06': 'شهریور',
  '07': 'مهر',
  '08': 'آبان',
  '09': 'آذر',
  '10': 'دی',
  '11': 'بهمن',
  '12': 'اسفند',
};

/**
 * Extracts 'YYYY/MM' from a Persian date string and formats a human-readable month label (e.g. 'تیر ۱۴۰۵')
 */
export function extractPersianMonthInfo(dateStr: string): { key: string; label: string } | null {
  const normalized = toEnglishDigits(String(dateStr || '').trim());
  const match = normalized.match(/^(\d{4})\/(\d{1,2})/);
  if (!match) return null;
  const year = match[1];
  const month = match[2].padStart(2, '0');
  const key = `${year}/${month}`;
  const monthName = PERSIAN_MONTH_NAMES[month] || `ماه ${toPersianDigits(month)}`;
  return {
    key,
    label: `${monthName} ${toPersianDigits(year)}`,
  };
}

/**
 * Extracts 16-digit card numbers and 24-digit IR Sheba numbers mentioned in a person's bank transaction notes
 */
function detectBankDetailsFromTransactions(txs: PersianTransactionDTO[]): {
  cards: string[];
  shebas: string[];
} {
  const cardSet = new Set<string>();
  const shebaSet = new Set<string>();

  const excludedCompanyCard = String(
    import.meta.env.VITE_COMPANY_CARD_NUMBER || ''
  ).replace(/\D/g, '');

  for (const tx of txs) {
    const note = toEnglishDigits(String(tx['توضیحات'] || ''));
    // Look for 'به کارت 16digits' (excluding optional company source card from env)
    const destCardMatches = note.matchAll(/به کارت\s+(\d{16})/g);
    for (const m of destCardMatches) {
      if (m[1] && (!excludedCompanyCard || m[1] !== excludedCompanyCard)) {
        cardSet.add(m[1]);
      }
    }
    const shebaMatches = note.matchAll(/IR\d{24}/gi);
    for (const m of shebaMatches) {
      if (m[0]) {
        shebaSet.add(m[0].toUpperCase());
      }
    }
  }

  return {
    cards: Array.from(cardSet),
    shebas: Array.from(shebaSet),
  };
}

/**
 * Determines whether a transaction in a person's ledger is displayed as 'برداشت' or 'پرداخت'.
 * Strictly returns either 'برداشت' or 'پرداخت'.
 * Bank transfers / withdrawals / payments out -> 'برداشت' (Red, -)
 * Worker salary entitlements / monthly work / wages / payments in -> 'پرداخت' (Green, +)
 */
export function resolvePersonDocType(tx: PersianTransactionDTO): 'برداشت' | 'پرداخت' {
  const typeStr = String(tx['نوع تراکنش'] || '').trim();
  const noteStr = String(tx['توضیحات'] || '').trim();
  const categoryStr = String(tx['دسته‌بندی'] || '').trim();
  const rawAmount = Number(tx['مبلغ (ریال/تومان)']) || 0;

  // 1. Explicit direct match on type
  if (typeStr === 'پرداخت') {
    return 'پرداخت';
  }
  if (typeStr === 'برداشت') {
    return 'برداشت';
  }

  // 2. All bank deposits and received funds are strictly 'پرداخت' (Green, +)
  if (typeStr.includes('واریز') || typeStr.includes('دریافت') || typeStr.includes('درآمد')) {
    return 'پرداخت';
  }

  // 3. Work entitlements, monthly salaries, services, and sales are 'پرداخت' (Green, +)
  if (
    typeStr.includes('حقوق') ||
    typeStr.includes('دستمزد') ||
    typeStr.includes('کارکرد') ||
    typeStr.includes('استحقاق') ||
    typeStr.includes('طلب') ||
    typeStr.includes('فروش') ||
    typeStr.includes('خدمت') ||
    typeStr.includes('بستانکار')
  ) {
    return 'پرداخت';
  }

  // 4. Outgoing bank withdrawals, costs, expenses, and advances are 'برداشت' (Red, -)
  if (
    typeStr.includes('برداشت') ||
    typeStr.includes('هزینه') ||
    typeStr.includes('مساعده') ||
    typeStr.includes('کسر') ||
    typeStr.includes('بدهکار') ||
    typeStr.includes('خروج')
  ) {
    return 'برداشت';
  }

  // 5. Look at Note and Category text if typeStr is ambiguous
  const combined = `${noteStr} ${categoryStr}`.toLowerCase();
  if (
    combined.includes('کارکرد') ||
    combined.includes('استحقاق') ||
    combined.includes('طلبکار') ||
    combined.includes('فاکتور فروش') ||
    combined.includes('حقوق ماهانه')
  ) {
    return 'پرداخت';
  }
  if (combined.includes('مساعده') || combined.includes('کسورات')) {
    return 'برداشت';
  }

  // 6. Natural sign of the amount: positive is 'پرداخت' (Green, +), negative is 'برداشت' (Red, -)
  return rawAmount >= 0 ? 'پرداخت' : 'برداشت';
}

/**
 * Combines all specific details (wage nature, subject, transfer notes) for the 'شرح و بابت' column.
 */
export function resolvePersonRowDetails(tx: PersianTransactionDTO): {
  primaryDetail: string;
  secondaryDetail?: string;
  fullTitle: string;
} {
  const rawType = String(tx['نوع تراکنش'] || '').trim();
  const noteText = String(tx['توضیحات'] || '').trim();
  const categoryText = String(tx['دسته‌بندی'] || '').trim();

  const hasSpecificTypeDetail =
    rawType &&
    rawType !== 'برداشت' &&
    rawType !== 'پرداخت' &&
    rawType !== 'واریز';

  let primary = '';
  let secondary: string | undefined = undefined;

  if (hasSpecificTypeDetail && noteText && noteText !== '-') {
    if (noteText.includes(rawType)) {
      primary = noteText;
    } else {
      primary = `${rawType} - ${noteText}`;
    }
  } else if (noteText && noteText !== '-') {
    primary = noteText;
  } else if (hasSpecificTypeDetail) {
    primary = rawType;
  } else {
    primary = categoryText ? `بابت ${categoryText}` : 'ثبت در کارتابل مالی شخص';
  }

  if (tx['حساب/صندوق'] && !primary.includes(tx['حساب/صندوق'])) {
    secondary = `حساب: ${tx['حساب/صندوق']}`;
  }

  const fullTitle = [
    primary,
    secondary,
    tx['حساب/صندوق'] ? `حساب: ${tx['حساب/صندوق']}` : null,
    tx['نام فایل'] ? `مأخذ: ${tx['نام فایل']}` : null,
  ]
    .filter(Boolean)
    .join(' | ');

  return { primaryDetail: primary, secondaryDetail: secondary, fullTitle };
}

export const PersonDetailModal: React.FC<PersonDetailModalProps> = ({
  isOpen,
  person,
  allTransactions,
  personProfile,
  onSavePersonProfile,
  onClose,
  onNavigateToJournal,
  onAddTransaction,
  onEditTransaction,
  onDeleteTransaction,
  onBatchDeleteTransactions,
  nextSuggestedRowNumber,
  canAdd = true,
  canEdit = true,
  canDelete = false,
  canExport = true,
  canViewLedger = true,
}) => {
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeFormTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [modalSearch, setModalSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'bardasht' | 'pardakht'>('ALL');
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [isMaximized, setIsMaximized] = useState(false);
  const [sortField, setSortField] = useState<
    | 'rowNumber'
    | 'date'
    | 'docType'
    | 'amount'
    | 'runningBalance'
    | 'account'
    | 'category'
    | 'detail'
  >('rowNumber');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Level 1: Person Profile & Banking Form State
  const [showProfileForm, setShowProfileForm] = useState(false);
  const [profileRole, setProfileRole] = useState<string>('کارگر / پرسنل');
  const [profilePhone, setProfilePhone] = useState<string>('');
  const [profileNationalId, setProfileNationalId] = useState<string>('');
  const [profileCardNumber, setProfileCardNumber] = useState<string>('');
  const [profileShebaNumber, setProfileShebaNumber] = useState<string>('');
  const [profileBaseSalary, setProfileBaseSalary] = useState<string>('');
  const [profileDailyWage, setProfileDailyWage] = useState<string>('');
  const [profileDepartment, setProfileDepartment] = useState<string>('');
  const [profileNote, setProfileNote] = useState<string>('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Level 2 & Existing: Inline Quick Add & Edit Form state + Work Calculator
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingTx, setEditingTx] = useState<PersianTransactionDTO | null>(null);
  const [confirmDeleteModal, setConfirmDeleteModal] = useState<PersianTransactionDTO | null>(null);
  const [confirmBatchDeleteIds, setConfirmBatchDeleteIds] = useState<number[] | null>(null);
  const [selectedTxIds, setSelectedTxIds] = useState<number[]>([]);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [deletingTxId, setDeletingTxId] = useState<number | null>(null);

  const [entryMode, setEntryMode] = useState<'wage' | 'payment' | 'deposit'>('wage');
  const [formAmount, setFormAmount] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formAccount, setFormAccount] = useState('بانک گردشگری');
  const [formCategory, setFormCategory] = useState('حقوق و دستمزد');
  const [formSubject, setFormSubject] = useState('');
  const [formNote, setFormNote] = useState('');
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formBanner, setFormBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Work Calculator State (Level 2)
  const [showWorkCalc, setShowWorkCalc] = useState(false);
  const [calcDays, setCalcDays] = useState('30');
  const [calcDailyRate, setCalcDailyRate] = useState('');
  const [calcOvertimeAmount, setCalcOvertimeAmount] = useState('0');

  // Level 3: Print Formal Statement Preview State
  const [showPrintPreview, setShowPrintPreview] = useState(false);

  // Sync profile state when person or personProfile changes
  useEffect(() => {
    setProfileRole(personProfile?.role || 'کارگر / پرسنل');
    setProfilePhone(personProfile?.phone || '');
    setProfileNationalId(personProfile?.nationalId || '');
    setProfileCardNumber(personProfile?.cardNumber || '');
    setProfileShebaNumber(personProfile?.shebaNumber || '');
    setProfileBaseSalary(
      personProfile?.baseMonthlySalary && personProfile.baseMonthlySalary > 0
        ? String(personProfile.baseMonthlySalary)
        : ''
    );
    setProfileDailyWage(
      personProfile?.dailyWageRate && personProfile.dailyWageRate > 0
        ? String(personProfile.dailyWageRate)
        : ''
    );
    setProfileDepartment(personProfile?.projectOrDepartment || '');
    setProfileNote(personProfile?.note || '');

    // Pre-populate work calculator daily rate from profile if available
    if (personProfile?.dailyWageRate && personProfile.dailyWageRate > 0) {
      setCalcDailyRate(String(personProfile.dailyWageRate));
    } else if (personProfile?.baseMonthlySalary && personProfile.baseMonthlySalary > 0) {
      setCalcDailyRate(String(Math.round(personProfile.baseMonthlySalary / 30)));
    } else {
      setCalcDailyRate('');
    }
  }, [person?.personName, personProfile]);

  // Reset filters & forms when a new person is opened
  useEffect(() => {
    setModalSearch('');
    setTypeFilter('ALL');
    setSelectedMonth('ALL');
    setShowAddForm(false);
    setShowProfileForm(false);
    setShowWorkCalc(false);
    setShowPrintPreview(false);
    setEditingTx(null);
    setConfirmDeleteModal(null);
    setConfirmBatchDeleteIds(null);
    setSelectedTxIds([]);
    setBatchDeleting(false);
    setDeletingTxId(null);
    setFormBanner(null);
    setFormAmount('');
    setFormSubject('');
    setFormNote('');
    if (copiedTimerRef.current) {
      clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
    if (closeFormTimerRef.current) {
      clearTimeout(closeFormTimerRef.current);
      closeFormTimerRef.current = null;
    }
  }, [person?.personName]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      if (closeFormTimerRef.current) clearTimeout(closeFormTimerRef.current);
    };
  }, []);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showPrintPreview) {
          setShowPrintPreview(false);
        } else if (confirmBatchDeleteIds) {
          setConfirmBatchDeleteIds(null);
        } else if (confirmDeleteModal) {
          setConfirmDeleteModal(null);
        } else if (editingTx) {
          handleCancelEdit();
        } else if (showProfileForm) {
          setShowProfileForm(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, confirmDeleteModal, confirmBatchDeleteIds, editingTx, showPrintPreview, showProfileForm]);

  // Extract all transactions for this person (normalized Persian comparison)
  const personTransactions = useMemo(() => {
    if (!person) return [];
    const targetName = normalizePersianText(person.personName);
    return allTransactions.filter((tx) => {
      const txPerson = normalizePersianText(String(tx['شخص / محل'] || ''));
      return txPerson === targetName;
    });
  }, [person, allTransactions]);

  // Auto-detect card & sheba numbers from transaction notes
  const detectedBankInfo = useMemo(
    () => detectBankDetailsFromTransactions(personTransactions),
    [personTransactions]
  );

  // Level 2: Compute Chronological Cumulative Running Balance for every transaction ID
  const runningBalanceMap = useMemo(() => {
    const map = new Map<number, number>();
    const chronological = [...personTransactions].sort((a, b) => {
      const dateCmp = compareJalaliDates(String(a['تاریخ'] || ''), String(b['تاریخ'] || ''));
      if (dateCmp !== 0) return dateCmp;
      const rowCmp = (Number(a['ردیف']) || 0) - (Number(b['ردیف']) || 0);
      if (rowCmp !== 0) return rowCmp;
      return a.id - b.id;
    });

    let running = 0;
    for (const tx of chronological) {
      const raw = Math.abs(Number(tx['مبلغ (ریال/تومان)']) || 0);
      const docType = resolvePersonDocType(tx);
      if (docType === 'پرداخت') {
        running += raw;
      } else {
        running -= raw;
      }
      map.set(tx.id, running);
    }
    return map;
  }, [personTransactions]);

  // Level 2: Extract distinct Persian months from person's transactions
  const availableMonths = useMemo(() => {
    const monthMap = new Map<
      string,
      { key: string; label: string; count: number; wages: number; payments: number }
    >();

    for (const tx of personTransactions) {
      const info = extractPersianMonthInfo(tx['تاریخ']);
      if (!info) continue;
      const raw = Math.abs(Number(tx['مبلغ (ریال/تومان)']) || 0);
      const docType = resolvePersonDocType(tx);
      const existing = monthMap.get(info.key);
      if (!existing) {
        monthMap.set(info.key, {
          key: info.key,
          label: info.label,
          count: 1,
          wages: docType === 'پرداخت' ? raw : 0,
          payments: docType === 'برداشت' ? raw : 0,
        });
      } else {
        existing.count += 1;
        if (docType === 'پرداخت') existing.wages += raw;
        else existing.payments += raw;
      }
    }

    return Array.from(monthMap.values()).sort((a, b) => a.key.localeCompare(b.key));
  }, [personTransactions]);

  // Transactions scoped by selected month (for stats and table)
  const monthScopedTransactions = useMemo(() => {
    if (selectedMonth === 'ALL') return personTransactions;
    return personTransactions.filter((tx) => {
      const info = extractPersianMonthInfo(tx['تاریخ']);
      return info?.key === selectedMonth;
    });
  }, [personTransactions, selectedMonth]);

  // Calculate detailed stats from monthScopedTransactions
  const { firstDate, lastDate, totalWages, totalPayments } = useMemo(() => {
    if (monthScopedTransactions.length === 0) {
      return {
        firstDate: '-',
        lastDate: '-',
        totalWages: 0,
        totalPayments: 0,
      };
    }
    const dates = monthScopedTransactions
      .map((t) => String(t['تاریخ'] || ''))
      .filter(Boolean)
      .sort(compareJalaliDates);

    let wages = 0;
    let payments = 0;
    for (const tx of monthScopedTransactions) {
      const raw = Math.abs(Number(tx['مبلغ (ریال/تومان)']) || 0);
      const docType = resolvePersonDocType(tx);
      if (docType === 'پرداخت') {
        wages += raw;
      } else {
        payments += raw;
      }
    }

    return {
      firstDate: dates[0] || '-',
      lastDate: dates[dates.length - 1] || '-',
      totalWages: wages,
      totalPayments: payments,
    };
  }, [monthScopedTransactions]);

  // Initialize default date for form based on latest recorded date
  useEffect(() => {
    if (editingTx) return;
    if (lastDate && lastDate !== '-') {
      setFormDate(lastDate);
    } else {
      setFormDate(getTodayJalaliString());
    }
  }, [lastDate, showAddForm, editingTx]);

  // Counts of each document type within selected month scope
  const bardashtCount = useMemo(
    () => monthScopedTransactions.filter((t) => resolvePersonDocType(t) === 'برداشت').length,
    [monthScopedTransactions]
  );
  const pardakhtCount = useMemo(
    () => monthScopedTransactions.filter((t) => resolvePersonDocType(t) === 'پرداخت').length,
    [monthScopedTransactions]
  );

  const handleHeaderSort = (
    field:
      | 'rowNumber'
      | 'date'
      | 'docType'
      | 'amount'
      | 'runningBalance'
      | 'account'
      | 'category'
      | 'detail'
  ) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder(
        field === 'amount' || field === 'runningBalance' || field === 'date' ? 'desc' : 'asc'
      );
    }
  };

  const renderSortIcon = (
    field:
      | 'rowNumber'
      | 'date'
      | 'docType'
      | 'amount'
      | 'runningBalance'
      | 'account'
      | 'category'
      | 'detail'
  ) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0 opacity-60" />;
    }
    return sortOrder === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-teal-700 shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-teal-700 shrink-0" />
    );
  };

  // Filtered and sorted transactions inside modal
  const filteredPersonTransactions = useMemo(() => {
    const q = modalSearch.trim().toLowerCase();
    const filtered = monthScopedTransactions.filter((tx) => {
      const docType = resolvePersonDocType(tx);

      if (typeFilter === 'bardasht' && docType !== 'برداشت') return false;
      if (typeFilter === 'pardakht' && docType !== 'پرداخت') return false;

      if (!q) return true;
      const { primaryDetail, fullTitle } = resolvePersonRowDetails(tx);
      return (
        String(tx['تاریخ'] || '').toLowerCase().includes(q) ||
        String(tx['حساب/صندوق'] || '').toLowerCase().includes(q) ||
        String(tx['دسته‌بندی'] || '').toLowerCase().includes(q) ||
        docType.toLowerCase().includes(q) ||
        primaryDetail.toLowerCase().includes(q) ||
        fullTitle.toLowerCase().includes(q) ||
        String(tx['مبلغ (ریال/تومان)'] || '').includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'rowNumber') {
        cmp = (Number(a['ردیف']) || 0) - (Number(b['ردیف']) || 0);
      } else if (sortField === 'date') {
        cmp = compareJalaliDates(String(a['تاریخ'] || ''), String(b['تاریخ'] || ''));
        if (cmp === 0) {
          cmp = (Number(a['ردیف']) || 0) - (Number(b['ردیف']) || 0);
        }
      } else if (sortField === 'docType') {
        cmp = resolvePersonDocType(a).localeCompare(resolvePersonDocType(b), 'fa');
      } else if (sortField === 'amount') {
        const rawA = Math.abs(Number(a['مبلغ (ریال/تومان)']) || 0);
        const rawB = Math.abs(Number(b['مبلغ (ریال/تومان)']) || 0);
        const signedA = resolvePersonDocType(a) === 'پرداخت' ? rawA : -rawA;
        const signedB = resolvePersonDocType(b) === 'پرداخت' ? rawB : -rawB;
        cmp = signedA - signedB;
      } else if (sortField === 'runningBalance') {
        const balA = runningBalanceMap.get(a.id) ?? 0;
        const balB = runningBalanceMap.get(b.id) ?? 0;
        cmp = balA - balB;
      } else if (sortField === 'account') {
        cmp = String(a['حساب/صندوق'] || '').localeCompare(String(b['حساب/صندوق'] || ''), 'fa');
      } else if (sortField === 'category') {
        cmp = String(a['دسته‌بندی'] || '').localeCompare(String(b['دسته‌بندی'] || ''), 'fa');
      } else if (sortField === 'detail') {
        cmp = resolvePersonRowDetails(a).primaryDetail.localeCompare(
          resolvePersonRowDetails(b).primaryDetail,
          'fa'
        );
      }
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [
    monthScopedTransactions,
    modalSearch,
    typeFilter,
    sortField,
    sortOrder,
    runningBalanceMap,
  ]);

  // Net balance calculation
  const netBalance = totalWages - totalPayments;
  const isSettled = netBalance === 0 && monthScopedTransactions.length > 0;
  const isCreditor = netBalance > 0; // Person is owed money (wages earned > payments made)

  // Save Person Profile (Level 1)
  const handleSaveProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!person || !onSavePersonProfile) return;
    setProfileSaving(true);
    setFormBanner(null);
    try {
      const parsedBaseSalary = Math.abs(parsePersianNumber(profileBaseSalary));
      const parsedDailyWage = Math.abs(parsePersianNumber(profileDailyWage));
      await onSavePersonProfile({
        personName: person.personName,
        role: profileRole,
        phone: toEnglishDigits(profilePhone.trim()),
        nationalId: toEnglishDigits(profileNationalId.trim()),
        cardNumber: toEnglishDigits(profileCardNumber.replace(/\s|-/g, '').trim()),
        shebaNumber: toEnglishDigits(profileShebaNumber.replace(/\s/g, '').trim().toUpperCase()),
        baseMonthlySalary: parsedBaseSalary,
        dailyWageRate: parsedDailyWage,
        projectOrDepartment: profileDepartment.trim(),
        note: profileNote.trim(),
      });
      setFormBanner({
        type: 'success',
        text: `شناسنامه، اطلاعات بانکی و توافق حقوقی «${person.personName}» با موفقیت ذخیره شد.`,
      });
      setShowProfileForm(false);
    } catch (err: any) {
      setFormBanner({
        type: 'error',
        text: err.message || 'خطا در ذخیره شناسنامه شخص.',
      });
    } finally {
      setProfileSaving(false);
    }
  };

  // Copy helper for card / sheba numbers
  const handleCopyText = (text: string, label: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text);
    setCopiedField(label);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => {
      setCopiedField(null);
      copiedTimerRef.current = null;
    }, 1800);
  };

  // Quick 1-click fill of Base Monthly Salary into the Add Document Form
  const handleQuickPrepareMonthlySalary = () => {
    const baseSal =
      personProfile?.baseMonthlySalary ||
      Math.abs(parsePersianNumber(profileBaseSalary)) ||
      (personProfile?.dailyWageRate ? personProfile.dailyWageRate * 30 : 0);
    if (!baseSal || baseSal <= 0) return;

    setEditingTx(null);
    setEntryMode('wage');
    setFormAmount(String(baseSal));
    const activeMonthObj = availableMonths.find((m) => m.key === selectedMonth);
    const monthTitle = activeMonthObj ? activeMonthObj.label : 'ماه جاری';
    setFormSubject(`حقوق و کارکرد ماهانه (${monthTitle})`);
    setFormCategory('حقوق و دستمزد');
    setShowAddForm(true);
    setFormBanner({
      type: 'success',
      text: `مبلغ توافقی حقوق ماهانه (${formatPersianRial(baseSal, true)} ریال) در فرم آماده ثبت شد. تاریخ را بررسی و دکمه ثبت نهایی را بزنید.`,
    });
  };

  // Apply Work Calculator into Form Amount & Subject (Level 2)
  const handleApplyWorkCalculator = () => {
    const days = Math.max(0, parsePersianNumber(calcDays));
    const daily = Math.max(0, parsePersianNumber(calcDailyRate));
    const overtime = Math.max(0, parsePersianNumber(calcOvertimeAmount));
    const totalCalculated = days * daily + overtime;
    if (totalCalculated <= 0) {
      setFormBanner({
        type: 'error',
        text: 'لطفاً تعداد روز و نرخ دستمزد روزانه را برای محاسبه وارد نمایید.',
      });
      return;
    }
    setEntryMode('wage');
    setFormAmount(String(totalCalculated));
    const parts = [`کارکرد ${toPersianDigits(days)} روز (روزمزد ${formatPersianRial(daily)} ریال)`];
    if (overtime > 0) {
      parts.push(`اضافه‌کاری و پاداش ${formatPersianRial(overtime)} ریال`);
    }
    setFormSubject(parts.join(' + '));
    setShowWorkCalc(false);
  };

  // Start editing a transaction record
  const handleStartEdit = (tx: PersianTransactionDTO) => {
    setEditingTx(tx);
    setShowAddForm(true);
    setFormBanner(null);

    const rawAmount = Math.abs(Number(tx['مبلغ (ریال/تومان)']) || 0);
    setFormAmount(rawAmount > 0 ? String(rawAmount) : '');
    setFormDate(tx['تاریخ'] || '');
    setFormAccount(tx['حساب/صندوق'] || DEFAULT_ACCOUNTS[0]);
    setFormCategory(tx['دسته‌بندی'] || 'حقوق و دستمزد');

    const docType = resolvePersonDocType(tx);
    setEntryMode(docType === 'پرداخت' ? 'wage' : 'payment');

    const { primaryDetail, secondaryDetail } = resolvePersonRowDetails(tx);
    setFormSubject(primaryDetail);
    setFormNote(
      tx['توضیحات'] && tx['توضیحات'] !== primaryDetail && tx['توضیحات'] !== '-'
        ? tx['توضیحات']
        : secondaryDetail || ''
    );
  };

  // Cancel editing mode
  const handleCancelEdit = () => {
    setEditingTx(null);
    setFormAmount('');
    setFormSubject('');
    setFormNote('');
    if (lastDate && lastDate !== '-') {
      setFormDate(lastDate);
    }
    setFormBanner(null);
    if (!canAdd) {
      setShowAddForm(false);
    }
  };

  // Delete transaction record
  const handleDeleteRecord = async (tx: PersianTransactionDTO) => {
    if (!onDeleteTransaction) return;
    setDeletingTxId(tx.id);
    try {
      await onDeleteTransaction(tx.id);
      setSelectedTxIds((prev) => prev.filter((id) => id !== tx.id));
      setFormBanner({
        type: 'success',
        text: `سند مالی ردیف ${formatPersianCount(tx['ردیف'])} حذف گردید.`,
      });
      if (editingTx?.id === tx.id) {
        handleCancelEdit();
      }
      setConfirmDeleteModal(null);
    } catch (err: any) {
      setFormBanner({ type: 'error', text: err.message || 'خطا در حذف سند.' });
    } finally {
      setDeletingTxId(null);
    }
  };

  // Batch delete selected transactions in PersonDetailModal
  const handleTogglePersonTxSelection = (txId: number) => {
    setSelectedTxIds((prev) =>
      prev.includes(txId) ? prev.filter((id) => id !== txId) : [...prev, txId]
    );
  };

  const handleToggleAllPersonTx = () => {
    const visibleIds = filteredPersonTransactions.map((t) => t.id);
    const prevSet = new Set(selectedTxIds);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => prevSet.has(id));
    if (allSelected) {
      const visSet = new Set(visibleIds);
      setSelectedTxIds((prev) => prev.filter((id) => !visSet.has(id)));
    } else {
      const next = new Set(prevSet);
      visibleIds.forEach((id) => next.add(id));
      setSelectedTxIds(Array.from(next));
    }
  };

  const handleConfirmBatchDeleteInModal = async () => {
    if (!confirmBatchDeleteIds || confirmBatchDeleteIds.length === 0) return;
    setBatchDeleting(true);
    try {
      if (onBatchDeleteTransactions) {
        await onBatchDeleteTransactions(confirmBatchDeleteIds);
      } else if (onDeleteTransaction) {
        for (const id of confirmBatchDeleteIds) {
          await onDeleteTransaction(id);
        }
      }
      const deletedSet = new Set(confirmBatchDeleteIds);
      setSelectedTxIds((prev) => prev.filter((id) => !deletedSet.has(id)));
      if (editingTx && deletedSet.has(editingTx.id)) {
        handleCancelEdit();
      }
      setFormBanner({
        type: 'success',
        text: `${formatPersianCount(confirmBatchDeleteIds.length)} سند مالی به صورت دسته‌ای حذف گردید.`,
      });
      setConfirmBatchDeleteIds(null);
    } catch (err: any) {
      setFormBanner({ type: 'error', text: err.message || 'خطا در حذف دسته‌ای اسناد.' });
    } finally {
      setBatchDeleting(false);
    }
  };

  // Submit new or edited transaction from person's kartable
  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!person) return;
    const saveFn = editingTx ? onEditTransaction || onAddTransaction : onAddTransaction;
    if (!saveFn) return;

    const parsedNum = parsePersianNumber(formAmount);
    if (!parsedNum || parsedNum <= 0) {
      setFormBanner({ type: 'error', text: 'لطفاً مبلغ معتبری به ریال وارد نمایید.' });
      return;
    }

    if (!formDate.trim()) {
      setFormBanner({ type: 'error', text: 'لطفاً تاریخ سند را وارد نمایید.' });
      return;
    }

    setFormSubmitting(true);
    setFormBanner(null);

    let transactionType: 'برداشت' | 'پرداخت' = 'برداشت';
    let category = formCategory || 'حقوق و دستمزد';

    if (entryMode === 'wage') {
      transactionType = 'پرداخت';
      category = formCategory || 'حقوق و دستمزد';
    } else {
      transactionType = 'برداشت';
      category = formCategory || 'حقوق و دستمزد';
    }

    let maxRowInLedger = 0;
    for (const t of allTransactions) {
      const n = Number(t['ردیف']) || 0;
      if (n > maxRowInLedger) maxRowInLedger = n;
    }
    const finalRowNumber = editingTx
      ? Number(editingTx['ردیف']) || editingTx.id
      : nextSuggestedRowNumber || maxRowInLedger + 1;

    const fullNote =
      [formSubject.trim(), formNote.trim()].filter(Boolean).join(' - ') || 'ثبت در کارتابل شخص';

    const payload = {
      rowNumber: finalRowNumber,
      date: formDate.trim(),
      type: transactionType,
      account: formAccount,
      category: category,
      description: person.personName,
      amount: parsedNum,
      note: fullNote,
      sourceFile: editingTx ? editingTx['نام فایل'] || 'کارتابل شخص' : 'کارتابل شخص',
      paymentMethod: editingTx ? editingTx['روش پرداخت'] || '' : '',
      paymentDetails: editingTx ? editingTx['جزییات پرداخت'] || '' : '',
    };

    try {
      await saveFn(payload, editingTx?.id);
      if (editingTx) {
        setFormBanner({
          type: 'success',
          text: `سند مالی ردیف ${formatPersianCount(finalRowNumber)} با موفقیت ویرایش و ذخیره شد.`,
        });
        setEditingTx(null);
      } else {
        setFormBanner({
          type: 'success',
          text: `سند مالی به عنوان «${transactionType}» به مبلغ ${formatPersianRial(
            parsedNum,
            true
          )} ریال با موفقیت در کارتابل ${person.personName} ثبت شد.`,
        });
      }
      setFormAmount('');
      setFormSubject('');
      setFormNote('');
      if (closeFormTimerRef.current) clearTimeout(closeFormTimerRef.current);
      closeFormTimerRef.current = setTimeout(() => {
        setShowAddForm(false);
        closeFormTimerRef.current = null;
      }, 1500);
    } catch (err: any) {
      setFormBanner({ type: 'error', text: err.message || 'خطا در ثبت سند در پایگاه داده.' });
    } finally {
      setFormSubmitting(false);
    }
  };

  // Export person's transactions to Excel (including cumulative balance column)
  const handleExportPersonExcel = async () => {
    if (!person || filteredPersonTransactions.length === 0) return;
    const XLSX = await import('xlsx');
    const cleanExportRows = filteredPersonTransactions.map((row) => {
      const docType = resolvePersonDocType(row);
      const { primaryDetail } = resolvePersonRowDetails(row);
      const runningBal = runningBalanceMap.get(row.id) ?? 0;
      return {
        'ردیف': row['ردیف'],
        'تاریخ': row['تاریخ'],
        'نوع تراکنش': docType,
        'حساب/صندوق': row['حساب/صندوق'],
        'دسته‌بندی': row['دسته‌بندی'],
        'شخص / محل': row['شخص / محل'],
        'مبلغ (ریال/تومان)': row['مبلغ (ریال/تومان)'],
        'مانده تجمعی (ریال)': runningBal,
        'توضیحات': primaryDetail,
        'نام فایل': row['نام فایل'],
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(cleanExportRows, {
      header: [...PERSIAN_COLUMNS.slice(0, 7), 'مانده تجمعی (ریال)', ...PERSIAN_COLUMNS.slice(7)],
    });
    const workbook = XLSX.utils.book_new();
    workbook.Workbook = {
      Views: [{ RTL: true }],
    };
    XLSX.utils.book_append_sheet(workbook, worksheet, `کاردکس - ${person.personName.slice(0, 20)}`);
    const dateStr = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `kardex-${person.personName.replace(/\s+/g, '_')}-${dateStr}.xlsx`);
  };

  if (!isOpen || !person) return null;

  const activeCardNumber = personProfile?.cardNumber || detectedBankInfo.cards[0] || '';
  const activeShebaNumber = personProfile?.shebaNumber || detectedBankInfo.shebas[0] || '';
  const activeRole = personProfile?.role || 'کارگر / پرسنل';
  const activeBaseSalary = personProfile?.baseMonthlySalary || 0;
  const activeDailyWage = personProfile?.dailyWageRate || 0;
  const selectedMonthLabel =
    selectedMonth === 'ALL'
      ? 'کلیه دوره‌ها'
      : availableMonths.find((m) => m.key === selectedMonth)?.label || selectedMonth;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      dir="rtl"
    >
      <div
        className={`relative flex flex-col bg-white shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150 transition-all ${
          isMaximized
            ? 'w-full h-[100dvh] sm:w-[99vw] max-w-none sm:h-[97vh] rounded-none sm:rounded-2xl'
            : 'w-full h-[96dvh] sm:w-[96vw] sm:max-w-[1360px] sm:h-[93vh] rounded-t-2xl sm:rounded-2xl'
        }`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="person-detail-title"
      >
        {/* Header Bar */}
        <div className="px-3.5 sm:px-5 py-2.5 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          {/* Header Left/Right: Compact Identity & Essential Metadata */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-lg bg-teal-700 text-white flex items-center justify-center shadow-2xs shrink-0 font-bold text-sm">
              {person.personName.slice(0, 1)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h3
                  id="person-detail-title"
                  className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate max-w-[180px] sm:max-w-none"
                >
                  {person.personName}
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1 ${
                    isSettled
                      ? 'bg-blue-50 text-blue-800 border border-blue-200'
                      : isCreditor
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}
                >
                  {isSettled ? 'تسویه کامل' : isCreditor ? 'بستانکار' : 'بدهکار'}
                </span>
                <span className="text-[11px] text-slate-500 tabular-nums truncate">
                  {activeRole}
                  {personProfile?.projectOrDepartment ? ` · ${personProfile.projectOrDepartment}` : ''}
                  {' · '}
                  {formatPersianCount(personTransactions.length)} سند
                </span>
                {activeCardNumber && (
                  <button
                    type="button"
                    onClick={() => handleCopyText(activeCardNumber, 'card')}
                    className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-teal-800 tabular-nums cursor-pointer"
                    title={`کپی شماره کارت: ${toPersianDigits(activeCardNumber)}`}
                  >
                    <CreditCard className="w-3 h-3 text-teal-700" />
                    <span>...{toPersianDigits(activeCardNumber.slice(-4))}</span>
                    {copiedField === 'card' ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Copy className="w-2.5 h-2.5 opacity-60" />
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Header Action Buttons: Compact & Grouped */}
          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto justify-end">
            {canAdd && activeBaseSalary > 0 && !editingTx && (
              <button
                type="button"
                onClick={handleQuickPrepareMonthlySalary}
                className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors cursor-pointer"
                title={`ثبت سریع حقوق پایه ماهانه (${formatPersianRial(activeBaseSalary)} ریال)`}
              >
                <Zap className="w-3.5 h-3.5 text-emerald-700" />
                <span className="hidden sm:inline">حقوق پایه</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowProfileForm((prev) => !prev);
                setFormBanner(null);
              }}
              className={`min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer border ${
                showProfileForm
                  ? 'bg-slate-800 text-white border-slate-900'
                  : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
              }`}
              title="شناسنامه، شماره کارت/شبا و توافق حقوقی"
            >
              <UserCheck className="w-3.5 h-3.5 text-teal-700" />
              <span>شناسنامه</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPrintPreview(true)}
              className="min-h-[36px] sm:min-h-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
              title="چاپ برگه صورت‌حساب رسمی و تسویه حساب (A4)"
            >
              <Printer className="w-3.5 h-3.5 text-teal-700" />
              <span>چاپ</span>
            </button>

            {(canAdd || (canEdit && editingTx)) && (onAddTransaction || onEditTransaction) && (
              <button
                type="button"
                onClick={() => {
                  if (editingTx) {
                    handleCancelEdit();
                  } else {
                    setShowAddForm((prev) => !prev);
                    setFormBanner(null);
                  }
                }}
                className={`min-h-[36px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer shadow-2xs ${
                  editingTx
                    ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                    : showAddForm
                    ? 'bg-slate-200 text-slate-800'
                    : 'bg-teal-700 hover:bg-teal-800 text-white'
                }`}
              >
                {editingTx ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5 text-amber-700" />
                    <span>انصراف</span>
                  </>
                ) : (
                  <>
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>{showAddForm ? 'بستن فرم' : 'ثبت سند'}</span>
                  </>
                )}
              </button>
            )}

            <div className="hidden sm:block h-4 w-px bg-slate-200 mx-0.5" />

            <button
              type="button"
              onClick={() => setIsMaximized((prev) => !prev)}
              className="hidden sm:inline-flex p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 rounded-lg transition-colors cursor-pointer"
              title={isMaximized ? 'اندازه پیش‌فرض' : 'تمام‌صفحه'}
            >
              {isMaximized ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 inline-flex items-center justify-center p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition-colors cursor-pointer"
              title="بستن پنجره (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable & Flex-Scaled Body Content */}
        <div className="p-3 sm:p-5 overflow-y-auto flex-1 min-h-0 flex flex-col gap-3 sm:gap-3.5">
          {/* Quick Notification in Modal */}
          {formBanner && (
            <div
              className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 shrink-0 animate-in fade-in ${
                formBanner.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {formBanner.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                )}
                <span>{formBanner.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setFormBanner(null)}
                className="p-1 hover:bg-black/5 rounded-md"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* LEVEL 1: Person Profile & Banking Information Editor */}
          {showProfileForm && (
            <form
              onSubmit={handleSaveProfileSubmit}
              className="p-4 sm:p-5 bg-slate-50 rounded-2xl border border-slate-300 shadow-xs space-y-4 shrink-0 animate-in slide-in-from-top-2 duration-150"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-teal-700" />
                  <h4 className="text-sm font-bold text-slate-900">
                    شناسنامه، اطلاعات بانکی و توافق حقوقی «{person.personName}»
                  </h4>
                </div>
                {(detectedBankInfo.cards.length > 0 || detectedBankInfo.shebas.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (detectedBankInfo.cards[0] && !profileCardNumber) {
                        setProfileCardNumber(detectedBankInfo.cards[0]);
                      }
                      if (detectedBankInfo.shebas[0] && !profileShebaNumber) {
                        setProfileShebaNumber(detectedBankInfo.shebas[0]);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-teal-800 bg-teal-100/80 hover:bg-teal-200/80 rounded-lg transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 text-teal-700" />
                    <span>تکمیل خودکار شماره کارت/شبا از اسناد بانکی</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {/* Role */}
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 block">نقش / گروه طرف‌حساب:</label>
                  <select
                    value={profileRole}
                    onChange={(e) => setProfileRole(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    {PERSON_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Project / Department */}
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 block">پروژه / محل خدمت / سمت:</label>
                  <input
                    type="text"
                    value={profileDepartment}
                    onChange={(e) => setProfileDepartment(e.target.value)}
                    placeholder="مثلاً کارگاه تولید، راننده سیلیس..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {/* Phone */}
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 block">شماره تماس / موبایل:</label>
                  <input
                    type="text"
                    value={profilePhone}
                    onChange={(e) => setProfilePhone(e.target.value)}
                    placeholder="۰۹۱۲..."
                    className="w-full px-3 py-2 tabular-nums border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {/* National ID */}
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 block">کد ملی / شناسه:</label>
                  <input
                    type="text"
                    value={profileNationalId}
                    onChange={(e) => setProfileNationalId(e.target.value)}
                    placeholder="کد ملی ۱۰ رقمی"
                    className="w-full px-3 py-2 tabular-nums border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {/* Card Number */}
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 block">شماره کارت بانکی (۱۶ رقمی):</label>
                  <input
                    type="text"
                    value={profileCardNumber}
                    onChange={(e) => setProfileCardNumber(e.target.value)}
                    placeholder="۶۰۳۷۹۹..."
                    className="w-full px-3 py-2 tabular-nums border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {/* Sheba Number */}
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 block">شماره شبا (IR):</label>
                  <input
                    type="text"
                    value={profileShebaNumber}
                    onChange={(e) => setProfileShebaNumber(e.target.value)}
                    placeholder="IR..."
                    className="w-full px-3 py-2 tabular-nums border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {/* Base Monthly Salary */}
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 flex items-center justify-between">
                    <span>حقوق پایه ماهانه (ریال):</span>
                    {profileBaseSalary && (
                      <span className="text-[10px] text-teal-700 tabular-nums">
                        {formatPersianRial(parsePersianNumber(profileBaseSalary))}
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={profileBaseSalary}
                    onChange={(e) => setProfileBaseSalary(e.target.value)}
                    placeholder="مثلاً ۵۰,۰۰۰,۰۰۰"
                    className="w-full px-3 py-2 tabular-nums font-bold border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {/* Daily Wage Rate */}
                <div className="space-y-1">
                  <label className="font-bold text-slate-700 flex items-center justify-between">
                    <span>نرخ دستمزد روزانه (ریال):</span>
                    {profileDailyWage && (
                      <span className="text-[10px] text-teal-700 tabular-nums">
                        {formatPersianRial(parsePersianNumber(profileDailyWage))}
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={profileDailyWage}
                    onChange={(e) => setProfileDailyWage(e.target.value)}
                    placeholder="مثلاً ۱,۷۰۰,۰۰۰"
                    className="w-full px-3 py-2 tabular-nums font-bold border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-200">
                <input
                  type="text"
                  value={profileNote}
                  onChange={(e) => setProfileNote(e.target.value)}
                  placeholder="توضیحات ثابت پرونده (شماره قرارداد، شرایط تسویه، بانک مقصد و...)"
                  className="w-full sm:flex-1 min-w-0 px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowProfileForm(false)}
                    className="w-full sm:w-auto min-h-[40px] sm:min-h-0 px-3.5 py-2 text-xs font-semibold text-slate-600 bg-white sm:bg-transparent border border-slate-200 sm:border-transparent hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer"
                  >
                    بستن
                  </button>
                  <button
                    type="submit"
                    disabled={profileSaving}
                    className="w-full sm:w-auto min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{profileSaving ? 'در حال ذخیره...' : 'ذخیره شناسنامه شخص'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* 1. Wages vs. Payments Comparison Balance Bar */}
          <div className="bg-slate-50/90 rounded-2xl p-3.5 border border-slate-200 shadow-2xs space-y-2.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Briefcase className="w-4 h-4 text-teal-700" />
                <span>
                  تراز کارکرد و حقوق در برابر هزینه‌های پرداختی ({selectedMonthLabel}):
                </span>
              </span>
              <span className="text-xs tabular-nums text-slate-600">
                بازه زمانی: {formatPersianDate(firstDate)} تا {formatPersianDate(lastDate)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              {/* Total Earned Wages */}
              <div className="bg-white p-3 rounded-xl border border-emerald-200 shadow-2xs">
                <span className="text-slate-500 text-[11px] block">
                  ۱. کل کارکرد، حقوق استحقاقی و خدمات (+ پرداخت):
                </span>
                <span className="text-base font-black text-emerald-800 tabular-nums block mt-0.5">
                  +{formatPersianRial(totalWages, false)}
                  <span className="text-[11px] font-normal mr-1 text-emerald-700">ریال</span>
                </span>
                <span className="text-[10px] text-emerald-600 mt-1 block">
                  طلب شخص بابت دستمزد، کارکرد ماهانه یا فاکتور
                </span>
              </div>

              {/* Total Payments Made */}
              <div className="bg-white p-3 rounded-xl border border-rose-200 shadow-2xs">
                <span className="text-slate-500 text-[11px] block">
                  ۲. کل مبالغ برداشت‌شده، مساعده و تسویه‌ها (- برداشت):
                </span>
                <span className="text-base font-black text-rose-800 tabular-nums block mt-0.5">
                  -{formatPersianRial(totalPayments, false)}
                  <span className="text-[11px] font-normal mr-1 text-rose-700">ریال</span>
                </span>
                <span className="text-[10px] text-rose-600 mt-1 block">
                  واریز به حساب شخص، مساعده و تسویه نقدی
                </span>
              </div>

              {/* Remaining Settlement Balance */}
              <div
                className={`p-3 rounded-xl border shadow-2xs ${
                  isSettled
                    ? 'bg-blue-50/80 border-blue-200'
                    : isCreditor
                    ? 'bg-amber-50/80 border-amber-200'
                    : 'bg-rose-50/80 border-rose-200'
                }`}
              >
                <span className="text-slate-600 text-[11px] block font-semibold">
                  ۳. وضعیت نهایی تراز و مانده حساب ({selectedMonthLabel}):
                </span>
                <span
                  className={`text-base font-black tabular-nums block mt-0.5 ${
                    isSettled
                      ? 'text-blue-900'
                      : isCreditor
                      ? 'text-amber-900'
                      : 'text-rose-900'
                  }`}
                >
                  {formatPersianRial(netBalance, true)}
                  <span className="text-[11px] font-normal mr-1">ریال</span>
                </span>
                <span className="text-[10px] font-bold mt-1 block">
                  {isSettled
                    ? '✓ بدون مانده — حساب کاملاً تسویه است'
                    : isCreditor
                    ? 'بستانکار — باقی‌مانده دستمزد پرداخت‌نشده به شخص'
                    : 'بدهکار — مساعده و پرداختی بیش از کارکرد ثبت‌شده'}
                </span>
              </div>
            </div>
          </div>

          {/* 2. Interactive Registration & Edit Form in Person's Kartable */}
          {showAddForm &&
            ((canAdd && !editingTx) || (canEdit && editingTx)) &&
            (onAddTransaction || onEditTransaction) && (
              <form
                onSubmit={handleFormSubmit}
                className={`p-4 sm:p-5 rounded-2xl border shadow-sm space-y-4 shrink-0 animate-in slide-in-from-top-2 duration-150 ${
                  editingTx
                    ? 'bg-gradient-to-br from-amber-50/80 via-white to-amber-50/40 border-amber-300 ring-2 ring-amber-400/20'
                    : 'bg-gradient-to-br from-teal-50/70 to-slate-50 border-teal-200'
                }`}
              >
                {/* Form Mode Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5">
                  <div className="flex items-center gap-2">
                    {editingTx ? (
                      <>
                        <FileEdit className="w-4 h-4 text-amber-700" />
                        <h4 className="text-sm font-bold text-slate-900">
                          ویرایش سند مالی ردیف {formatPersianCount(editingTx['ردیف'])} مربوط به «
                          {person.personName}»
                        </h4>
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                          حالت ویرایش
                        </span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 text-teal-700" />
                        <h4 className="text-sm font-bold text-slate-900">
                          ثبت سند جدید در کارتابل «{person.personName}»
                        </h4>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Level 2: Toggle Work & Wage Calculator */}
                    <button
                      type="button"
                      onClick={() => setShowWorkCalc((prev) => !prev)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer border ${
                        showWorkCalc
                          ? 'bg-teal-700 text-white border-teal-800'
                          : 'bg-white text-teal-800 border-teal-300 hover:bg-teal-50'
                      }`}
                    >
                      <Calculator className="w-3.5 h-3.5" />
                      <span>ماشین‌حساب کارکرد روزمزد / اضافه‌کاری</span>
                    </button>

                    {editingTx && (
                      <button
                        type="button"
                        onClick={handleCancelEdit}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 hover:text-amber-950 bg-amber-100 hover:bg-amber-200 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>انصراف از ویرایش</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Level 2: Work & Daily Wage Calculator Panel */}
                {showWorkCalc && (
                  <div className="p-3.5 bg-white rounded-xl border border-teal-200 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between text-xs font-bold text-teal-900">
                      <span className="flex items-center gap-1.5">
                        <Calculator className="w-4 h-4 text-teal-700" />
                        <span>محاسبه خودکار مبلغ کارکرد بر اساس تعداد روز و دستمزد روزانه:</span>
                      </span>
                      <span className="tabular-nums text-emerald-700">
                        جمع محاسبه‌شده:{' '}
                        {formatPersianRial(
                          Math.max(0, parsePersianNumber(calcDays)) *
                            Math.max(0, parsePersianNumber(calcDailyRate)) +
                            Math.max(0, parsePersianNumber(calcOvertimeAmount)),
                          true
                        )}{' '}
                        ریال
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs items-end">
                      <div className="space-y-1">
                        <label className="text-slate-600 font-semibold block">تعداد روز کارکرد:</label>
                        <input
                          type="text"
                          value={calcDays}
                          onChange={(e) => setCalcDays(e.target.value)}
                          placeholder="۳۰"
                          className="w-full px-3 py-1.5 tabular-nums font-bold border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-600 font-semibold block">نرخ روزمزد (ریال):</label>
                        <input
                          type="text"
                          value={calcDailyRate}
                          onChange={(e) => setCalcDailyRate(e.target.value)}
                          placeholder="مثلاً ۱,۷۰۰,۰۰۰"
                          className="w-full px-3 py-1.5 tabular-nums font-bold border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-600 font-semibold block">اضافه‌کاری / پاداش (ریال):</label>
                        <input
                          type="text"
                          value={calcOvertimeAmount}
                          onChange={(e) => setCalcOvertimeAmount(e.target.value)}
                          placeholder="۰"
                          className="w-full px-3 py-1.5 tabular-nums font-bold border border-slate-300 rounded-lg"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyWorkCalculator}
                        className="px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer"
                      >
                        درج مبلغ و شرح کارکرد در فرم
                      </button>
                    </div>
                  </div>
                )}

                {/* Entry Mode Selector */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">نوع سند و عملیات مالی:</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {/* Payment / Work Entitlement */}
                    <button
                      type="button"
                      onClick={() => {
                        setEntryMode('wage');
                        if (!editingTx && !formSubject) {
                          setFormSubject('حقوق و کارکرد ماهانه');
                        }
                      }}
                      className={`p-3 rounded-xl border text-right transition-all cursor-pointer flex items-center gap-3 ${
                        entryMode === 'wage'
                          ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs ring-2 ring-emerald-500/20'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div
                        className={`p-2 rounded-lg ${
                          entryMode === 'wage'
                            ? 'bg-emerald-700/60'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        <Briefcase className="w-4 h-4 shrink-0" />
                      </div>
                      <div>
                        <div className="text-xs font-bold">پرداخت (کارکرد / دستمزد)</div>
                        <div
                          className={`text-[10px] mt-0.5 ${
                            entryMode === 'wage' ? 'text-emerald-100' : 'text-slate-400'
                          }`}
                        >
                          افزایش استحقاق و طلبکاری بابت کارکرد، خدمات یا دستمزد (+ سبز)
                        </div>
                      </div>
                    </button>

                    {/* Withdrawal / Transfer to Person */}
                    <button
                      type="button"
                      onClick={() => {
                        setEntryMode('payment');
                        if (!editingTx && !formSubject) {
                          setFormSubject('برداشت وجه و تسویه');
                        }
                      }}
                      className={`p-3 rounded-xl border text-right transition-all cursor-pointer flex items-center gap-3 ${
                        entryMode === 'payment'
                          ? 'bg-rose-600 text-white border-rose-700 shadow-xs ring-2 ring-rose-500/20'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div
                        className={`p-2 rounded-lg ${
                          entryMode === 'payment' ? 'bg-rose-700/60' : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        <CreditCard className="w-4 h-4 shrink-0" />
                      </div>
                      <div>
                        <div className="text-xs font-bold">برداشت (برداشت وجه / تسویه)</div>
                        <div
                          className={`text-[10px] mt-0.5 ${
                            entryMode === 'payment' ? 'text-rose-100' : 'text-slate-400'
                          }`}
                        >
                          پرداخت وجه، انتقال به حساب، مساعده و تسویه حساب (- قرمز)
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Form Input Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Amount */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                      <span>مبلغ سند (ریال):</span>
                      {formAmount && (
                        <span className="tabular-nums text-[11px] text-teal-800">
                          {formatPersianRial(parsePersianNumber(formAmount), true)} ریال
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      required
                      value={formAmount}
                      onChange={(e) => setFormAmount(e.target.value)}
                      placeholder="مثلاً ۵۰,۰۰۰,۰۰۰"
                      className="w-full px-3 py-2 text-xs tabular-nums font-bold border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>

                  {/* Date */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700">تاریخ سند:</label>
                    <PersianDatePicker
                      value={formDate}
                      onChange={setFormDate}
                      placeholder="۱۴۰۵/۰۸/۰۷"
                      required
                      className="w-full pl-3 pr-9 py-2 text-xs tabular-nums border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600 text-left"
                    />
                  </div>

                  {/* Account / Box */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700">
                      حساب / صندوق پرداخت یا دریافت:
                    </label>
                    <select
                      value={formAccount}
                      onChange={(e) => setFormAccount(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    >
                      {DEFAULT_ACCOUNTS.map((acc) => (
                        <option key={acc} value={acc}>
                          {acc}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Quick Preset Buttons for Subject */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">بابت / عنوان سند:</label>
                  <div className="flex flex-wrap gap-1.5 mb-1.5">
                    {[
                      'حقوق ماهانه',
                      'دستمزد کارگری',
                      'مساعده حقوق',
                      'تسویه حساب کارکرد',
                      'پاداش و اضافه کاری',
                      'فاکتور خدمات و فروش',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setFormSubject(preset)}
                        className={`px-2.5 py-1 text-[11px] rounded-lg border transition-colors cursor-pointer ${
                          formSubject === preset
                            ? 'bg-teal-700 text-white border-teal-800 font-bold'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={formSubject}
                    onChange={(e) => setFormSubject(e.target.value)}
                    placeholder="عنوان بابت سند (مثلاً حقوق مهرماه کارگر یا فاکتور خدمات)"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {/* Additional Note */}
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700">توضیحات تکمیلی (اختیاری):</label>
                  <input
                    type="text"
                    value={formNote}
                    onChange={(e) => setFormNote(e.target.value)}
                    placeholder="شماره پیگیری واریز، شماره قرارداد یا توضیحات کارکرد..."
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {/* Submit Buttons */}
                <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={editingTx ? handleCancelEdit : () => setShowAddForm(false)}
                    className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3.5 py-2 text-xs font-semibold text-slate-600 bg-white sm:bg-transparent border border-slate-200 sm:border-transparent hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    disabled={formSubmitting}
                    className={`w-full sm:w-auto min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-bold text-white rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50 ${
                      editingTx ? 'bg-amber-600 hover:bg-amber-700' : 'bg-teal-700 hover:bg-teal-800'
                    }`}
                  >
                    {formSubmitting ? (
                      <span>در حال ذخیره...</span>
                    ) : editingTx ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>ذخیره تغییرات سند ردیف {formatPersianCount(editingTx['ردیف'])}</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>ثبت نهایی در کارتابل شخص</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}

          {/* LEVEL 2: Monthly Breakdown Filter Tabs + Search and Type Filter */}
          <div className="space-y-2 pt-1.5 border-t border-slate-100 shrink-0">
            {/* Monthly Breakdown Tabs */}
            {availableMonths.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1 shrink-0 ml-1">
                  <Calendar className="w-3.5 h-3.5 text-teal-700" />
                  <span>تفکیک ماهانه:</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedMonth('ALL')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                    selectedMonth === 'ALL'
                      ? 'bg-teal-700 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  همه ماه‌ها ({formatPersianCount(personTransactions.length)})
                </button>
                {availableMonths.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setSelectedMonth(m.key)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0 tabular-nums ${
                      selectedMonth === m.key
                        ? 'bg-teal-700 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    <span>{m.label}</span>
                    <span className="mr-1 opacity-80">({formatPersianCount(m.count)})</span>
                  </button>
                ))}
              </div>
            )}

            {/* Search Input + Type Filter + Export */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 min-w-0">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 absolute right-3 top-2.5 text-slate-400" />
                  <input
                    type="text"
                    value={modalSearch}
                    onChange={(e) => setModalSearch(e.target.value)}
                    placeholder="جستجو در شرح، حساب، نام فایل یا مبالغ..."
                    className="w-full pr-9 pl-3 py-2 sm:py-1.5 text-xs border border-slate-200 rounded-xl bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                  />
                </div>

                {/* Type Filter Buttons */}
                <div className="grid grid-cols-3 sm:flex items-center gap-1 p-0.5 bg-slate-100 rounded-xl border border-slate-200/80 text-[11px] font-semibold shrink-0">
                  <button
                    type="button"
                    onClick={() => setTypeFilter('ALL')}
                    className={`px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg transition-colors cursor-pointer text-center ${
                      typeFilter === 'ALL'
                        ? 'bg-white text-slate-900 shadow-2xs font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    همه ({formatPersianCount(monthScopedTransactions.length)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTypeFilter('bardasht')}
                    className={`inline-flex items-center justify-center gap-1 px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg transition-colors cursor-pointer ${
                      typeFilter === 'bardasht'
                        ? 'bg-rose-600 text-white shadow-2xs font-bold'
                        : 'text-rose-700 hover:bg-rose-50'
                    }`}
                  >
                    <ArrowUpRight className="w-3 h-3 shrink-0" />
                    <span>برداشت ({formatPersianCount(bardashtCount)})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTypeFilter('pardakht')}
                    className={`inline-flex items-center justify-center gap-1 px-2 sm:px-2.5 py-1.5 sm:py-1 rounded-lg transition-colors cursor-pointer ${
                      typeFilter === 'pardakht'
                        ? 'bg-emerald-600 text-white shadow-2xs font-bold'
                        : 'text-emerald-700 hover:bg-emerald-50'
                    }`}
                  >
                    <ArrowDownLeft className="w-3 h-3 shrink-0" />
                    <span>پرداخت ({formatPersianCount(pardakhtCount)})</span>
                  </button>
                </div>
              </div>

              {/* Quick Export & Batch Delete actions for this person */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canDelete && (onBatchDeleteTransactions || onDeleteTransaction) && selectedTxIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmBatchDeleteIds([...selectedTxIds])}
                    className="flex-1 sm:flex-initial min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-colors cursor-pointer shadow-2xs"
                    title="حذف دسته‌ای اسناد انتخاب‌شده"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف انتخاب‌شده ({formatPersianCount(selectedTxIds.length)})</span>
                  </button>
                )}

                {canDelete && (onBatchDeleteTransactions || onDeleteTransaction) && filteredPersonTransactions.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmBatchDeleteIds(filteredPersonTransactions.map((t) => t.id))
                    }
                    className="flex-1 sm:flex-initial min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition-colors cursor-pointer"
                    title="حذف کلی تمام اسناد نمایش‌داده‌شده در این کارتابل"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                    <span>حذف کلی ({formatPersianCount(filteredPersonTransactions.length)})</span>
                  </button>
                )}

                {canExport && (
                  <button
                    type="button"
                    onClick={handleExportPersonExcel}
                    className="flex-1 sm:flex-initial min-h-[38px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl transition-colors cursor-pointer shrink-0"
                    title="دریافت فایل اکسل کاردکس این شخص به همراه مانده تجمعی"
                  >
                    <Download className="w-3.5 h-3.5 text-teal-700" />
                    <span>خروجی اکسل کاردکس</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 4. Detailed Transactions Table / Mobile Card View */}
          <div className="flex-1 min-h-[260px] flex flex-col border border-slate-200 rounded-xl overflow-hidden shadow-2xs bg-white">
            {/* Mobile Card List View */}
            <div className="md:hidden overflow-y-auto flex-1 divide-y divide-slate-200">
              {filteredPersonTransactions.length === 0 ? (
                <div className="px-4 py-10 text-center text-xs text-slate-400">
                  هیچ تراکنشی مطابق با فیلتر انتخابی یافت نشد.
                </div>
              ) : (
                filteredPersonTransactions.map((tx) => {
                  const rawAmount = Number(tx['مبلغ (ریال/تومان)']) || 0;
                  const docType = resolvePersonDocType(tx);
                  const { primaryDetail, secondaryDetail } = resolvePersonRowDetails(tx);
                  const isBardasht = docType === 'برداشت';
                  const isRowEditing = editingTx?.id === tx.id;
                  const isRowChecked = selectedTxIds.includes(tx.id);
                  const cumulativeBalance = runningBalanceMap.get(tx.id) ?? 0;

                  return (
                    <div
                      key={tx.id}
                      className={`p-3.5 space-y-2 transition-colors ${
                        isRowChecked
                          ? 'bg-rose-50/70'
                          : isRowEditing
                          ? 'bg-amber-50/90'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {canDelete && (onBatchDeleteTransactions || onDeleteTransaction) && (
                            <input
                              type="checkbox"
                              checked={isRowChecked}
                              onChange={() => handleTogglePersonTxSelection(tx.id)}
                              aria-label={`انتخاب ردیف ${tx['ردیف']}`}
                              className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer shrink-0"
                            />
                          )}
                          <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                            #{formatPersianCount(tx['ردیف'])}
                          </span>
                          <span className="text-[11px] text-slate-600 tabular-nums">
                            {formatPersianDate(tx['تاریخ'])}
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${
                            isBardasht
                              ? 'bg-rose-100 text-rose-900 border border-rose-300'
                              : 'bg-emerald-100/80 text-emerald-900 border border-emerald-300'
                          }`}
                        >
                          {isBardasht ? (
                            <ArrowUpRight className="w-3 h-3 text-rose-700 shrink-0" />
                          ) : (
                            <ArrowDownLeft className="w-3 h-3 text-emerald-700 shrink-0" />
                          )}
                          <span>{docType}</span>
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div
                          className={`text-sm font-black tabular-nums ${
                            isBardasht ? 'text-rose-700' : 'text-emerald-700'
                          }`}
                        >
                          {isBardasht ? '-' : '+'}
                          {formatPersianRial(Math.abs(rawAmount), false)}{' '}
                          <span className="text-[10px] font-normal text-slate-400">ریال</span>
                        </div>

                        <div className="text-[11px] tabular-nums font-bold px-2 py-0.5 rounded-lg bg-slate-100">
                          {cumulativeBalance > 0 ? (
                            <span className="text-emerald-800">
                              مانده: +{formatPersianRial(cumulativeBalance, false)} بستانکار
                            </span>
                          ) : cumulativeBalance < 0 ? (
                            <span className="text-rose-800">
                              مانده: -{formatPersianRial(Math.abs(cumulativeBalance), false)} بدهکار
                            </span>
                          ) : (
                            <span className="text-blue-800">مانده: ۰ تسویه</span>
                          )}
                        </div>
                      </div>

                      <div className="text-xs text-slate-800 font-semibold leading-relaxed">
                        {primaryDetail}
                      </div>

                      {(secondaryDetail || tx['حساب/صندوق'] || tx['دسته‌بندی']) && (
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500">
                          {tx['حساب/صندوق'] && <span>حساب: {tx['حساب/صندوق']}</span>}
                          {tx['دسته‌بندی'] && <span>دسته: {tx['دسته‌بندی']}</span>}
                          {secondaryDetail && <span>{secondaryDetail}</span>}
                        </div>
                      )}

                      {(canEdit || (canDelete && onDeleteTransaction)) && (
                        <div className="flex items-center gap-2 pt-1.5 border-t border-slate-100">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleStartEdit(tx)}
                              className={`flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                                isRowEditing
                                  ? 'bg-amber-200 text-amber-900'
                                  : 'bg-slate-100 text-slate-700 hover:bg-teal-50 hover:text-teal-800'
                              }`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>ویرایش سند</span>
                            </button>
                          )}
                          {canDelete && onDeleteTransaction && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteModal(tx)}
                              disabled={deletingTxId === tx.id}
                              className="min-h-[40px] min-w-[44px] inline-flex items-center justify-center px-3 py-1.5 text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
                              title="حذف این سند مالی"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Ledger Table */}
            <div className="hidden md:block overflow-auto flex-1 min-h-0">
              <table className="w-full border-collapse text-right text-xs">
                <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200 shadow-2xs text-slate-700 font-bold select-none">
                  <tr>
                    {canDelete && (onBatchDeleteTransactions || onDeleteTransaction) && (
                      <th className="px-2 py-2.5 border-l border-slate-200/80 w-[34px] text-center">
                        <input
                          type="checkbox"
                          checked={
                            filteredPersonTransactions.length > 0 &&
                            filteredPersonTransactions.every((t) => selectedTxIds.includes(t.id))
                          }
                          onChange={handleToggleAllPersonTx}
                          aria-label="انتخاب همه اسناد این شخص"
                          className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer align-middle"
                        />
                      </th>
                    )}
                    <th
                      onClick={() => handleHeaderSort('rowNumber')}
                      className="px-2.5 py-2.5 border-l border-slate-200/80 w-[5%] whitespace-nowrap cursor-pointer hover:bg-slate-200/70 transition-colors"
                      title="مرتب‌سازی بر اساس ردیف"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>ردیف</span>
                        {renderSortIcon('rowNumber')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleHeaderSort('date')}
                      className="px-2.5 py-2.5 border-l border-slate-200/80 w-[8%] whitespace-nowrap cursor-pointer hover:bg-slate-200/70 transition-colors"
                      title="مرتب‌سازی بر اساس تاریخ"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>تاریخ</span>
                        {renderSortIcon('date')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleHeaderSort('docType')}
                      className="px-2.5 py-2.5 border-l border-slate-200/80 w-[8%] text-center whitespace-nowrap cursor-pointer hover:bg-slate-200/70 transition-colors"
                      title="مرتب‌سازی بر اساس نوع سند"
                    >
                      <div className="flex items-center justify-center gap-1">
                        <span>نوع سند</span>
                        {renderSortIcon('docType')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleHeaderSort('amount')}
                      className="px-3 py-2.5 border-l border-slate-200/80 w-[12%] whitespace-nowrap cursor-pointer hover:bg-slate-200/70 transition-colors"
                      title="مرتب‌سازی بر اساس مبلغ سند"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>مبلغ سند (ریال)</span>
                        {renderSortIcon('amount')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleHeaderSort('runningBalance')}
                      className="px-3 py-2.5 border-l border-slate-200/80 w-[13%] whitespace-nowrap bg-slate-200/50 text-slate-900 cursor-pointer hover:bg-slate-200/90 transition-colors"
                      title="مرتب‌سازی بر اساس مانده در لحظه"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>مانده در لحظه (ریال)</span>
                        {renderSortIcon('runningBalance')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleHeaderSort('account')}
                      className="px-2.5 py-2.5 border-l border-slate-200/80 w-[11%] whitespace-nowrap cursor-pointer hover:bg-slate-200/70 transition-colors"
                      title="مرتب‌سازی بر اساس حساب/صندوق"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>حساب/صندوق</span>
                        {renderSortIcon('account')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleHeaderSort('category')}
                      className="px-2.5 py-2.5 border-l border-slate-200/80 w-[9%] whitespace-nowrap cursor-pointer hover:bg-slate-200/70 transition-colors"
                      title="مرتب‌سازی بر اساس دسته‌بندی"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>دسته‌بندی</span>
                        {renderSortIcon('category')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleHeaderSort('detail')}
                      className="px-3 py-2.5 border-l border-slate-200/80 w-[28%] cursor-pointer hover:bg-slate-200/70 transition-colors"
                      title="مرتب‌سازی بر اساس شرح و بابت"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span>شرح و بابت</span>
                        {renderSortIcon('detail')}
                      </div>
                    </th>
                    <th className="px-2 py-2.5 text-center w-[6%] min-w-[74px] whitespace-nowrap">
                      عملیات
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPersonTransactions.length === 0 ? (
                    <tr>
                      <td
                        colSpan={
                          canDelete && (onBatchDeleteTransactions || onDeleteTransaction) ? 10 : 9
                        }
                        className="px-4 py-12 text-center text-slate-400"
                      >
                        هیچ تراکنشی مطابق با فیلتر انتخابی یافت نشد.
                      </td>
                    </tr>
                  ) : (
                    filteredPersonTransactions.map((tx) => {
                      const rawAmount = Number(tx['مبلغ (ریال/تومان)']) || 0;
                      const docType = resolvePersonDocType(tx);
                      const { primaryDetail, secondaryDetail, fullTitle } =
                        resolvePersonRowDetails(tx);
                      const isBardasht = docType === 'برداشت';
                      const isRowEditing = editingTx?.id === tx.id;
                      const isRowChecked = selectedTxIds.includes(tx.id);
                      const cumulativeBalance = runningBalanceMap.get(tx.id) ?? 0;

                      return (
                        <tr
                          key={tx.id}
                          className={`transition-colors ${
                            isRowChecked
                              ? 'bg-rose-50/70'
                              : isRowEditing
                              ? 'bg-amber-50/90 ring-1 ring-amber-400'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          {canDelete && (onBatchDeleteTransactions || onDeleteTransaction) && (
                            <td className="px-2 py-2.5 border-l border-slate-100 text-center">
                              <input
                                type="checkbox"
                                checked={isRowChecked}
                                onChange={() => handleTogglePersonTxSelection(tx.id)}
                                aria-label={`انتخاب ردیف ${tx['ردیف']}`}
                                className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600 cursor-pointer align-middle"
                              />
                            </td>
                          )}
                          <td className="px-2.5 py-2.5 tabular-nums text-slate-500 border-l border-slate-100 whitespace-nowrap">
                            {formatPersianCount(tx['ردیف'])}
                          </td>
                          <td className="px-2.5 py-2.5 tabular-nums text-slate-700 border-l border-slate-100 whitespace-nowrap">
                            {formatPersianDate(tx['تاریخ'])}
                          </td>
                          <td className="px-2.5 py-2.5 border-l border-slate-100 whitespace-nowrap text-center">
                            <span
                              className={`inline-flex items-center justify-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                isBardasht
                                  ? 'bg-rose-100 text-rose-900 border border-rose-300'
                                  : 'bg-emerald-100/80 text-emerald-900 border border-emerald-300'
                              }`}
                            >
                              {isBardasht ? (
                                <ArrowUpRight className="w-3 h-3 text-rose-700 shrink-0" />
                              ) : (
                                <ArrowDownLeft className="w-3 h-3 text-emerald-700 shrink-0" />
                              )}
                              <span>{docType}</span>
                            </span>
                          </td>
                          <td className="px-3 py-2.5 border-l border-slate-100 whitespace-nowrap">
                            {isBardasht ? (
                              <div className="inline-flex items-center gap-1 text-rose-700 font-extrabold tabular-nums">
                                <span className="text-sm font-black">-</span>
                                <span>{formatPersianRial(Math.abs(rawAmount), false)}</span>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1 text-emerald-700 font-extrabold tabular-nums">
                                <span className="text-sm font-black">+</span>
                                <span>{formatPersianRial(Math.abs(rawAmount), false)}</span>
                              </div>
                            )}
                          </td>
                          {/* Level 2: Cumulative Running Balance Cell */}
                          <td className="px-3 py-2.5 border-l border-slate-100 whitespace-nowrap bg-slate-50/60">
                            {cumulativeBalance > 0 ? (
                              <div className="flex items-center justify-between gap-1 text-emerald-800 font-bold tabular-nums">
                                <span>+{formatPersianRial(cumulativeBalance, false)}</span>
                                <span className="text-[10px] font-normal text-emerald-600">
                                  بستانکار
                                </span>
                              </div>
                            ) : cumulativeBalance < 0 ? (
                              <div className="flex items-center justify-between gap-1 text-rose-800 font-bold tabular-nums">
                                <span>-{formatPersianRial(Math.abs(cumulativeBalance), false)}</span>
                                <span className="text-[10px] font-normal text-rose-600">بدهکار</span>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between gap-1 text-blue-800 font-bold tabular-nums">
                                <span>۰</span>
                                <span className="text-[10px] font-normal text-blue-600">تسویه</span>
                              </div>
                            )}
                          </td>
                          <td
                            className="px-2.5 py-2.5 text-slate-700 border-l border-slate-100 truncate max-w-[160px]"
                            title={tx['حساب/صندوق'] || ''}
                          >
                            {tx['حساب/صندوق'] || '-'}
                          </td>
                          <td
                            className="px-2.5 py-2.5 text-slate-600 border-l border-slate-100 truncate max-w-[140px]"
                            title={tx['دسته‌بندی'] || ''}
                          >
                            {tx['دسته‌بندی'] || '-'}
                          </td>
                          <td
                            className="px-3 py-2.5 text-slate-800 border-l border-slate-100"
                            title={fullTitle}
                          >
                            <div className="font-semibold text-slate-800 line-clamp-2 leading-relaxed">
                              {primaryDetail}
                            </div>
                            {secondaryDetail && (
                              <div className="text-[10px] text-slate-500 line-clamp-1 mt-0.5">
                                {secondaryDetail}
                              </div>
                            )}
                          </td>
                          {/* Row Actions */}
                          <td className="px-2 py-2.5 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1">
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => handleStartEdit(tx)}
                                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                    isRowEditing
                                      ? 'bg-amber-200 text-amber-900 ring-1 ring-amber-400'
                                      : 'text-slate-600 hover:text-teal-800 hover:bg-teal-50'
                                  }`}
                                  title="ویرایش این سند مالی"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canDelete && onDeleteTransaction && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteModal(tx)}
                                  disabled={deletingTxId === tx.id}
                                  className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                                  title="حذف این سند مالی"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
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
        </div>

        {/* Modal Footer Bar */}
        <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 bg-slate-50 border-t border-slate-200 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2 sm:gap-3 shrink-0">
          {canViewLedger ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigateToJournal(person.personName);
              }}
              className="w-full sm:w-auto min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs font-bold text-teal-800 bg-teal-100/70 hover:bg-teal-200/80 rounded-xl transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span className="truncate">مشاهده همه در دفتر کل اصلی</span>
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl transition-colors cursor-pointer"
          >
            بستن پنجره
          </button>
        </div>
      </div>

      {/* LEVEL 3: Formal Printable Statement & Settlement Sheet (A4 Print View) */}
      {showPrintPreview && (
        <div
          className="fixed inset-0 z-60 flex items-end sm:items-center justify-center p-0 sm:p-6 bg-slate-900/75 backdrop-blur-xs overflow-y-auto"
          dir="rtl"
        >
          <div
            id="printable-person-statement"
            className="bg-white w-full max-w-4xl rounded-t-2xl sm:rounded-2xl border border-slate-300 shadow-2xl p-4 sm:p-8 space-y-5 sm:space-y-6 sm:my-auto max-h-[95dvh] sm:max-h-[94vh] overflow-y-auto"
          >
            {/* Top Action Bar (Hidden in Print) */}
            <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-4 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <Printer className="w-5 h-5 text-teal-700 shrink-0" />
                <span className="text-xs sm:text-sm font-black text-slate-900">
                  پیش‌نمایش برگه صورت‌حساب رسمی و تسویه حساب (A4)
                </span>
              </div>
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPrintPreview(false)}
                  className="w-full sm:w-auto min-h-[40px] sm:min-h-0 px-3.5 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  بازگشت به کارتابل
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="w-full sm:w-auto min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 rounded-xl shadow-xs cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>چاپ مستقیم / ذخیره PDF</span>
                </button>
              </div>
            </div>

            {/* Official Statement Header */}
            <div className="border-b-2 border-slate-800 pb-4 flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-base sm:text-lg font-black text-slate-900">
                  صورت‌حساب کارتابل مالی و برگ تسویه حساب اشخاص
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  گزارش رسمی کارکرد، حقوق و دستمزد در برابر وجوه پرداختی و مساعده‌ها
                </p>
              </div>
              <div className="text-xs text-slate-700 space-y-1 text-right sm:text-left" dir="rtl">
                <div>
                  <span className="text-slate-500">دوره گزارش: </span>
                  <strong className="font-bold">{selectedMonthLabel}</strong>
                </div>
                <div>
                  <span className="text-slate-500">بازه زمانی اسناد: </span>
                  <strong className="tabular-nums">
                    {formatPersianDate(firstDate)} الی {formatPersianDate(lastDate)}
                  </strong>
                </div>
              </div>
            </div>

            {/* Person Identity & Banking Details Box */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 p-3.5 bg-slate-50 rounded-xl border border-slate-300 text-xs">
              <div>
                <span className="text-slate-500 block text-[11px]">نام طرف‌حساب:</span>
                <strong className="text-slate-900 font-black text-sm">{person.personName}</strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">نقش / واحد / پروژه:</span>
                <strong className="text-slate-800 font-bold">
                  {activeRole}
                  {personProfile?.projectOrDepartment ? ` — ${personProfile.projectOrDepartment}` : ''}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">شماره تماس / کد ملی:</span>
                <strong className="text-slate-800 tabular-nums">
                  {personProfile?.phone ? toPersianDigits(personProfile.phone) : '—'}
                  {personProfile?.nationalId ? ` (${toPersianDigits(personProfile.nationalId)})` : ''}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block text-[11px]">شماره کارت / شبا:</span>
                <strong className="text-slate-800 tabular-nums block truncate">
                  {activeCardNumber
                    ? toPersianDigits(activeCardNumber.replace(/(\d{4})(?=\d)/g, '$1-'))
                    : activeShebaNumber
                    ? toPersianDigits(activeShebaNumber)
                    : '—'}
                </strong>
              </div>
            </div>

            {/* 3-Box Summary Table */}
            <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-slate-300 bg-white">
                <span className="text-slate-600 block">۱. جمع کل کارکرد و بستانکاری (پرداخت):</span>
                <strong className="text-sm font-black text-emerald-800 tabular-nums block mt-1">
                  +{formatPersianRial(totalWages, false)} ریال
                </strong>
              </div>
              <div className="p-3 rounded-xl border border-slate-300 bg-white">
                <span className="text-slate-600 block">۲. جمع کل دریافتی و مساعده (برداشت):</span>
                <strong className="text-sm font-black text-rose-800 tabular-nums block mt-1">
                  -{formatPersianRial(totalPayments, false)} ریال
                </strong>
              </div>
              <div className="p-3 rounded-xl border-2 border-slate-800 bg-slate-50">
                <span className="text-slate-800 font-bold block">۳. مانده نهایی حساب:</span>
                <strong className="text-sm font-black text-slate-900 tabular-nums block mt-1">
                  {formatPersianRial(netBalance, true)} ریال (
                  {isSettled ? 'تسویه کامل' : isCreditor ? 'بستانکار / طلبکار' : 'بدهکار'})
                </strong>
              </div>
            </div>

            {/* Itemized Transactions Table for Print */}
            <div className="border border-slate-300 rounded-xl overflow-x-auto">
              <table className="w-full border-collapse text-right text-[11px] min-w-[640px]">
                <thead className="bg-slate-100 border-b border-slate-300 text-slate-800 font-bold">
                  <tr>
                    <th className="px-2.5 py-2 border-l border-slate-300">ردیف</th>
                    <th className="px-2.5 py-2 border-l border-slate-300">تاریخ</th>
                    <th className="px-2.5 py-2 border-l border-slate-300 text-center">نوع سند</th>
                    <th className="px-2.5 py-2 border-l border-slate-300">مبلغ سند (ریال)</th>
                    <th className="px-2.5 py-2 border-l border-slate-300">مانده تجمعی (ریال)</th>
                    <th className="px-2.5 py-2 border-l border-slate-300">حساب/صندوق</th>
                    <th className="px-2.5 py-2">شرح و بابت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredPersonTransactions.map((tx) => {
                    const rawAmount = Number(tx['مبلغ (ریال/تومان)']) || 0;
                    const docType = resolvePersonDocType(tx);
                    const { primaryDetail } = resolvePersonRowDetails(tx);
                    const isBardasht = docType === 'برداشت';
                    const cumulativeBal = runningBalanceMap.get(tx.id) ?? 0;

                    return (
                      <tr key={tx.id}>
                        <td className="px-2.5 py-1.5 tabular-nums border-l border-slate-200">
                          {formatPersianCount(tx['ردیف'])}
                        </td>
                        <td className="px-2.5 py-1.5 tabular-nums border-l border-slate-200 whitespace-nowrap">
                          {formatPersianDate(tx['تاریخ'])}
                        </td>
                        <td className="px-2.5 py-1.5 border-l border-slate-200 text-center font-bold">
                          {docType}
                        </td>
                        <td
                          className={`px-2.5 py-1.5 tabular-nums font-bold border-l border-slate-200 whitespace-nowrap ${
                            isBardasht ? 'text-rose-800' : 'text-emerald-800'
                          }`}
                        >
                          {isBardasht ? '-' : '+'}
                          {formatPersianRial(Math.abs(rawAmount), false)}
                        </td>
                        <td className="px-2.5 py-1.5 tabular-nums font-bold border-l border-slate-200 whitespace-nowrap">
                          {formatPersianRial(cumulativeBal, true)}
                        </td>
                        <td className="px-2.5 py-1.5 border-l border-slate-200 whitespace-nowrap">
                          {tx['حساب/صندوق'] || '-'}
                        </td>
                        <td className="px-2.5 py-1.5">{primaryDetail}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Official Signature Boxes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4 sm:gap-6 pt-6 border-t border-slate-300 text-xs">
              <div className="border border-dashed border-slate-400 rounded-xl p-4 h-24 sm:h-28 flex flex-col justify-between">
                <span className="font-bold text-slate-700">
                  امضا و اثر انگشت طرف‌حساب ({person.personName}):
                </span>
                <span className="text-[10px] text-slate-400">
                  کلیه مبالغ مندرج در این صورت‌حساب مورد تأیید است.
                </span>
              </div>
              <div className="border border-dashed border-slate-400 rounded-xl p-4 h-24 sm:h-28 flex flex-col justify-between">
                <span className="font-bold text-slate-700">مهر و امضای امور مالی / کارفرما:</span>
                <span className="text-[10px] text-slate-400">تاریخ و تاییدیه واحد حسابداری</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteModal && (
        <div
          className="fixed inset-0 z-60 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-2xs animate-in fade-in duration-100"
          dir="rtl"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-2xl p-5 max-w-sm w-full border border-slate-200 shadow-2xl space-y-4 animate-in zoom-in-95 duration-100">
            <div className="flex items-center gap-3 text-rose-700">
              <div className="w-10 h-10 rounded-xl bg-rose-50 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-rose-600" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-slate-900">تأیید حذف سند مالی</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  سند ردیف {formatPersianCount(confirmDeleteModal['ردیف'])}
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              آیا از حذف سند مالی به مبلغ{' '}
              <span className="font-bold text-slate-900 tabular-nums">
                {formatPersianRial(
                  Math.abs(Number(confirmDeleteModal['مبلغ (ریال/تومان)']) || 0),
                  true
                )}{' '}
                ریال
              </span>{' '}
              مربوط به تاریخ {formatPersianDate(confirmDeleteModal['تاریخ'])} اطمینان دارید؟ این عملیات
              قابل بازگشت نیست.
            </p>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteModal(null)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 sm:bg-transparent hover:bg-slate-200 sm:hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={deletingTxId === confirmDeleteModal.id}
                onClick={() => handleDeleteRecord(confirmDeleteModal)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                {deletingTxId === confirmDeleteModal.id ? 'در حال حذف...' : 'حذف قطعی سند'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Batch Delete Confirmation Modal inside PersonDetailModal */}
      {confirmBatchDeleteIds && confirmBatchDeleteIds.length > 0 && (
        <div
          className="fixed inset-0 z-60 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-2xs animate-in fade-in duration-100"
          dir="rtl"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-2xl p-5 max-w-sm w-full border border-slate-200 shadow-2xl space-y-4 animate-in zoom-in-95 duration-100">
            <div className="flex items-center gap-3 text-rose-700">
              <div className="w-10 h-10 rounded-xl bg-rose-50 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-rose-600" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-slate-900">
                  تأیید حذف دسته‌ای اسناد مالی
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  کارتابل «{person.personName}»
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              آیا از حذف دسته‌ای{' '}
              <strong className="text-rose-700 font-bold tabular-nums">
                {formatPersianCount(confirmBatchDeleteIds.length)}
              </strong>{' '}
              سند مالی انتخاب‌شده اطمینان دارید؟ این عملیات قابل بازگشت نیست.
            </p>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={batchDeleting}
                onClick={() => setConfirmBatchDeleteIds(null)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 sm:bg-transparent hover:bg-slate-200 sm:hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                disabled={batchDeleting}
                onClick={handleConfirmBatchDeleteInModal}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                {batchDeleting
                  ? 'در حال حذف...'
                  : `حذف قطعی (${formatPersianCount(confirmBatchDeleteIds.length)} سند)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
