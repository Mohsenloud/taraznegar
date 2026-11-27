import React, { useState, useEffect, useMemo, useDeferredValue } from 'react';
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Users,
  Search,
  ArrowDownLeft,
  ArrowUpRight,
  Table as TableIcon,
  LayoutGrid,
  Eye,
  CheckCircle2,
  UserCheck,
} from 'lucide-react';
import { PersianTransactionDTO } from '../db/transactions.ts';
import { PersonProfileRecord } from '../db/schema.ts';
import { PersonProfileInput } from '../db/person-profiles.ts';
import {
  PersonReportItem,
  PersonsReportScope,
  PERSIAN_COLLATOR,
  formatPersianRial,
  formatPersianCount,
  formatPersianDate,
  toPersianDigits,
  normalizePersianText,
  compareJalaliDates,
} from '../lib/financial-processing.ts';
import { useIsMobile } from '../hooks/useIsMobile.ts';
import { PersonDetailModal, PERSON_ROLES } from './PersonDetailModal.tsx';
import { TablePagination } from './TablePagination.tsx';

interface PersonsReportTableProps {
  items: PersonReportItem[];
  reportScope: PersonsReportScope;
  onChangeReportScope: (scope: PersonsReportScope) => void;
  onSelectPersonFilter: (personName: string) => void;
  transactions?: PersianTransactionDTO[];
  personProfiles?: PersonProfileRecord[];
  onSavePersonProfile?: (payload: PersonProfileInput) => Promise<PersonProfileRecord>;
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

type SortKey =
  | 'personName'
  | 'transactionCount'
  | 'totalDeposits'
  | 'totalWithdrawals'
  | 'totalAmount'
  | 'lastDate';

type SettlementFilter = 'ALL' | 'creditor' | 'debtor' | 'settled';

export const PersonsReportTable: React.FC<PersonsReportTableProps> = React.memo(({
  items,
  reportScope,
  onChangeReportScope,
  onSelectPersonFilter,
  transactions = [],
  personProfiles = [],
  onSavePersonProfile,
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
  const [selectedPerson, setSelectedPerson] = useState<PersonReportItem | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('totalAmount');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [viewMode, setViewMode] = useState<'auto' | 'table' | 'cards'>('auto');
  const isMobileScreen = useIsMobile();
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(100);

  // Level 3: Settlement Status, Role, and Quick Name Search Filters
  const [settlementFilter, setSettlementFilter] = useState<SettlementFilter>('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [personSearch, setPersonSearch] = useState<string>('');
  const deferredPersonSearch = useDeferredValue(personSearch);

  // Build quick lookup map for person profiles
  const profilesByName = useMemo(() => {
    const map = new Map<string, PersonProfileRecord>();
    for (const p of personProfiles) {
      map.set(normalizePersianText(p.personName), p);
    }
    return map;
  }, [personProfiles]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortOrder('desc');
    }
  };

  // Counts by settlement status across current items
  const statusCounts = useMemo(() => {
    let creditor = 0;
    let debtor = 0;
    let settled = 0;
    for (const item of items) {
      if (item.totalAmount > 0) creditor++;
      else if (item.totalAmount < 0) debtor++;
      else settled++;
    }
    return { creditor, debtor, settled };
  }, [items]);

  // Filter items by settlement status, role, and search query
  const filteredItems = useMemo(() => {
    const q = deferredPersonSearch.trim().toLowerCase();
    return items.filter((item) => {
      if (settlementFilter === 'creditor' && item.totalAmount <= 0) return false;
      if (settlementFilter === 'debtor' && item.totalAmount >= 0) return false;
      if (settlementFilter === 'settled' && item.totalAmount !== 0) return false;

      const profile = profilesByName.get(normalizePersianText(item.personName));
      if (roleFilter !== 'ALL') {
        const effectiveRole = profile?.role || 'تعریف‌نشده';
        if (effectiveRole !== roleFilter) return false;
      }

      if (!q) return true;
      const matchName = item.personName.toLowerCase().includes(q);
      const matchDept = (profile?.projectOrDepartment || '').toLowerCase().includes(q);
      const matchPhone = (profile?.phone || '').toLowerCase().includes(q);
      const matchCard = (profile?.cardNumber || '').toLowerCase().includes(q);
      return matchName || matchDept || matchPhone || matchCard;
    });
  }, [items, settlementFilter, roleFilter, deferredPersonSearch, profilesByName]);

  const sortedItems = useMemo(() => {
    return [...filteredItems].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'personName') {
        cmp = PERSIAN_COLLATOR.compare(a.personName, b.personName);
      } else if (sortKey === 'lastDate') {
        cmp = compareJalaliDates(a.lastDate, b.lastDate);
      } else {
        cmp = a[sortKey] - b[sortKey];
      }
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [filteredItems, sortKey, sortOrder]);

  const effectivePageSize =
    pageSize <= 0 ? (sortedItems.length > 1000 ? 500 : 0) : pageSize;
  const totalPages =
    effectivePageSize <= 0 ? 1 : Math.max(1, Math.ceil(sortedItems.length / effectivePageSize));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(1);
    }
  }, [currentPage, totalPages]);

