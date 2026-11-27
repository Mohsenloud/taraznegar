import React, { useState, useEffect } from 'react';
import {
  UserPlus,
  ShieldCheck,
  UserCheck,
  UserX,
  Edit2,
  Trash2,
  X,
  Check,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  User,
} from 'lucide-react';
import { formatPersianCount } from '../lib/financial-processing.ts';

export interface SystemUserDTO {
  id: number;
  uid: string | null;
  username: string | null;
  hasPassword: boolean;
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
  createdById: number | null;
  createdAt: string;
}

interface UserManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUserId: number;
  currentUserRole: string;
  apiFetch: (url: string, options?: RequestInit) => Promise<any>;
}

export const UserManagementModal: React.FC<UserManagementModalProps> = ({
  isOpen,
  onClose,
  currentUserId,
  apiFetch,
}) => {
  const [usersList, setUsersList] = useState<SystemUserDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Active view: 'list' | 'add' | 'edit'
  const [tab, setTab] = useState<'list' | 'add' | 'edit'>('list');

  // Form State
  const [editingUserId, setEditingUserId] = useState<number | null>(null);
  const [editingUserHasPassword, setEditingUserHasPassword] = useState(false);
  const [formName, setFormName] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formEmail, setFormEmail] = useState('');
  const [formRole, setFormRole] = useState<'admin' | 'accountant' | 'viewer'>('accountant');
  const [formStatus, setFormStatus] = useState<'active' | 'disabled'>('active');

  // Granular Action Permissions
  const [formCanAdd, setFormCanAdd] = useState(true);
  const [formCanEdit, setFormCanEdit] = useState(true);
  const [formCanDelete, setFormCanDelete] = useState(false);
  const [formCanImport, setFormCanImport] = useState(true);
  const [formCanExport, setFormCanExport] = useState(true);

  // Granular Section Permissions
  const [formCanViewDashboard, setFormCanViewDashboard] = useState(true);
  const [formCanViewLedger, setFormCanViewLedger] = useState(true);
  const [formCanViewPersons, setFormCanViewPersons] = useState(true);
  const [formCanViewReceipts, setFormCanViewReceipts] = useState(true);

  const fetchUsers = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiFetch('/api/users');
      setUsersList(data.users || []);
    } catch (err: any) {
      setErrorMsg(err.message || 'خطا در بارگذاری کاربران');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchUsers();
      setTab('list');
      setErrorMsg(null);
      setSuccessMsg(null);
      setConfirmDeleteId(null);
      setShowPassword(false);
    }
  }, [isOpen]);

  const handleRoleChange = (role: 'admin' | 'accountant' | 'viewer') => {
    setFormRole(role);
    if (role === 'admin') {
      setFormCanAdd(true);
      setFormCanEdit(true);
      setFormCanDelete(true);
      setFormCanImport(true);
      setFormCanExport(true);
      setFormCanViewDashboard(true);
      setFormCanViewLedger(true);
      setFormCanViewPersons(true);
      setFormCanViewReceipts(true);
    } else if (role === 'accountant') {
      setFormCanAdd(true);
      setFormCanEdit(true);
      setFormCanDelete(false);
      setFormCanImport(true);
      setFormCanExport(true);
      setFormCanViewDashboard(true);
      setFormCanViewLedger(true);
      setFormCanViewPersons(true);
      setFormCanViewReceipts(true);
    } else if (role === 'viewer') {
      setFormCanAdd(false);
      setFormCanEdit(false);
      setFormCanDelete(false);
      setFormCanImport(false);
      setFormCanExport(true);
      setFormCanViewDashboard(true);
      setFormCanViewLedger(true);
      setFormCanViewPersons(true);
      setFormCanViewReceipts(true);
    }
  };

  const startAddUser = () => {
    setEditingUserId(null);
    setEditingUserHasPassword(false);
    setFormName('');
    setFormUsername('');
    setFormPassword('');
    setShowPassword(false);
    setFormEmail('');
    handleRoleChange('accountant');
    setFormStatus('active');
    setErrorMsg(null);
    setSuccessMsg(null);
    setConfirmDeleteId(null);
    setTab('add');
  };

  const startEditUser = (user: SystemUserDTO) => {
    setEditingUserId(user.id);
    setEditingUserHasPassword(Boolean(user.hasPassword));
    setFormName(user.name || '');
    setFormUsername(user.username || '');
    setFormPassword('');
    setShowPassword(false);
    setFormEmail(user.email || '');
    setFormRole(user.role);
    setFormStatus(user.status);
    setFormCanAdd(Boolean(user.canAdd));
    setFormCanEdit(Boolean(user.canEdit));
    setFormCanDelete(Boolean(user.canDelete));
    setFormCanImport(Boolean(user.canImport));
    setFormCanExport(Boolean(user.canExport));
    setFormCanViewDashboard(user.canViewDashboard ?? true);
    setFormCanViewLedger(user.canViewLedger ?? true);
    setFormCanViewPersons(user.canViewPersons ?? true);
    setFormCanViewReceipts(user.canViewReceipts ?? true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setConfirmDeleteId(null);
    setTab('edit');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanUsername = formUsername.trim();
    const cleanEmail = formEmail.trim();
    const cleanName = formName.trim();

    if (!cleanUsername && !cleanEmail) {
      setErrorMsg('حداقل یکی از موارد «نام کاربری و رمز عبور» یا «ایمیل گوگل» را وارد کنید.');
      return;
    }

    if (tab === 'add' && cleanUsername && !formPassword) {
      setErrorMsg('برای تعریف کاربر با نام کاربری، وارد کردن رمز عبور الزامی است.');
      return;
    }

    if (formPassword && formPassword.length < 6) {
      setErrorMsg('رمز عبور باید حداقل ۶ کاراکتر باشد.');
      return;
    }

    if (formPassword && !cleanUsername) {
      setErrorMsg('برای تنظیم رمز عبور، نام کاربری را نیز وارد کنید.');
      return;
    }

    if (
      formRole !== 'admin' &&
      !formCanViewDashboard &&
      !formCanViewLedger &&
      !formCanViewPersons &&
      !formCanViewReceipts
    ) {
      setErrorMsg('حداقل یکی از بخش‌های برنامه باید برای کاربر قابل مشاهده باشد.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        role: formRole,
        status: formStatus,
        canAdd: formCanAdd,
        canEdit: formCanEdit,
        canDelete: formCanDelete,
        canImport: formCanImport,
        canExport: formCanExport,
        canViewDashboard: formCanViewDashboard,
        canViewLedger: formCanViewLedger,
        canViewPersons: formCanViewPersons,
        canViewReceipts: formCanViewReceipts,
      };

      if (formPassword) {
        payload.password = formPassword;
      }

      if (tab === 'add') {
        const res = await apiFetch('/api/users', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setSuccessMsg(res.message || 'کاربر با موفقیت تعریف شد.');
        await fetchUsers();
        setTab('list');
      } else if (tab === 'edit' && editingUserId) {
        const res = await apiFetch(`/api/users/${editingUserId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setSuccessMsg(res.message || 'اطلاعات کاربر با موفقیت به‌روزرسانی شد.');
        await fetchUsers();
        setTab('list');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'خطا در ثبت تغییرات');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteUser = async (user: SystemUserDTO) => {
    if (user.id === currentUserId) {
      setErrorMsg('شما نمی‌توانید حساب کاربری مدیریت خود را حذف نمایید.');
      return;
    }

    try {
      await apiFetch(`/api/users/${user.id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setSuccessMsg(`کاربر «${user.name || user.username || user.email}» حذف گردید.`);
      await fetchUsers();
    } catch (err: any) {
      setErrorMsg(err.message || 'خطا در حذف کاربر');
    }
  };

  const handleToggleStatus = async (user: SystemUserDTO) => {
    if (user.id === currentUserId) {
      setErrorMsg('غیرفعال‌سازی حساب کاربری مدیر جاری مجاز نیست.');
      return;
    }
    const newStatus = user.status === 'active' ? 'disabled' : 'active';
    try {
      await apiFetch(`/api/users/${user.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: newStatus }),
      });
      setSuccessMsg(
        newStatus === 'active'
          ? `حساب کاربری «${user.name || user.username || user.email}» فعال شد.`
          : `حساب کاربری «${user.name || user.username || user.email}» مسدود گردید.`
      );
      await fetchUsers();
    } catch (err: any) {
      setErrorMsg(err.message || 'خطا در تغییر وضعیت کاربر');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-xs"
      dir="rtl"
    >
      <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-3xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[95dvh] sm:max-h-[92vh]">
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                مدیریت کاربران، رمز عبور و سطوح دسترسی
              </h3>
              <p className="hidden sm:block text-xs text-slate-500">
                تعریف نام کاربری و رمز عبور یا ایمیل‌های مجاز برای ورود، همراه با تعیین دقیق دسترسی‌ها
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 sm:p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab & Action Bar */}
        <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white text-xs shrink-0">
          <div className="grid grid-cols-2 sm:inline-flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl w-full sm:w-auto">
            <button
              type="button"
              onClick={() => {
                setTab('list');
                setErrorMsg(null);
              }}
              className={`px-3 py-2 sm:py-1.5 font-bold rounded-lg transition-colors cursor-pointer text-center ${
                tab === 'list'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              فهرست کاربران ({formatPersianCount(usersList.length)})
            </button>
            <button
              type="button"
              onClick={startAddUser}
              className={`px-3 py-2 sm:py-1.5 font-bold rounded-lg transition-colors inline-flex items-center justify-center gap-1 cursor-pointer ${
                tab === 'add'
                  ? 'bg-teal-700 text-white'
                  : 'text-teal-800 hover:bg-teal-50'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>تعریف کاربر جدید</span>
            </button>
          </div>

          <span className="text-[11px] text-slate-500 hidden sm:inline">
            ورود با ایمیل فقط برای ایمیل‌های ثبت‌شده در این لیست مجاز است
          </span>
        </div>

        {/* Messages */}
        {errorMsg && (
          <div className="mx-4 sm:mx-5 mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center gap-2 shrink-0">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="mx-4 sm:mx-5 mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2 shrink-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Modal Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1">
          {tab === 'list' ? (
            loading ? (
              <div className="py-12 text-center text-xs text-slate-500 space-y-2">
                <div className="w-7 h-7 border-2 border-teal-700 border-t-transparent rounded-full animate-spin mx-auto" />
                <p>در حال بارگذاری لیست کاربران...</p>
              </div>
            ) : usersList.length === 0 ? (
              <div className="py-12 text-center text-slate-500 text-xs">
                کاربری در سیستم یافت نشد.
              </div>
            ) : (
              <div className="space-y-3">
                {usersList.map((user) => {
                  const isCurrent = user.id === currentUserId;
                  const isAdmin = user.role === 'admin';
                  const isAccountant = user.role === 'accountant';
                  const isDisabled = user.status === 'disabled';
                  const isConfirmingDelete = confirmDeleteId === user.id;

                  return (
                    <div
                      key={user.id}
                      className={`p-4 rounded-xl border transition-colors ${
                        isDisabled
                          ? 'bg-slate-50/70 border-slate-200 opacity-75'
                          : isCurrent
                          ? 'bg-teal-50/35 border-teal-200'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        {/* User Identity */}
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                              isAdmin
                                ? 'bg-purple-100 text-purple-800'
                                : isAccountant
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {(user.name || user.username || user.email || 'U')
                              .slice(0, 1)
                              .toUpperCase()}
                          </div>

                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="font-bold text-slate-900 text-sm">
                                {user.name || user.username || 'بدون نام'}
                              </h4>
                              {isCurrent && (
                                <span className="text-[11px] font-bold text-teal-700">
                                  (شما)
                                </span>
                              )}
                              <span
                                className={`text-[11px] font-bold ${
                                  isAdmin
                                    ? 'text-purple-700'
                                    : isAccountant
                                    ? 'text-blue-700'
                                    : 'text-slate-600'
                                }`}
                              >
                                · {isAdmin ? 'مدیر ارشد' : isAccountant ? 'حسابدار' : 'فقط مشاهده'}
                              </span>
                              <span
                                className={`text-[11px] font-semibold ${
                                  isDisabled ? 'text-rose-600' : 'text-emerald-700'
                                }`}
                              >
                                · {isDisabled ? 'غیرفعال' : 'فعال'}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                              {user.username && (
                                <span
                                  dir="ltr"
                                  className="inline-flex items-center gap-1 font-medium text-slate-700"
                                >
                                  <User className="w-3 h-3 text-slate-400" />
                                  {user.username}
                                </span>
                              )}
                              {user.hasPassword && (
                                <span className="inline-flex items-center gap-1 text-teal-700 text-[11px] font-medium">
                                  <KeyRound className="w-3 h-3" />
                                  رمز عبور تنظیم شده
                                </span>
                              )}
                              {user.email && (
                                <span
                                  dir="ltr"
                                  className="inline-flex items-center gap-1 text-slate-500"
                                >
                                  <Mail className="w-3 h-3 text-slate-400" />
                                  {user.email}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center justify-end gap-1.5 shrink-0 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                          <button
                            type="button"
                            onClick={() => startEditUser(user)}
                            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-3 py-2 sm:px-2.5 sm:py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5 text-slate-600" />
                            <span>ویرایش دسترسی و رمز</span>
                          </button>

                          {!isCurrent && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleToggleStatus(user)}
                                title={isDisabled ? 'فعال‌سازی کاربر' : 'مسدود کردن موقت'}
                                className={`p-2 sm:p-1.5 rounded-lg border transition-colors cursor-pointer ${
                                  isDisabled
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                    : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                                }`}
                              >
                                {isDisabled ? (
                                  <UserCheck className="w-4 h-4" />
                                ) : (
                                  <UserX className="w-4 h-4" />
                                )}
                              </button>

                              {isConfirmingDelete ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteUser(user)}
                                    className="px-2.5 py-2 sm:px-2 sm:py-1 text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                                  >
                                    تایید حذف
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2.5 py-2 sm:px-2 sm:py-1 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                                  >
                                    لغو
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(user.id)}
                                  title="حذف کاربر"
                                  className="p-2 sm:p-1.5 text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-lg transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {/* Permissions & Sections Summary */}
                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                        <span className="font-semibold text-slate-400">عملیات مجاز:</span>
                        <span className={user.canAdd ? 'text-emerald-700 font-medium' : 'text-slate-400 line-through'}>
                          ثبت دستی
                        </span>
                        <span className={user.canEdit ? 'text-emerald-700 font-medium' : 'text-slate-400 line-through'}>
                          ویرایش
                        </span>
                        <span className={user.canDelete ? 'text-emerald-700 font-medium' : 'text-slate-400 line-through'}>
                          حذف
                        </span>
                        <span className={user.canImport ? 'text-emerald-700 font-medium' : 'text-slate-400 line-through'}>
                          درون‌ریزی
                        </span>
                        <span className={user.canExport ? 'text-emerald-700 font-medium' : 'text-slate-400 line-through'}>
                          خروجی
                        </span>

                        <span className="text-slate-300">|</span>
                        <span className="font-semibold text-slate-400">بخش‌ها:</span>
                        <span className={user.canViewDashboard ? 'text-teal-700 font-medium' : 'text-slate-400 line-through'}>
                          داشبورد
                        </span>
                        <span className={user.canViewLedger ? 'text-teal-700 font-medium' : 'text-slate-400 line-through'}>
                          دفتر کل
                        </span>
                        <span className={user.canViewPersons ? 'text-teal-700 font-medium' : 'text-slate-400 line-through'}>
                          اشخاص
                        </span>
                        <span className={user.canViewReceipts ? 'text-teal-700 font-medium' : 'text-slate-400 line-through'}>
                          دریافت‌ها
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            /* Add / Edit Form */
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 space-y-1">
                <h4 className="text-xs font-bold text-slate-900">
                  {tab === 'add' ? 'تعریف کاربر جدید و سطح دسترسی' : 'ویرایش مشخصات، رمز عبور و سطح دسترسی'}
                </h4>
                <p className="text-[11px] text-slate-500">
                  می‌توانید برای کاربر <strong>نام کاربری و رمز عبور</strong> تعریف کنید و یا <strong>ایمیل گوگل</strong> او را در لیست مجاز ثبت نمایید (یا هر دو روش را همزمان فعال کنید).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Display Name */}
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700">
                    نام و نام خانوادگی / عنوان سمت *
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="مثال: آقای محمدی (حسابدار)"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-600 focus:outline-none"
                  />
                </div>

                {/* Google Email (Optional) */}
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700">
                    ایمیل مجاز برای ورود با گوگل (اختیاری)
                  </label>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="example@gmail.com"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-600 focus:outline-none text-left"
                    dir="ltr"
                  />
                </div>

                {/* Username */}
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700">
                    نام کاربری (برای ورود مستقیم به برنامه)
                  </label>
                  <input
                    type="text"
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value)}
                    placeholder="مثال: ali_acc"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-600 focus:outline-none text-left"
                    dir="ltr"
                    autoComplete="off"
                  />
                </div>

                {/* Password */}
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700">
                    {tab === 'edit' && editingUserHasPassword
                      ? 'رمز عبور جدید (در صورت عدم تغییر خالی بگذارید)'
                      : 'رمز عبور ورود (حداقل ۶ کاراکتر)'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={formPassword}
                      onChange={(e) => setFormPassword(e.target.value)}
                      placeholder={
                        tab === 'edit' && editingUserHasPassword
                          ? '•••••• (بدون تغییر)'
                          : 'رمز عبور دلخواه...'
                      }
                      className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-teal-600 focus:outline-none text-left"
                      dir="ltr"
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      title={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Role Selection */}
              <div className="space-y-1.5 pt-1">
                <label className="block text-xs font-bold text-slate-700">
                  الگوی نقش و سطح دسترسی پایه *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleRoleChange('admin')}
                    className={`p-3 rounded-xl border text-right space-y-1 transition-all cursor-pointer ${
                      formRole === 'admin'
                        ? 'bg-purple-50 border-purple-500 ring-1 ring-purple-500'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-purple-900">
                        مدیر ارشد (Admin)
                      </span>
                      {formRole === 'admin' && <Check className="w-4 h-4 text-purple-700" />}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      دسترسی کامل به کلیه بخش‌ها، حذف و مدیریت کاربران
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRoleChange('accountant')}
                    className={`p-3 rounded-xl border text-right space-y-1 transition-all cursor-pointer ${
                      formRole === 'accountant'
                        ? 'bg-blue-50 border-blue-500 ring-1 ring-blue-500'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-blue-900">
                        حسابدار (Accountant)
                      </span>
                      {formRole === 'accountant' && <Check className="w-4 h-4 text-blue-700" />}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      ثبت، ویرایش، درون‌ریزی فایل و دریافت خروجی گزارش‌ها
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleRoleChange('viewer')}
                    className={`p-3 rounded-xl border text-right space-y-1 transition-all cursor-pointer ${
                      formRole === 'viewer'
                        ? 'bg-slate-100 border-slate-500 ring-1 ring-slate-500'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-slate-900">
                        فقط مشاهده (Viewer)
                      </span>
                      {formRole === 'viewer' && <Check className="w-4 h-4 text-slate-700" />}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      مشاهده و جستجو بدون امکان ثبت، ویرایش یا حذف داده
                    </p>
                  </button>
                </div>
              </div>

              {/* Granular Action Permissions */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <label className="block text-xs font-bold text-slate-700">
                    مجوزهای عملیاتی کاربر:
                  </label>
                  {formRole === 'admin' && (
                    <span className="text-[11px] text-purple-700 font-medium">
                      مدیر ارشد به‌طور خودکار دسترسی کامل دارد
                    </span>
                  )}
                </div>
                <div
                  className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs ${
                    formRole === 'admin' ? 'opacity-60' : ''
                  }`}
                >
                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formRole === 'admin' ? true : formCanAdd}
                      disabled={formRole === 'admin'}
                      onChange={(e) => setFormCanAdd(e.target.checked)}
                      className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500 disabled:cursor-not-allowed"
                    />
                    <span className="font-semibold text-slate-800">ثبت تراکنش جدید</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formRole === 'admin' ? true : formCanEdit}
                      disabled={formRole === 'admin'}
                      onChange={(e) => setFormCanEdit(e.target.checked)}
                      className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500 disabled:cursor-not-allowed"
                    />
                    <span className="font-semibold text-slate-800">ویرایش تراکنش و اشخاص</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formRole === 'admin' ? true : formCanDelete}
                      disabled={formRole === 'admin'}
                      onChange={(e) => setFormCanDelete(e.target.checked)}
                      className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500 disabled:cursor-not-allowed"
                    />
                    <span className="font-semibold text-slate-800">حذف ردیف تراکنش</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formRole === 'admin' ? true : formCanImport}
                      disabled={formRole === 'admin'}
                      onChange={(e) => setFormCanImport(e.target.checked)}
                      className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500 disabled:cursor-not-allowed"
                    />
                    <span className="font-semibold text-slate-800">درون‌ریزی اکسل/CSV</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formRole === 'admin' ? true : formCanExport}
                      disabled={formRole === 'admin'}
                      onChange={(e) => setFormCanExport(e.target.checked)}
                      className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500 disabled:cursor-not-allowed"
                    />
                    <span className="font-semibold text-slate-800">خروجی و پشتیبان‌گیری</span>
                  </label>
                </div>
              </div>

              {/* Granular Section Visibility Permissions */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-700">
                  بخش‌های مجاز برای نمایش در برنامه:
                </label>
                <div
                  className={`grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-4 gap-2 text-xs ${
                    formRole === 'admin' ? 'opacity-60' : ''
                  }`}
                >
                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formRole === 'admin' ? true : formCanViewDashboard}
                      disabled={formRole === 'admin'}
                      onChange={(e) => setFormCanViewDashboard(e.target.checked)}
                      className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500 disabled:cursor-not-allowed"
                    />
                    <span className="font-semibold text-slate-800">داشبورد مالی</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formRole === 'admin' ? true : formCanViewLedger}
                      disabled={formRole === 'admin'}
                      onChange={(e) => setFormCanViewLedger(e.target.checked)}
                      className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500 disabled:cursor-not-allowed"
                    />
                    <span className="font-semibold text-slate-800">دفتر تراکنش‌ها</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formRole === 'admin' ? true : formCanViewPersons}
                      disabled={formRole === 'admin'}
                      onChange={(e) => setFormCanViewPersons(e.target.checked)}
                      className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500 disabled:cursor-not-allowed"
                    />
                    <span className="font-semibold text-slate-800">گزارش اشخاص</span>
                  </label>

                  <label className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formRole === 'admin' ? true : formCanViewReceipts}
                      disabled={formRole === 'admin'}
                      onChange={(e) => setFormCanViewReceipts(e.target.checked)}
                      className="w-4 h-4 text-teal-600 rounded focus:ring-teal-500 disabled:cursor-not-allowed"
                    />
                    <span className="font-semibold text-slate-800">دریافت‌های نقد و چک</span>
                  </label>
                </div>
              </div>

              {/* Status Radio */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <label className="block text-xs font-bold text-slate-700">وضعیت حساب کاربری:</label>
                <div className="flex items-center gap-4 text-xs">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="status"
                      checked={formStatus === 'active'}
                      onChange={() => setFormStatus('active')}
                      className="text-teal-600"
                    />
                    <span className="text-emerald-700 font-semibold">فعال (مجاز به ورود)</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="status"
                      checked={formStatus === 'disabled'}
                      onChange={() => setFormStatus('disabled')}
                      className="text-rose-600"
                    />
                    <span className="text-rose-700 font-semibold">مسدود / غیرفعال</span>
                  </label>
                </div>
              </div>

              {/* Buttons */}
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 sm:gap-2.5 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setTab('list')}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 sm:bg-transparent hover:bg-slate-200 sm:hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  انصراف و بازگشت
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {submitting
                      ? 'در حال ذخیره...'
                      : tab === 'add'
                      ? 'ثبت و تایید کاربر'
                      : 'ذخیره تغییرات'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
