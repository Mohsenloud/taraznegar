import React, { useState, useEffect, useMemo, useDeferredValue } from 'react';
import Papa from 'papaparse';
import {
  Database,
  CheckCircle2,
  AlertCircle,
  X,
  LogIn,
  User,
  Lock,
  Eye,
  EyeOff,
  ShieldAlert,
  LayoutDashboard,
  Layers,
  Users,
  Banknote,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { PersianTransactionDTO } from './db/transactions.ts';
import { PersonProfileRecord } from './db/schema.ts';
import { PersonProfileInput } from './db/person-profiles.ts';
import {
  PERSIAN_COLUMNS,
  PersianColumnKey,
  PersonsReportScope,
  computePersonsSplitReport,
  computeFinancialSummary,
  resolveTransactionNature,
  isPositiveReceiptTransaction,
  formatPersianRial,
  formatPersianCount,
  DepositPaymentMethod,
  normalizePersianText,
} from './lib/financial-processing.ts';
import { AppSidebar, WorkspaceTab } from './components/AppSidebar.tsx';
import { NavigationHeader } from './components/NavigationHeader.tsx';
import { CommandToolbar } from './components/CommandToolbar.tsx';
import { DashboardOverview } from './components/DashboardOverview.tsx';
import {
  ConfirmClearModal,
  DeleteConfirmationMode,
} from './components/ConfirmClearModal.tsx';
import { UserManagementModal } from './components/UserManagementModal.tsx';
import { TransactionsTable } from './components/TransactionsTable.tsx';
import { PersonsReportTable } from './components/PersonsReportTable.tsx';
import { ReceiptsTrackingTable } from './components/ReceiptsTrackingTable.tsx';
import {
  TransactionModal,
  PersonSuggestionItem,
} from './components/TransactionModal.tsx';
import { SheetSelectorModal } from './components/SheetSelectorModal.tsx';

const DEFAULT_VISIBLE_COLUMNS: Record<PersianColumnKey, boolean> = {
  'ردیف': true,
  'تاریخ': true,
  'نوع تراکنش': true,
  'حساب/صندوق': true,
  'دسته‌بندی': true,
  'شخص / محل': true,
  'مبلغ (ریال/تومان)': true,
  'توضیحات': true,
  'نام فایل': true,
};

function FinancialWorkspace() {
  const {
    user,
    loading: authLoading,
    error: authError,
    clearError,
    signInWithGoogle,
    signInWithCredentials,
    signOut,
    getFreshToken,
    isFirebaseEnabled,
  } = useAuth();

  const [transactions, setTransactions] = useState<PersianTransactionDTO[]>([]);
  const [personProfiles, setPersonProfiles] = useState<PersonProfileRecord[]>([]);
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);

  // Username/Password login form state
  const [loginIdentifier, setLoginIdentifier] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');
  const [showLoginPassword, setShowLoginPassword] = useState<boolean>(false);
  const [loginSubmitting, setLoginSubmitting] = useState<boolean>(false);
  const [loginFormError, setLoginFormError] = useState<string | null>(null);

  // Authenticated user profile and RBAC
  const [currentUserProfile, setCurrentUserProfile] = useState<{
    id: number;
    uid: string | null;
    username: string | null;
    email: string | null;
    name: string;
    role: 'admin' | 'accountant' | 'viewer';
    status: 'active' | 'disabled';
    canAdd: boolean;
    canEdit: boolean;
    canDelete: boolean;
    canImport: boolean;
    canExport: boolean;
    canViewDashboard: boolean;
    canViewLedger: boolean;
    canViewPersons: boolean;
    canViewReceipts: boolean;
  } | null>(null);
  const [userManagementOpen, setUserManagementOpen] = useState<boolean>(false);

  // Active workspace view defaults to modern Dashboard Overview
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');

  // Search & Filter states
  const [searchQuery, setSearchQuery] = useState<string>('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [filterColumn, setFilterColumn] = useState<'ALL' | PersianColumnKey>('ALL');
  const [categoryQuickFilter, setCategoryQuickFilter] = useState<string>('ALL');
  const [sourceFileQuickFilter, setSourceFileQuickFilter] = useState<string>('ALL');
  const [transactionTypeFilter, setTransactionTypeFilter] = useState<'ALL' | 'deposit' | 'withdrawal'>('ALL');
  const [personsReportScope, setPersonsReportScope] = useState<PersonsReportScope>('all');

  // Show/Hide columns state matching exact Persian columns + 'نام فایل'
  const [visibleColumns, setVisibleColumns] = useState<Record<PersianColumnKey, boolean>>(DEFAULT_VISIBLE_COLUMNS);

  // Selection & Modals
  const [selectedRow, setSelectedRow] = useState<PersianTransactionDTO | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [modalMode, setModalMode] = useState<'add' | 'edit'>('add');
  const [modalDefaultType, setModalDefaultType] = useState<'برداشت' | 'واریز'>('برداشت');
  const [modalDefaultPaymentMethod, setModalDefaultPaymentMethod] =
    useState<DepositPaymentMethod>('نقدی');
  const [modalDefaultPersonName, setModalDefaultPersonName] = useState<string>('');
  const [deleteModalState, setDeleteModalState] = useState<{
    isOpen: boolean;
    mode: DeleteConfirmationMode;
  }>({
    isOpen: false,
    mode: 'all',
  });
  const [sheetModalState, setSheetModalState] = useState<{
    isOpen: boolean;
    initialFiles: File[];
    replaceExisting: boolean;
  }>({
    isOpen: false,
    initialFiles: [],
    replaceExisting: false,
  });

  // Strict fail-closed permissions until currentUserProfile is resolved from server
  const isAdmin = currentUserProfile?.role === 'admin';
  const canAddEffective = Boolean(
    currentUserProfile && (isAdmin || currentUserProfile.canAdd)
  );
  const canEditEffective = Boolean(
    currentUserProfile && (isAdmin || currentUserProfile.canEdit)
  );
  const canDeleteEffective = Boolean(
    currentUserProfile && (isAdmin || currentUserProfile.canDelete)
  );
  const canImportEffective = Boolean(
    currentUserProfile && (isAdmin || currentUserProfile.canImport)
  );
  const canExportEffective = Boolean(
    currentUserProfile && (isAdmin || currentUserProfile.canExport)
  );
  const canViewDashboard = Boolean(
    currentUserProfile && (isAdmin || currentUserProfile.canViewDashboard)
  );
  const canViewLedger = Boolean(
    currentUserProfile && (isAdmin || currentUserProfile.canViewLedger)
  );
  const canViewPersons = Boolean(
    currentUserProfile && (isAdmin || currentUserProfile.canViewPersons)
  );
  const canViewReceipts = Boolean(
    currentUserProfile && (isAdmin || currentUserProfile.canViewReceipts)
  );

  const allowedTabs = useMemo<WorkspaceTab[]>(() => {
    if (!currentUserProfile) return [];
    if (isAdmin) return ['overview', 'all', 'persons', 'receipts'];
    const tabs: WorkspaceTab[] = [];
    if (currentUserProfile.canViewDashboard) tabs.push('overview');
    if (currentUserProfile.canViewLedger) tabs.push('all');
    if (currentUserProfile.canViewPersons) tabs.push('persons');
    if (currentUserProfile.canViewReceipts) tabs.push('receipts');
    return tabs;
  }, [currentUserProfile, isAdmin]);

  // Authenticated API helper
  const apiFetch = async (url: string, options: RequestInit = {}) => {
    const activeToken = await getFreshToken();
    if (!activeToken) {
      throw new Error('لطفاً ابتدا وارد حساب کاربری خود شوید.');
    }

    const res = await fetch(url, {
      ...options,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeToken}`,
        ...(options.headers || {}),
      },
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = new Error(data.error || `خطای ارتباط با سرور (${res.status})`) as Error & {
        status?: number;
      };
      error.status = res.status;
      throw error;
    }
    return data;
  };

  // Auto-switch active tab if user's permissions disallow the current tab
  useEffect(() => {
    if (currentUserProfile && allowedTabs.length > 0 && !allowedTabs.includes(activeTab)) {
      setActiveTab(allowedTabs[0]);
    }
  }, [currentUserProfile, allowedTabs, activeTab]);

  // Verify authorization strictly via /api/me and load workspace data
  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      setTransactions([]);
      setPersonProfiles([]);
      setSelectedRow(null);
      setSelectedIds([]);
      setCurrentUserProfile(null);
      setActiveTab('overview');
      setSearchQuery('');
      setFilterColumn('ALL');
      setCategoryQuickFilter('ALL');
      setSourceFileQuickFilter('ALL');
      setTransactionTypeFilter('ALL');
      return;
    }

    let cancelled = false;
    const loadInitial = async () => {
      setDataLoading(true);
      try {
        // 1. Strict gatekeeper verification: rejects undefined Google emails (403) or expired sessions (401)
        const meRes = await apiFetch('/api/me');
        if (cancelled) return;

        if (!meRes?.user) {
          throw new Error('اطلاعات کاربری معتبر از سرور دریافت نشد.');
        }

        setCurrentUserProfile(meRes.user);
        setLoginFormError(null);
        clearError();

        // 2. Load workspace transactions & person profiles
        const [txData, profilesRes] = await Promise.all([
          apiFetch('/api/transactions'),
          apiFetch('/api/person-profiles').catch((err) => {
            console.error('Failed to load person profiles:', err);
            return null;
          }),
        ]);

        if (!cancelled) {
          setTransactions(txData.transactions || []);
          if (profilesRes?.profiles) {
            setPersonProfiles(profilesRes.profiles);
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          const status = err?.status;
          if (status === 401 || status === 403) {
            await signOut(
              err.message ||
                'دسترسی امکان‌پذیر نیست. لطفاً با مدیر سیستم هماهنگ کنید.'
            );
            return;
          }
          setBanner({ type: 'error', text: err.message || 'خطا در دریافت اطلاعات از سرور' });
        }
      } finally {
        if (!cancelled) {
          setDataLoading(false);
        }
      }
    };

    loadInitial();
    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  const handleCredentialsLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginFormError(null);
    setBanner(null);

    if (!loginIdentifier.trim() || !loginPassword) {
      setLoginFormError('لطفاً نام کاربری و رمز عبور را وارد نمایید.');
      return;
    }

    setLoginSubmitting(true);
    try {
      await signInWithCredentials(loginIdentifier, loginPassword);
      setLoginPassword('');
    } catch (err: any) {
      setLoginFormError(err.message || 'نام کاربری یا رمز عبور نادرست است.');
    } finally {
      setLoginSubmitting(false);
    }
  };

  // Extract distinct categories, source files, and accounts for quick filtering
  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    for (const t of transactions) {
      if (t['دسته‌بندی']) set.add(t['دسته‌بندی']);
    }
    return Array.from(set);
  }, [transactions]);

  const availableSourceFiles = useMemo(() => {
    const set = new Set<string>();
    for (const t of transactions) {
      if (t['نام فایل']) set.add(t['نام فایل']);
    }
    return Array.from(set);
  }, [transactions]);

  const availableAccounts = useMemo(() => {
    const set = new Set<string>();
    for (const t of transactions) {
      if (t['حساب/صندوق']) set.add(t['حساب/صندوق'].trim());
    }
    return Array.from(set);
  }, [transactions]);

  const personSuggestions = useMemo<PersonSuggestionItem[]>(() => {
    const map = new Map<string, PersonSuggestionItem>();
    const profileByKey = new Map<string, PersonProfileRecord>();

    for (const p of personProfiles) {
      const trimmed = (p.personName || '').trim();
      if (trimmed) {
        profileByKey.set(normalizePersianText(trimmed), p);
      }
    }

    for (const t of transactions) {
      const raw = (t['شخص / محل'] || '').trim();
      if (!raw || raw === '-' || raw === '0') continue;
      const key = normalizePersianText(raw);
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        const profile = profileByKey.get(key);
        map.set(key, {
          name: profile?.personName?.trim() || raw,
          count: 1,
          role: profile?.role || undefined,
        });
      }
    }

    for (const p of personProfiles) {
      const trimmed = (p.personName || '').trim();
      if (!trimmed) continue;
      const key = normalizePersianText(trimmed);
      if (!map.has(key)) {
        map.set(key, {
          name: trimmed,
          count: 0,
          role: p.role || undefined,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name, 'fa');
    });
  }, [transactions, personProfiles]);

  // Filtered transactions based on deferred instant search, selected column filter, category, source file, and type
  const filteredTransactions = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    return transactions.filter((row) => {
      if (categoryQuickFilter !== 'ALL' && row['دسته‌بندی'] !== categoryQuickFilter) {
        return false;
      }
      if (sourceFileQuickFilter !== 'ALL' && row['نام فایل'] !== sourceFileQuickFilter) {
        return false;
      }
      if (transactionTypeFilter !== 'ALL') {
        const rawAmount = Number(row['مبلغ (ریال/تومان)']) || 0;
        const nature = resolveTransactionNature(row['نوع تراکنش'], rawAmount);
        if (transactionTypeFilter === 'deposit' && nature !== 'deposit') {
          return false;
        }
        if (transactionTypeFilter === 'withdrawal' && nature !== 'withdrawal') {
          return false;
        }
      }
      if (!q) return true;

      if (filterColumn === 'ALL') {
        for (const col of PERSIAN_COLUMNS) {
          const v = row[col];
          if (v !== null && v !== undefined && String(v).toLowerCase().includes(q)) {
            return true;
          }
        }
        return false;
      } else {
        return String(row[filterColumn] ?? '')
          .toLowerCase()
          .includes(q);
      }
    });
  }, [
    transactions,
    deferredSearchQuery,
    filterColumn,
    categoryQuickFilter,
    sourceFileQuickFilter,
    transactionTypeFilter,
  ]);

  // Persons Split Report computed from all transactions and report scope (with deposit inclusion)
  const personsReport = useMemo(() => {
    return computePersonsSplitReport(
      transactions,
      'totalAmount',
      'desc',
      personsReportScope
    );
  }, [transactions, personsReportScope]);

  // Real-time financial statistics synced with active ledger filters
  const summaryMetrics = useMemo(() => {
    return computeFinancialSummary(filteredTransactions);
  }, [filteredTransactions]);

  const nextRowNumber = useMemo(() => {
    let maxRow = 0;
    for (const t of transactions) {
      const n = Number(t['ردیف']) || 0;
      if (n > maxRow) maxRow = n;
    }
    return maxRow + 1;
  }, [transactions]);

  const receiptsCount = useMemo(() => {
    return transactions.filter((t) => isPositiveReceiptTransaction(t)).length;
  }, [transactions]);

  const openAddTransactionModal = (
    preferredType: 'برداشت' | 'واریز' = 'برداشت',
    preferredMethod: DepositPaymentMethod = 'نقدی',
    preferredPersonName = ''
  ) => {
    setModalMode('add');
    setModalDefaultType(preferredType);
    setModalDefaultPaymentMethod(preferredMethod);
    setModalDefaultPersonName(preferredPersonName);
    setModalOpen(true);
  };

  // Handlers
  const handleSaveTransaction = async (payload: Record<string, unknown>, id?: number) => {
    setBanner(null);
    if (!id) {
      const res = await apiFetch('/api/transactions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.transaction) {
        setTransactions((prev) => [...prev, res.transaction]);
        setSelectedRow(res.transaction);
      }
      setBanner({ type: 'success', text: res.message || 'سند مالی جدید با موفقیت ثبت شد.' });
      return res.transaction;
    } else {
      const res = await apiFetch(`/api/transactions/${id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (res.transaction) {
        setTransactions((prev) =>
          prev.map((item) => (item.id === id ? res.transaction : item))
        );
        setSelectedRow(res.transaction);
      }
      setBanner({ type: 'success', text: res.message || 'تراکنش با موفقیت ویرایش شد.' });
      return res.transaction;
    }
  };

  const handleSavePersonProfile = async (payload: PersonProfileInput) => {
    const res = await apiFetch('/api/person-profiles', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    if (res.profile) {
      setPersonProfiles((prev) => {
        const idx = prev.findIndex(
          (p) =>
            normalizePersianText(p.personName) ===
            normalizePersianText(res.profile.personName)
        );
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = res.profile;
          return next;
        }
        return [...prev, res.profile];
      });
    }
    return res.profile as PersonProfileRecord;
  };

  const handleDeleteRow = async (id: number) => {
    setBanner(null);
    try {
      await apiFetch(`/api/transactions/${id}`, { method: 'DELETE' });
      setTransactions((prev) => prev.filter((t) => t.id !== id));
      setSelectedIds((prev) => prev.filter((itemId) => itemId !== id));
      if (selectedRow?.id === id) setSelectedRow(null);
      setBanner({ type: 'success', text: 'تراکنش انتخاب‌شده حذف گردید.' });
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'خطا در حذف رکورد.' });
    }
  };

  const handleToggleRowSelection = (rowId: number) => {
    setSelectedIds((prev) =>
      prev.includes(rowId) ? prev.filter((id) => id !== rowId) : [...prev, rowId]
    );
  };

  const handleToggleSelectAllVisible = (visibleIds: number[]) => {
    setSelectedIds((prev) => {
      const prevSet = new Set(prev);
      const allSelected =
        visibleIds.length > 0 && visibleIds.every((id) => prevSet.has(id));
      if (allSelected) {
        const visibleSet = new Set(visibleIds);
        return prev.filter((id) => !visibleSet.has(id));
      }
      const next = new Set(prev);
      visibleIds.forEach((id) => next.add(id));
      return Array.from(next);
    });
  };

  const handleBatchDeleteRows = async (idsToDelete: number[]) => {
    if (idsToDelete.length === 0) return;
    setDeleteModalState((prev) => ({ ...prev, isOpen: false }));
    setBanner(null);
    setDataLoading(true);
    try {
      const res = await apiFetch('/api/transactions/batch-delete', {
        method: 'POST',
        body: JSON.stringify({ ids: idsToDelete }),
      });
      const deletedSet = new Set(idsToDelete);
      setTransactions((prev) => prev.filter((t) => !deletedSet.has(t.id)));
      setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(id)));
      if (selectedRow && deletedSet.has(selectedRow.id)) {
        setSelectedRow(null);
      }
      setBanner({
        type: 'success',
        text: res.message || `${idsToDelete.length} رکورد با موفقیت به صورت دسته‌ای حذف شد.`,
      });
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'خطا در حذف دسته‌ای رکوردها.' });
    } finally {
      setDataLoading(false);
    }
  };

  const handleClearAll = async () => {
    setDeleteModalState((prev) => ({ ...prev, isOpen: false }));
    setBanner(null);
    setDataLoading(true);
    try {
      const res = await apiFetch('/api/transactions/clear', { method: 'DELETE' });
      setTransactions([]);
      setSelectedRow(null);
      setSelectedIds([]);
      setBanner({ type: 'success', text: res.message || 'تمامی رکوردها پاکسازی شدند.' });
    } catch (err: any) {
      setBanner({ type: 'error', text: err.message || 'خطا در پاکسازی اطلاعات.' });
    } finally {
      setDataLoading(false);
    }
  };

  const handleConfirmDeleteModal = async () => {
    if (deleteModalState.mode === 'all') {
      await handleClearAll();
    } else if (deleteModalState.mode === 'selected') {
      await handleBatchDeleteRows(selectedIds);
    } else if (deleteModalState.mode === 'filtered') {
      await handleBatchDeleteRows(filteredTransactions.map((t) => t.id));
    }
  };

  // Submit parsed rows to backend batch endpoint
  const submitBatchImport = async (
    rowsToSubmit: Record<string, unknown>[],
    sourceLabel: string,
    replaceExisting: boolean
  ) => {
    if (rowsToSubmit.length === 0) {
      throw new Error('هیچ رکورد معتبری در بخش انتخاب‌شده یافت نشد.');
    }

    const res = await apiFetch('/api/transactions/batch', {
      method: 'POST',
      body: JSON.stringify({
        rows: rowsToSubmit,
        replaceExisting,
      }),
    });

    setTransactions(res.transactions || []);
    setBanner({
      type: 'success',
      text:
        res.message ||
        `درون‌ریزی «${sourceLabel}» انجام شد: ${
          res.stats?.insertedCount ?? 0
        } رکورد جدید ثبت شد و ${
          res.stats?.skippedDuplicates ?? 0
        } رکورد تکراری نادیده گرفته شد.`,
    });
  };

  // Backup Export (XLSX, CSV with UTF-8 BOM, or JSON)
  const handleExportBackup = async (format: 'xlsx' | 'csv' | 'json') => {
    if (transactions.length === 0) {
      setBanner({ type: 'error', text: 'هیچ رکوردی برای تهیه نسخه پشتیبان وجود ندارد.' });
      return;
    }

    const cleanExportRows = transactions.map((t) => ({
      'ردیف': t['ردیف'],
      'تاریخ': t['تاریخ'],
      'نوع تراکنش': t['نوع تراکنش'],
      'روش پرداخت': t['روش پرداخت'] || '',
      'جزییات پرداخت': t['جزییات پرداخت'] || '',
      'حساب/صندوق': t['حساب/صندوق'],
      'دسته‌بندی': t['دسته‌بندی'],
      'شخص / محل': t['شخص / محل'],
      'مبلغ (ریال/تومان)': Math.abs(Number(t['مبلغ (ریال/تومان)']) || 0),
      'توضیحات': t['توضیحات'],
      'نام فایل': t['نام فایل'],
    }));

    const exportHeaders = [...PERSIAN_COLUMNS, 'روش پرداخت', 'جزییات پرداخت'];
    const timestamp = new Date().toISOString().slice(0, 10);

    if (format === 'xlsx') {
      const XLSX = await import('xlsx');
      const worksheet = XLSX.utils.json_to_sheet(cleanExportRows, {
        header: exportHeaders,
      });

      worksheet['!cols'] = [
        { wch: 8 },
        { wch: 14 },
        { wch: 14 },
        { wch: 18 },
        { wch: 16 },
        { wch: 22 },
        { wch: 20 },
        { wch: 65 },
        { wch: 24 },
        { wch: 14 },
        { wch: 45 },
      ];

      const workbook = XLSX.utils.book_new();
      workbook.Workbook = {
        Views: [{ RTL: true }],
      };
      XLSX.utils.book_append_sheet(workbook, worksheet, 'تراکنش‌ها');
      XLSX.writeFile(workbook, `financial-transactions-${timestamp}.xlsx`);
      setBanner({ type: 'success', text: 'فایل اکسل (XLSX) با چیدمان راست‌به‌چپ با موفقیت دانلود شد.' });
    } else if (format === 'json') {
      const backupPayload = {
        version: 2,
        exportedAt: new Date().toISOString(),
        transactions: cleanExportRows,
        personProfiles,
      };
      const blob = new Blob([JSON.stringify(backupPayload, null, 2)], {
        type: 'application/json;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `financial-backup-${timestamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBanner({ type: 'success', text: 'فایل پشتیبان JSON (تراکنش‌ها و شناسنامه اشخاص) با موفقیت دانلود شد.' });
    } else {
      const csvContent = Papa.unparse(cleanExportRows, {
        columns: exportHeaders,
      });
      const blob = new Blob(['\uFEFF' + csvContent], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `financial-backup-${timestamp}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setBanner({ type: 'success', text: 'فایل پشتیبان CSV با موفقیت دانلود شد.' });
    }
  };

  const toggleColumnVisibility = (col: PersianColumnKey) => {
    setVisibleColumns((prev) => {
      const activeCount = Object.values(prev).filter(Boolean).length;
      if (prev[col] && activeCount <= 2) {
        return prev;
      }
      return { ...prev, [col]: !prev[col] };
    });
  };

  const handleSelectAllColumns = () => {
    const next: Record<PersianColumnKey, boolean> = {} as any;
    PERSIAN_COLUMNS.forEach((col) => {
      next[col] = true;
    });
    setVisibleColumns(next);
  };

  const handleResetDefaultColumns = () => {
    setVisibleColumns({ ...DEFAULT_VISIBLE_COLUMNS });
  };

  const handleClearAllFilters = () => {
    setSearchQuery('');
    setFilterColumn('ALL');
    setCategoryQuickFilter('ALL');
    setSourceFileQuickFilter('ALL');
    setTransactionTypeFilter('ALL');
  };

  // Unauthenticated / Loading Auth View
  if (authLoading || !user) {
    const activeErrorText = loginFormError || authError || (banner?.type === 'error' ? banner.text : null);

    return (
      <div className="min-h-[100dvh] flex flex-col bg-slate-50/70 text-slate-900" dir="rtl">
        <NavigationHeader
          activeTab={activeTab}
          transactionTypeFilter={transactionTypeFilter}
          totalTransactionsCount={0}
          filteredCount={0}
          personsCount={0}
          receiptsCount={0}
          selectedIdsCount={0}
          onOpenMobileMenu={() => {}}
          onOpenAddModal={() => {}}
          onOpenImportModal={() => {}}
          onOpenRestoreModal={() => {}}
          onExportBackup={() => {}}
          onBatchDeleteSelected={() => {}}
          onDeleteFiltered={() => {}}
          onConfirmClearAll={() => {}}
        />

        <main className="flex-1 flex items-center justify-center px-3.5 py-6 sm:px-4 sm:py-10">
          {authLoading ? (
            <div className="bg-white border border-slate-200/85 rounded-xl p-8 sm:p-10 text-center space-y-3 w-full max-w-md">
              <div className="w-8 h-8 border-2 border-teal-700 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs text-slate-500">در حال بررسی وضعیت نشست کاربری...</p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200/85 rounded-2xl p-5 sm:p-8 max-w-md w-full space-y-5 sm:space-y-6">
              <div className="text-center space-y-2">
                <div className="w-11 h-11 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mx-auto">
                  <Database className="w-5 h-5" />
                </div>
                <h1 className="text-lg font-extrabold text-slate-900">
                  ورود به سامانه مالی ترازنگار
                </h1>
                <p className="text-xs text-slate-500 leading-relaxed">
                  داشبورد یکپارچه تراکنش‌ها، گزارش اشخاص و دریافت‌های نقدی و چک
                </p>
              </div>

              {activeErrorText && (
                <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-900 text-xs flex items-start gap-2 text-right leading-relaxed">
                  <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{activeErrorText}</span>
                </div>
              )}

              {/* Primary Form: Username & Password defined by Admin */}
              <form onSubmit={handleCredentialsLogin} className="space-y-3.5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    نام کاربری
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={loginIdentifier}
                      onChange={(e) => {
                        setLoginIdentifier(e.target.value);
                        if (loginFormError) setLoginFormError(null);
                      }}
                      placeholder="نام کاربری تعریف‌شده توسط مدیر..."
                      className="w-full pr-9 pl-3 py-2.5 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 focus:outline-none bg-slate-50/50 hover:bg-white transition-colors text-left"
                      dir="ltr"
                      autoComplete="username"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    رمز عبور
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      value={loginPassword}
                      onChange={(e) => {
                        setLoginPassword(e.target.value);
                        if (loginFormError) setLoginFormError(null);
                      }}
                      placeholder="••••••"
                      className="w-full pr-9 pl-9 py-2.5 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600 focus:outline-none bg-slate-50/50 hover:bg-white transition-colors text-left"
                      dir="ltr"
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="نمایش یا مخفی کردن رمز عبور"
                    >
                      {showLoginPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loginSubmitting}
                  className="w-full flex items-center justify-center gap-2 py-3 sm:py-2.5 min-h-[44px] text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{loginSubmitting ? 'در حال بررسی اعتبار...' : 'ورود با نام کاربری و رمز عبور'}</span>
                </button>
              </form>

              {isFirebaseEnabled && (
                <>
                  <div className="relative flex items-center justify-center">
                    <div className="border-t border-slate-200 w-full" />
                    <span className="bg-white px-3 text-[11px] font-medium text-slate-400 shrink-0">
                      یا ورود با ایمیل
                    </span>
                    <div className="border-t border-slate-200 w-full" />
                  </div>

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        setLoginFormError(null);
                        clearError();
                        signInWithGoogle();
                      }}
                      className="w-full flex items-center justify-center gap-2 py-3 sm:py-2.5 min-h-[44px] px-4 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors cursor-pointer"
                    >
                      <LogIn className="w-4 h-4 text-teal-700" />
                      <span>ورود با حساب گوگل</span>
                    </button>
                    <p className="text-[11px] text-slate-400 text-center leading-relaxed">
                      ورود با ایمیل تنها برای ایمیل‌هایی امکان‌پذیر است که از قبل توسط مدیر سیستم ثبت شده باشند.
                    </p>
                  </div>
                </>
              )}
            </div>
          )}
        </main>
      </div>
    );
  }

  // Authenticated SaaS Dashboard Workspace (Sidebar + Slim Top Bar + Content Canvas)
  return (
    <div className="min-h-[100dvh] flex bg-slate-50/70 text-slate-900" dir="rtl">
      <AppSidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        totalTransactionsCount={transactions.length}
        personsCount={personsReport.length}
        receiptsCount={receiptsCount}
        currentUserName={currentUserProfile?.name || user.displayName || undefined}
        currentUserEmail={currentUserProfile?.email ?? user.email}
        currentUsername={currentUserProfile?.username ?? user.username}
        currentUserRole={currentUserProfile?.role || 'viewer'}
        canViewDashboard={canViewDashboard}
        canViewLedger={canViewLedger}
        canViewPersons={canViewPersons}
        canViewReceipts={canViewReceipts}
        onOpenUserManagementModal={() => setUserManagementOpen(true)}
        onSignOut={() => signOut()}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <NavigationHeader
          activeTab={activeTab}
          transactionTypeFilter={transactionTypeFilter}
          totalTransactionsCount={transactions.length}
          filteredCount={filteredTransactions.length}
          personsCount={personsReport.length}
          receiptsCount={receiptsCount}
          selectedIdsCount={selectedIds.length}
          currentUserRole={currentUserProfile?.role || 'viewer'}
          canAdd={canAddEffective}
          canDelete={canDeleteEffective}
          canImport={canImportEffective}
          canExport={canExportEffective}
          isDataLoading={dataLoading}
          onOpenMobileMenu={() => setMobileSidebarOpen(true)}
          onOpenAddModal={() => openAddTransactionModal('برداشت', 'نقدی')}
          onOpenImportModal={() =>
            setSheetModalState({
              isOpen: true,
              initialFiles: [],
              replaceExisting: false,
            })
          }
          onOpenRestoreModal={() =>
            setSheetModalState({
              isOpen: true,
              initialFiles: [],
              replaceExisting: true,
            })
          }
          onExportBackup={handleExportBackup}
          onBatchDeleteSelected={() =>
            setDeleteModalState({ isOpen: true, mode: 'selected' })
          }
          onDeleteFiltered={() =>
            setDeleteModalState({ isOpen: true, mode: 'filtered' })
          }
          onConfirmClearAll={() =>
            setDeleteModalState({ isOpen: true, mode: 'all' })
          }
        />

        <main
          className={`flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-6 pt-3.5 sm:py-5 space-y-3.5 sm:space-y-4 ${
            allowedTabs.length > 1 ? 'pb-20 lg:pb-5' : 'pb-5'
          }`}
        >
          {/* Notification / Status Banner */}
          {(banner || authError) && (
            <div
              className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-medium ${
                banner?.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {banner?.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{banner?.text || authError}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBanner(null);
                  clearError();
                }}
                className="p-1 hover:bg-black/5 rounded-md cursor-pointer"
                title="بستن پیام"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Contextual Filters / Multi-Selection Bar */}
          <CommandToolbar
            currentUserRole={currentUserProfile?.role || 'viewer'}
            canDelete={canDeleteEffective}
            activeTab={activeTab}
            selectedIds={selectedIds}
            onClearMultiSelection={() => setSelectedIds([])}
            onBatchDeleteSelected={() =>
              setDeleteModalState({ isOpen: true, mode: 'selected' })
            }
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            filterColumn={filterColumn}
            onFilterColumnChange={setFilterColumn}
            categoryFilter={categoryQuickFilter}
            onCategoryFilterChange={setCategoryQuickFilter}
            availableCategories={availableCategories}
            sourceFileFilter={sourceFileQuickFilter}
            onSourceFileFilterChange={setSourceFileQuickFilter}
            availableSourceFiles={availableSourceFiles}
            transactionTypeFilter={transactionTypeFilter}
            onTransactionTypeFilterChange={setTransactionTypeFilter}
            onClearAllFilters={handleClearAllFilters}
            visibleColumns={visibleColumns}
            onToggleColumn={toggleColumnVisibility}
            onSelectAllColumns={handleSelectAllColumns}
            onResetDefaultColumns={handleResetDefaultColumns}
          />

          {/* Main Workspace View */}
          <section>
            {dataLoading || !currentUserProfile ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-28 bg-white border border-slate-200/85 rounded-xl p-4"
                    >
                      <div className="h-3 w-24 bg-slate-100 rounded animate-pulse mb-4" />
                      <div className="h-6 w-36 bg-slate-100 rounded animate-pulse mb-3" />
                      <div className="h-2.5 w-20 bg-slate-100 rounded animate-pulse" />
                    </div>
                  ))}
                </div>
                <div className="bg-white border border-slate-200/85 rounded-xl p-6 space-y-3">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <div
                      key={n}
                      className="h-10 bg-slate-100 animate-pulse rounded-lg w-full"
                    />
                  ))}
                </div>
              </div>
            ) : allowedTabs.length === 0 ? (
              <div className="bg-white border border-slate-200/85 rounded-xl p-10 text-center space-y-2">
                <ShieldAlert className="w-8 h-8 text-amber-600 mx-auto" />
                <h2 className="text-sm font-bold text-slate-900">
                  بخشی برای نمایش فعال نیست
                </h2>
                <p className="text-xs text-slate-500">
                  هیچ‌یک از بخش‌های سامانه در سطح دسترسی فعلی شما فعال نشده است. لطفاً با مدیر سیستم تماس بگیرید.
                </p>
              </div>
            ) : activeTab === 'overview' && canViewDashboard ? (
              <DashboardOverview
                transactions={transactions}
                personsReport={personsReport}
                canAdd={canAddEffective}
                canEdit={canEditEffective}
                canImport={canImportEffective}
                canViewLedger={canViewLedger}
                canViewPersons={canViewPersons}
                canViewReceipts={canViewReceipts}
                onNavigateTab={setActiveTab}
                onFilterLedgerType={setTransactionTypeFilter}
                onFilterLedgerPerson={(personName) => {
                  if (!canViewLedger) return;
                  setCategoryQuickFilter('ALL');
                  setSourceFileQuickFilter('ALL');
                  setTransactionTypeFilter('ALL');
                  setFilterColumn('شخص / محل');
                  setSearchQuery(personName);
                  setActiveTab('all');
                }}
                onOpenAddModal={() => openAddTransactionModal('برداشت', 'نقدی')}
                onOpenImportModal={() =>
                  setSheetModalState({
                    isOpen: true,
                    initialFiles: [],
                    replaceExisting: false,
                  })
                }
                onEditTransaction={(row) => {
                  setSelectedRow(row);
                  setModalMode('edit');
                  setModalOpen(true);
                }}
              />
            ) : activeTab === 'all' && canViewLedger ? (
              <div className="space-y-3">
                {/* Inline Ledger Totals Strip */}
                {transactions.length > 0 && (
                  <div className="bg-white border border-slate-200/85 rounded-xl px-3.5 sm:px-4 py-2.5 grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3 text-xs tabular-nums">
                    <div className="sm:contents">
                      <div className="truncate">
                        <span className="text-slate-500 ml-1">نمایش:</span>
                        <span className="font-bold text-slate-900">
                          {formatPersianCount(summaryMetrics.totalRecords)}
                        </span>
                        <span className="text-slate-400 mr-1">
                          از {formatPersianCount(transactions.length)}
                        </span>
                      </div>
                    </div>

                    <div className="text-left sm:text-right sm:order-4 truncate">
                      <span className="text-slate-500 ml-1">تراز:</span>
                      <span
                        className={`font-extrabold ${
                          summaryMetrics.netFlow >= 0 ? 'text-teal-700' : 'text-rose-700'
                        }`}
                      >
                        {formatPersianRial(summaryMetrics.netFlow, true)} ریال
                      </span>
                    </div>

                    <div className="truncate sm:order-2">
                      <span className="text-slate-500 ml-1">واریز:</span>
                      <span className="font-bold text-emerald-700">
                        {formatPersianRial(summaryMetrics.totalDeposits, true)} ریال
                      </span>
                    </div>

                    <div className="text-left sm:text-right truncate sm:order-3">
                      <span className="text-slate-500 ml-1">برداشت:</span>
                      <span className="font-bold text-rose-700">
                        {formatPersianRial(summaryMetrics.totalWithdrawals)} ریال
                      </span>
                    </div>
                  </div>
                )}

                <TransactionsTable
                  rows={filteredTransactions}
                  visibleColumns={visibleColumns}
                  selectedRowId={selectedRow?.id ?? null}
                  selectedIds={selectedIds}
                  canAdd={canAddEffective}
                  canEdit={canEditEffective}
                  canDelete={canDeleteEffective}
                  canImport={canImportEffective}
                  onSelectRow={(row) =>
                    setSelectedRow((prev) => (prev?.id === row.id ? null : row))
                  }
                  onToggleRowSelection={handleToggleRowSelection}
                  onToggleSelectAllVisible={handleToggleSelectAllVisible}
                  onClearMultiSelection={() => setSelectedIds([])}
                  onBatchDeleteSelected={() =>
                    setDeleteModalState({ isOpen: true, mode: 'selected' })
                  }
                  onDeleteFilteredRows={() =>
                    setDeleteModalState({ isOpen: true, mode: 'filtered' })
                  }
                  onOpenClearAllModal={() =>
                    setDeleteModalState({ isOpen: true, mode: 'all' })
                  }
                  totalLedgerCount={transactions.length}
                  onEditRow={(row) => {
                    setSelectedRow(row);
                    setModalMode('edit');
                    setModalOpen(true);
                  }}
                  onDeleteRow={handleDeleteRow}
                  onOpenAddModal={() => openAddTransactionModal('برداشت', 'نقدی')}
                  onOpenImportModal={() =>
                    setSheetModalState({
                      isOpen: true,
                      initialFiles: [],
                      replaceExisting: false,
                    })
                  }
                />
              </div>
            ) : activeTab === 'persons' && canViewPersons ? (
              <PersonsReportTable
                items={personsReport}
                reportScope={personsReportScope}
                onChangeReportScope={setPersonsReportScope}
                onSelectPersonFilter={(personName) => {
                  if (!canViewLedger) return;
                  setCategoryQuickFilter('ALL');
                  setSourceFileQuickFilter('ALL');
                  setTransactionTypeFilter('ALL');
                  setFilterColumn('شخص / محل');
                  setSearchQuery(personName);
                  setActiveTab('all');
                }}
                transactions={transactions}
                personProfiles={personProfiles}
                onSavePersonProfile={handleSavePersonProfile}
                onAddTransaction={handleSaveTransaction}
                onEditTransaction={handleSaveTransaction}
                onDeleteTransaction={handleDeleteRow}
                onBatchDeleteTransactions={handleBatchDeleteRows}
                nextSuggestedRowNumber={nextRowNumber}
                canAdd={canAddEffective}
                canEdit={canEditEffective}
                canDelete={canDeleteEffective}
                canExport={canExportEffective}
                canViewLedger={canViewLedger}
              />
            ) : activeTab === 'receipts' && canViewReceipts ? (
              <ReceiptsTrackingTable
                transactions={transactions}
                canAdd={canAddEffective}
                canEdit={canEditEffective}
                canDelete={canDeleteEffective}
                canExport={canExportEffective}
                onBatchDeleteRows={handleBatchDeleteRows}
                onEditRow={(row) => {
                  setSelectedRow(row);
                  setModalMode('edit');
                  setModalOpen(true);
                }}
                onDeleteRow={handleDeleteRow}
                onOpenAddReceiptModal={(preferredMethod, preferredPersonName) =>
                  openAddTransactionModal('واریز', preferredMethod, preferredPersonName || '')
                }
                onQuickAssignMethod={async (row, method) => {
                  await handleSaveTransaction(
                    {
                      ...row,
                      'روش پرداخت': method,
                    },
                    row.id
                  );
                }}
              />
            ) : null}
          </section>
        </main>
      </div>

      {/* Compact Mobile Bottom Navigation Bar */}
      {allowedTabs.length > 1 && (
        <nav
          aria-label="ناوبری سریع موبایل"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200/90 pb-[env(safe-area-inset-bottom)]"
        >
          <div
            className="grid h-14 max-w-lg mx-auto"
            style={{ gridTemplateColumns: `repeat(${allowedTabs.length}, minmax(0, 1fr))` }}
          >
            {allowedTabs.map((tabId) => {
              const isActive = activeTab === tabId;
              const config =
                tabId === 'overview'
                  ? { label: 'داشبورد', icon: <LayoutDashboard className="w-4 h-4" /> }
                  : tabId === 'all'
                  ? { label: 'دفتر کل', icon: <Layers className="w-4 h-4" /> }
                  : tabId === 'persons'
                  ? { label: 'اشخاص', icon: <Users className="w-4 h-4" /> }
                  : { label: 'دریافت‌ها', icon: <Banknote className="w-4 h-4" /> };
              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setActiveTab(tabId)}
                  className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] transition-colors cursor-pointer ${
                    isActive
                      ? 'text-teal-700 font-bold'
                      : 'text-slate-500 hover:text-slate-800 font-medium'
                  }`}
                >
                  {isActive && (
                    <span className="absolute top-0 inset-x-4 h-0.5 rounded-b-full bg-teal-700" />
                  )}
                  {config.icon}
                  <span className="truncate max-w-full px-1">{config.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Add / Edit Transaction Modal Dialog */}
      <TransactionModal
        isOpen={modalOpen}
        mode={modalMode}
        initialData={modalMode === 'edit' ? selectedRow : null}
        nextSuggestedRowNumber={nextRowNumber}
        defaultType={modalDefaultType}
        defaultPaymentMethod={modalDefaultPaymentMethod}
        defaultPersonName={modalDefaultPersonName}
        personSuggestions={personSuggestions}
        availableCategories={availableCategories}
        availableAccounts={availableAccounts}
        onClose={() => setModalOpen(false)}
        onSave={handleSaveTransaction}
      />

      {/* Excel & CSV Multi-File / Sheet Selector Modal */}
      <SheetSelectorModal
        isOpen={sheetModalState.isOpen}
        initialFiles={sheetModalState.initialFiles}
        replaceExisting={sheetModalState.replaceExisting}
        onClose={() =>
          setSheetModalState({
            isOpen: false,
            initialFiles: [],
            replaceExisting: false,
          })
        }
        onImportRows={submitBatchImport}
      />

      {/* Safe Confirmation Modal for Batch & Full Database Deletion */}
      <ConfirmClearModal
        isOpen={deleteModalState.isOpen}
        mode={deleteModalState.mode}
        targetCount={
          deleteModalState.mode === 'selected'
            ? selectedIds.length
            : deleteModalState.mode === 'filtered'
            ? filteredTransactions.length
            : transactions.length
        }
        totalRecordsCount={transactions.length}
        onClose={() => setDeleteModalState((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={handleConfirmDeleteModal}
        isLoading={dataLoading}
      />

      {/* Admin User Management & RBAC Modal Dialog */}
      <UserManagementModal
        isOpen={userManagementOpen}
        onClose={() => setUserManagementOpen(false)}
        currentUserId={currentUserProfile?.id || 0}
        currentUserRole={currentUserProfile?.role || 'viewer'}
        apiFetch={apiFetch}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <FinancialWorkspace />
    </AuthProvider>
  );
}