  const paginatedItems = useMemo(() => {
    if (effectivePageSize <= 0) return sortedItems;
    const start = (safePage - 1) * effectivePageSize;
    return sortedItems.slice(start, start + effectivePageSize);
  }, [sortedItems, safePage, effectivePageSize]);

  const pageOffset = effectivePageSize <= 0 ? 0 : (safePage - 1) * effectivePageSize;

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key)
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0 opacity-60" />;
    return sortOrder === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-teal-700 shrink-0" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-teal-700 shrink-0" />
    );
  };

  const { totalSumDeposits, totalSumWithdrawals, netTotal } = useMemo(() => {
    let dep = 0;
    let wd = 0;
    for (const cur of sortedItems) {
      dep += cur.totalDeposits || 0;
      wd += cur.totalWithdrawals || 0;
    }
    return { totalSumDeposits: dep, totalSumWithdrawals: wd, netTotal: dep + wd };
  }, [sortedItems]);

  const showCardView =
    viewMode === 'cards' || (viewMode === 'auto' && isMobileScreen);

  const selectedPersonProfile = useMemo(() => {
    if (!selectedPerson) return null;
    return profilesByName.get(normalizePersianText(selectedPerson.personName)) || null;
  }, [selectedPerson, profilesByName]);

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs space-y-0">
      {/* Compact Scope Filter Bar */}
      <div className="px-3 sm:px-4 py-2.5 sm:py-2 bg-slate-50/80 border-b border-slate-200/80 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-teal-700" />
            <h3 className="text-xs font-bold text-slate-900">گزارش اشخاص</h3>
          </div>

          {/* Mobile View Mode Toggle */}
          <div className="flex sm:hidden items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md border border-slate-300/60">
            <button
              type="button"
              onClick={() => setViewMode('auto')}
              className={`px-2 py-1 rounded text-[11px] font-bold cursor-pointer ${
                viewMode === 'auto' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              خودکار
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1 rounded cursor-pointer ${
                viewMode === 'table' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`p-1 rounded cursor-pointer ${
                viewMode === 'cards' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* View Mode Toggle & Scope Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
          <div className="flex items-center flex-wrap gap-1 p-0.5 bg-white border border-slate-200/80 rounded-lg text-[11px] w-full sm:w-auto">
            <button
              type="button"
              onClick={() => onChangeReportScope('all')}
              className={`px-2.5 py-1.5 sm:py-1 rounded-md font-bold transition-all whitespace-nowrap cursor-pointer ${
                reportScope === 'all'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              همه
            </button>
            <button
              type="button"
              onClick={() => onChangeReportScope('deposits_only')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-md font-bold transition-all whitespace-nowrap cursor-pointer ${
                reportScope === 'deposits_only'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50'
              }`}
            >
              <ArrowDownLeft className="w-3 h-3" />
              <span>پرداخت‌ها (+)</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeReportScope('withdrawals_only')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-md font-bold transition-all whitespace-nowrap cursor-pointer ${
                reportScope === 'withdrawals_only'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-rose-700 hover:text-rose-900 hover:bg-rose-50'
              }`}
            >
              <ArrowUpRight className="w-3 h-3" />
              <span>برداشت‌ها (-)</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeReportScope('persons_category')}
              className={`px-2.5 py-1.5 sm:py-1 rounded-md font-bold transition-all whitespace-nowrap cursor-pointer ${
                reportScope === 'persons_category'
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              دسته اشخاص
            </button>
            <button
              type="button"
              onClick={() => onChangeReportScope('all_categories')}
              className={`px-2.5 py-1.5 sm:py-1 rounded-md font-bold transition-all whitespace-nowrap cursor-pointer ${
                reportScope === 'all_categories'
                  ? 'bg-slate-800 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              همه دسته‌ها
            </button>
          </div>

          {/* Desktop View Toggle */}
          <div className="hidden sm:flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md border border-slate-300/60">
            <button
              type="button"
              onClick={() => setViewMode('auto')}
              className={`px-1.5 py-0.5 rounded text-[11px] font-bold cursor-pointer ${
                viewMode === 'auto' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              خودکار
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-0.5 rounded cursor-pointer ${
                viewMode === 'table' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <TableIcon className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`p-0.5 rounded cursor-pointer ${
                viewMode === 'cards' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <LayoutGrid className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Level 3: Settlement Status & Role Filter Bar */}
      <div className="px-3 sm:px-5 py-2.5 bg-white border-b border-slate-200/80 flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <span className="text-xs font-bold text-slate-600 hidden sm:inline">وضعیت تسویه:</span>
          <div className="flex items-center flex-wrap gap-1 p-0.5 bg-slate-100 rounded-xl border border-slate-200/80 text-[11px] sm:text-xs w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setSettlementFilter('ALL')}
              className={`px-2.5 py-1.5 sm:py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                settlementFilter === 'ALL'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              همه ({formatPersianCount(items.length)})
            </button>
            <button
              type="button"
              onClick={() => setSettlementFilter('creditor')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                settlementFilter === 'creditor'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-emerald-800 hover:bg-emerald-50'
              }`}
            >
              <ArrowDownLeft className="w-3 h-3" />
              <span>بستانکار ({formatPersianCount(statusCounts.creditor)})</span>
            </button>
            <button
              type="button"
              onClick={() => setSettlementFilter('debtor')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                settlementFilter === 'debtor'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-rose-800 hover:bg-rose-50'
              }`}
            >
              <ArrowUpRight className="w-3 h-3" />
              <span>بدهکار ({formatPersianCount(statusCounts.debtor)})</span>
            </button>
            <button
              type="button"
              onClick={() => setSettlementFilter('settled')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                settlementFilter === 'settled'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-blue-800 hover:bg-blue-50'
              }`}
            >
              <CheckCircle2 className="w-3 h-3" />
              <span>تسویه ({formatPersianCount(statusCounts.settled)})</span>
            </button>
          </div>
        </div>

        {/* Role Filter + Person Search */}
        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto lg:justify-end">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="w-full sm:w-auto px-2.5 py-2 sm:py-1.5 text-xs font-semibold border border-slate-200 rounded-xl bg-slate-50 text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600"
          >
            <option value="ALL">همه نقش‌ها و گروه‌ها</option>
            {PERSON_ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <div className="relative w-full sm:min-w-[200px] sm:w-auto">
            <Search className="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={personSearch}
              onChange={(e) => setPersonSearch(e.target.value)}
              placeholder="جستجوی نام شخص، پروژه یا کارت..."
              className="w-full pr-8 pl-3 py-2 sm:py-1.5 text-xs border border-slate-200 rounded-xl bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
            />
          </div>
        </div>
      </div>

      {/* Mini Summary Stats */}
      <div className="px-3.5 sm:px-5 py-2.5 bg-slate-100/70 border-b border-slate-200/80 grid grid-cols-2 sm:flex sm:flex-wrap items-center justify-between gap-2 sm:gap-3 text-xs">
        <div className="sm:contents">
          <span className="text-slate-600 truncate">
            اشخاص:{' '}
            <strong className="text-slate-900 font-bold tabular-nums">
              {formatPersianCount(sortedItems.length)}
            </strong>
          </span>
        </div>
        <div className="text-left sm:text-right sm:order-4 truncate">
          <span className="text-slate-600">
            تراز:{' '}
            <strong
              className={`font-black tabular-nums ${
                netTotal >= 0 ? 'text-teal-800' : 'text-rose-700'
              }`}
            >
              {formatPersianRial(netTotal, true)} ریال
            </strong>
          </span>
        </div>
        <span className="text-slate-600 truncate sm:order-2">
          پرداخت:{' '}
          <strong className="text-emerald-700 font-bold tabular-nums">
            +{formatPersianRial(totalSumDeposits, false)} ریال
          </strong>
        </span>
        <span className="text-slate-600 text-left sm:text-right truncate sm:order-3">
          برداشت:{' '}
          <strong className="text-rose-700 font-bold tabular-nums">
            {formatPersianRial(totalSumWithdrawals)} ریال
          </strong>
        </span>
      </div>

      {sortedItems.length === 0 ? (
        <div className="p-12 text-center">
          <Users className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-800 mb-1">
            هیچ رکوردی با فیلتر انتخابی یافت نشد
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            فیلتر وضعیت تسویه یا عبارت جستجو را تغییر دهید تا کلیه اشخاص نمایش داده شوند.
          </p>
        </div>
      ) : showCardView ? (
        /* Mobile Card View for Persons Report */
        <div className="p-3 sm:p-4 space-y-3 bg-slate-50/50">
          {paginatedItems.map((item, idx) => {
            const isPositive = item.totalAmount > 0;
            const isNegative = item.totalAmount < 0;
            const profile = profilesByName.get(normalizePersianText(item.personName));

            return (
              <div
                key={item.personName}
                onClick={() => setSelectedPerson(item)}
                className="p-3.5 bg-white rounded-xl border border-slate-200/90 hover:border-teal-400 hover:shadow-xs shadow-2xs space-y-2.5 transition-all cursor-pointer group"
                title="برای مشاهده جزییات و کاردکس شخص کلیک کنید"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="tabular-nums text-[11px] font-bold text-slate-400">
                        #{formatPersianCount(pageOffset + idx + 1)}
                      </span>
                      <h4 className="text-sm font-bold text-slate-900 group-hover:text-teal-800 transition-colors truncate">
                        {item.personName}
                      </h4>
                      {profile && (
                        <span className="text-[11px] text-slate-500">
                          · {profile.role}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500">
                      <span className="tabular-nums">
                        {formatPersianCount(item.transactionCount)} تراکنش
                      </span>
                      <span>·</span>
                      <span className="tabular-nums text-[10px]">
                        آخرین تاریخ: {formatPersianDate(item.lastDate)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedPerson(item);
                    }}
                    className="inline-flex items-center justify-center gap-1 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-bold text-teal-800 bg-teal-50 group-hover:bg-teal-100 rounded-lg transition-colors shrink-0"
                    title="مشاهده جزییات اطلاعات و کاردکس"
                  >
                    <Eye className="w-3.5 h-3.5 text-teal-700" />
                    <span>کارتابل</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                  <div className="bg-emerald-50/60 p-2 rounded-lg border border-emerald-100">
                    <span className="text-[10px] text-emerald-800 block">جمع پرداخت‌ها (+):</span>
                    <span className="font-bold text-emerald-700 tabular-nums text-xs">
                      +{formatPersianRial(item.totalDeposits, false)} ریال
                    </span>
                  </div>
                  <div className="bg-rose-50/60 p-2 rounded-lg border border-rose-100">
                    <span className="text-[10px] text-rose-800 block">جمع برداشت‌ها (-):</span>
                    <span className="font-bold text-rose-700 tabular-nums text-xs">
                      {formatPersianRial(item.totalWithdrawals)} ریال
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-xs">
                  <span className="text-slate-500">خالص تراز شخص:</span>
                  <span
                    className={`font-black tabular-nums text-sm ${
                      isPositive
                        ? 'text-emerald-700'
                        : isNegative
                        ? 'text-rose-700'
                        : 'text-blue-700'
                    }`}
                  >
                    {formatPersianRial(item.totalAmount, true)} ریال
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Desktop Proportional Fluid Table */
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-right text-xs">
            <thead>
              <tr className="bg-slate-100/90 border-b border-slate-200 text-xs font-bold text-slate-700 select-none">
                <th className="px-3 py-3 border-l border-slate-200/80 w-[5%] min-w-[45px]">
                  <span>رتبه</span>
                </th>
                <th
                  onClick={() => handleSort('personName')}
                  className="px-3.5 py-3 border-l border-slate-200/80 cursor-pointer hover:bg-slate-200/60 transition-colors w-[24%] min-w-[180px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate">طرف حساب (شخص / شناسنامه)</span>
                    {renderSortIcon('personName')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('transactionCount')}
                  className="px-3 py-3 border-l border-slate-200/80 cursor-pointer hover:bg-slate-200/60 transition-colors w-[9%] min-w-[85px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate">تعداد سند</span>
                    {renderSortIcon('transactionCount')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('totalDeposits')}
                  className="px-3.5 py-3 border-l border-slate-200/80 cursor-pointer hover:bg-slate-200/60 transition-colors w-[15%] min-w-[125px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate">جمع پرداخت (+ ریال)</span>
                    {renderSortIcon('totalDeposits')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('totalWithdrawals')}
                  className="px-3.5 py-3 border-l border-slate-200/80 cursor-pointer hover:bg-slate-200/60 transition-colors w-[15%] min-w-[125px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate">جمع برداشت (- ریال)</span>
                    {renderSortIcon('totalWithdrawals')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('totalAmount')}
                  className="px-3.5 py-3 border-l border-slate-200/80 cursor-pointer hover:bg-slate-200/60 transition-colors w-[16%] min-w-[135px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate">مانده نهایی و وضعیت</span>
                    {renderSortIcon('totalAmount')}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('lastDate')}
                  className="px-3 py-3 border-l border-slate-200/80 cursor-pointer hover:bg-slate-200/60 transition-colors w-[8%] min-w-[90px]"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate">آخرین تاریخ</span>
                    {renderSortIcon('lastDate')}
                  </div>
                </th>
                <th className="px-3 py-3 text-center w-[8%] min-w-[105px]">
                  <span>کارتابل شخص</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {paginatedItems.map((item, idx) => {
                const isPositive = item.totalAmount > 0;
                const isNegative = item.totalAmount < 0;
                const profile = profilesByName.get(normalizePersianText(item.personName));

                return (
                  <tr
                    key={item.personName}
                    onClick={() => setSelectedPerson(item)}
                    className="hover:bg-teal-50/70 cursor-pointer transition-colors h-12 group"
                    title="برای مشاهده کارتابل مالی، شناسنامه بانکی و ریز اسناد کلیک کنید"
                  >
                    <td className="px-3 py-2.5 text-slate-500 tabular-nums border-l border-slate-100">
                      {formatPersianCount(pageOffset + idx + 1)}
                    </td>
                    <td className="px-3.5 py-2 border-l border-slate-100">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 truncate">
                          {item.personName}
                        </span>
                        {profile && (
                          <span className="text-[11px] font-medium text-teal-800 inline-flex items-center gap-0.5 shrink-0">
                            <UserCheck className="w-3 h-3 text-teal-600" />
                            <span>{profile.role}</span>
                          </span>
                        )}
                      </div>
                      {(profile?.projectOrDepartment || profile?.phone || profile?.baseMonthlySalary) ? (
                        <div className="text-[10px] text-slate-500 flex items-center gap-2 mt-0.5 tabular-nums">
                          {profile.projectOrDepartment && <span>{profile.projectOrDepartment}</span>}
                          {profile.phone && <span>· {toPersianDigits(profile.phone)}</span>}
                          {profile.baseMonthlySalary > 0 && (
                            <span className="text-emerald-700">
                              · پایه: {formatPersianRial(profile.baseMonthlySalary)}
                            </span>
                          )}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700 tabular-nums border-l border-slate-100 whitespace-nowrap">
                      {formatPersianCount(item.transactionCount)} سند
                    </td>
                    <td className="px-3.5 py-2.5 text-emerald-700 font-bold tabular-nums border-l border-slate-100 whitespace-nowrap">
                      {item.totalDeposits > 0 ? (
                        <span>+{formatPersianRial(item.totalDeposits, false)}</span>
                      ) : (
                        '۰'
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-rose-700 font-bold tabular-nums border-l border-slate-100 whitespace-nowrap">
                      {item.totalWithdrawals < 0 ? (
                        <span>-{formatPersianRial(Math.abs(item.totalWithdrawals), false)}</span>
                      ) : (
                        '۰'
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 border-l border-slate-100 whitespace-nowrap">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-black tabular-nums ${
                            isPositive
                              ? 'text-emerald-700'
                              : isNegative
                              ? 'text-rose-700'
                              : 'text-blue-700'
                          }`}
                        >
                          {formatPersianRial(item.totalAmount, true)}
                        </span>
                        <span
                          className={`text-[10px] font-semibold ${
                            isPositive
                              ? 'text-emerald-700'
                              : isNegative
                              ? 'text-rose-700'
                              : 'text-blue-700'
                          }`}
                        >
                          {isPositive ? 'بستانکار' : isNegative ? 'بدهکار' : 'تسویه'}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 tabular-nums border-l border-slate-100 text-[11px] whitespace-nowrap">
                      {formatPersianDate(item.lastDate)}
                    </td>
                    <td className="px-3 py-2 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedPerson(item);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-teal-800 bg-teal-50 group-hover:bg-teal-100 hover:bg-teal-200/80 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        title="مشاهده کارتابل، شناسنامه و فیش تسویه شخص"
                      >
                        <Eye className="w-3.5 h-3.5 text-teal-700" />
                        <span>کارتابل مالی</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination Bar */}
      <TablePagination
        totalItems={sortedItems.length}
        currentPage={safePage}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
        itemLabel="شخص / محل"
      />

      {/* Person Detail Modal (Ledger Kardex Window) */}
      <PersonDetailModal
        isOpen={Boolean(selectedPerson)}
        person={selectedPerson}
        allTransactions={transactions}
        personProfile={selectedPersonProfile}
        onSavePersonProfile={onSavePersonProfile}
        onClose={() => setSelectedPerson(null)}
        onNavigateToJournal={(personName) => {
          setSelectedPerson(null);
          onSelectPersonFilter(personName);
        }}
        onAddTransaction={onAddTransaction}
        onEditTransaction={onEditTransaction || onAddTransaction}
        onDeleteTransaction={onDeleteTransaction}
        onBatchDeleteTransactions={onBatchDeleteTransactions}
        nextSuggestedRowNumber={nextSuggestedRowNumber}
        canAdd={canAdd}
        canEdit={canEdit}
        canDelete={canDelete}
        canExport={canExport}
        canViewLedger={canViewLedger}
      />
    </div>
  );
});
