import { db } from './index.ts';
import { users, transactions, personProfiles, UserRecord } from './schema.ts';
import { eq, asc, ilike, and } from 'drizzle-orm';
import {
  hashPassword,
  verifyPassword,
  getPasswordSignature,
} from '../lib/local-auth.ts';

const VALID_ROLES = new Set(['admin', 'accountant', 'viewer'] as const);
const VALID_STATUSES = new Set(['active', 'disabled'] as const);
const MIN_PASSWORD_LENGTH = 6;

function getPrimaryAdminEmail(): string {
  const fromEnv = (process.env.PRIMARY_ADMIN_EMAIL || '').trim().toLowerCase();
  if (fromEnv) return fromEnv;
  // Preserve default AI Studio dev workspace admin while requiring explicit env var in production
  if (process.env.NODE_ENV !== 'production') {
    return 'manamalat@gmail.com';
  }
  return '';
}

export class AuthForbiddenError extends Error {
  statusCode = 403;
  constructor(message: string) {
    super(message);
    this.name = 'AuthForbiddenError';
  }
}

export class AuthUnauthorizedError extends Error {
  statusCode = 401;
  constructor(message: string) {
    super(message);
    this.name = 'AuthUnauthorizedError';
  }
}

export class ValidationError extends Error {
  statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends Error {
  statusCode = 404;
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export interface SafeUserDTO {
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
  createdAt: Date | null;
}

export function serializeSafeUser(user: UserRecord): SafeUserDTO {
  const isAdmin = user.role === 'admin';
  return {
    id: user.id,
    uid: user.uid,
    username: user.username || null,
    hasPassword: Boolean(user.passwordHash),
    email: user.email || null,
    name: user.name,
    role: (user.role as 'admin' | 'accountant' | 'viewer') || 'accountant',
    status: (user.status as 'active' | 'disabled') || 'active',
    canAdd: isAdmin || Boolean(user.canAdd),
    canEdit: isAdmin || Boolean(user.canEdit),
    canDelete: isAdmin || Boolean(user.canDelete),
    canImport: isAdmin || Boolean(user.canImport),
    canExport: isAdmin || Boolean(user.canExport),
    canViewDashboard: isAdmin || Boolean(user.canViewDashboard ?? 1),
    canViewLedger: isAdmin || Boolean(user.canViewLedger ?? 1),
    canViewPersons: isAdmin || Boolean(user.canViewPersons ?? 1),
    canViewReceipts: isAdmin || Boolean(user.canViewReceipts ?? 1),
    createdById: user.createdById,
    createdAt: user.createdAt,
  };
}

/**
 * Resolves the primary organization / workspace owner ID for audit attribution.
 * All authorized organization users share the single organization ledger.
 */
export function resolveWorkspaceOwnerId(user: UserRecord): number {
  if (user.createdById) {
    return user.createdById;
  }
  return user.id;
}

/**
 * Resolves a Google-authenticated user strictly against the admin-defined allowlist.
 * - Rejects unverified Google emails.
 * - Pre-defined users matched by normalized email are allowed (unless disabled) and linked to Firebase UID.
 * - Unregistered Google emails are REJECTED (403) unless the system has zero users yet or matches PRIMARY_ADMIN_EMAIL.
 */
export async function resolveGoogleUserStrict(
  uid: string,
  email: string,
  emailVerified?: boolean
): Promise<UserRecord> {
  const normalizedEmail = (email || '').trim().toLowerCase();
  if (!normalizedEmail) {
    throw new AuthForbiddenError('آدرس ایمیل در حساب گوگل یافت نشد.');
  }
  if (emailVerified === false) {
    throw new AuthForbiddenError('ایمیل حساب گوگل شما تأیید (Verify) نشده است.');
  }

  const primaryAdminEmail = getPrimaryAdminEmail();

  const existing = await db
    .select()
    .from(users)
    .where(ilike(users.email, normalizedEmail))
    .limit(1);

  if (existing.length > 0) {
    const user = existing[0];
    if (user.status === 'disabled') {
      throw new AuthForbiddenError('حساب کاربری شما توسط مدیر سیستم غیرفعال شده است.');
    }

    const isPrimaryAdmin =
      user.id === 1 ||
      (Boolean(primaryAdminEmail) && normalizedEmail === primaryAdminEmail) ||
      user.role === 'admin';

    const updates: Partial<UserRecord> = {};
    if (user.uid !== uid) {
      updates.uid = uid;
    }
    if (isPrimaryAdmin && user.role !== 'admin') {
      updates.role = 'admin';
      updates.canAdd = 1;
      updates.canEdit = 1;
      updates.canDelete = 1;
      updates.canImport = 1;
      updates.canExport = 1;
      updates.canViewDashboard = 1;
      updates.canViewLedger = 1;
      updates.canViewPersons = 1;
      updates.canViewReceipts = 1;
    }

    if (Object.keys(updates).length > 0) {
      const updated = await db
        .update(users)
        .set(updates)
        .where(eq(users.id, user.id))
        .returning();
      return updated[0];
    }

    return user;
  }

  // Bootstrap check: ONLY allow auto-creating the first user / configured PRIMARY_ADMIN_EMAIL
  const existingUsers = await db.select({ id: users.id }).from(users).limit(1);
  const canBootstrap =
    existingUsers.length === 0 ||
    (Boolean(primaryAdminEmail) && normalizedEmail === primaryAdminEmail);

  if (!canBootstrap) {
    throw new AuthForbiddenError(
      `دسترسی امکان‌پذیر نیست: ایمیل «${normalizedEmail}» توسط مدیر سیستم تعریف نشده است. برای ورود با ایمیل، ابتدا باید مدیر ایمیل شما را در سامانه ثبت کند.`
    );
  }

  const newUser = await db
    .insert(users)
    .values({
      uid,
      email: normalizedEmail,
      name: 'مدیر ارشد سیستم',
      role: 'admin',
      status: 'active',
      canAdd: 1,
      canEdit: 1,
      canDelete: 1,
      canImport: 1,
      canExport: 1,
      canViewDashboard: 1,
      canViewLedger: 1,
      canViewPersons: 1,
      canViewReceipts: 1,
    })
    .returning();

  return newUser[0];
}

/**
 * Resolves a user authenticated with a local username/password session token.
 */
export async function resolveLocalSessionUser(
  userId: number,
  pwSig: string
): Promise<UserRecord> {
  const found = await db
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (found.length === 0) {
    throw new AuthUnauthorizedError('حساب کاربری یافت نشد. لطفاً مجدداً وارد شوید.');
  }

  const user = found[0];
  if (user.status === 'disabled') {
    throw new AuthForbiddenError('حساب کاربری شما توسط مدیر سیستم غیرفعال شده است.');
  }

  if (!user.passwordHash || getPasswordSignature(user.passwordHash) !== pwSig) {
    throw new AuthUnauthorizedError('اطلاعات ورود تغییر کرده است. لطفاً مجدداً وارد شوید.');
  }

  return user;
}

/**
 * Authenticates a user using their admin-defined username (or email) and password.
 */
export async function authenticateWithCredentials(
  identifier: string,
  password: string
): Promise<UserRecord> {
  const cleanId = (identifier || '').trim();
  const cleanPassword = password || '';

  if (!cleanId || !cleanPassword) {
    throw new AuthUnauthorizedError('لطفاً نام کاربری و رمز عبور را وارد نمایید.');
  }

  let found = await db
    .select()
    .from(users)
    .where(ilike(users.username, cleanId))
    .limit(1);

  if (found.length === 0 && cleanId.includes('@')) {
    found = await db
      .select()
      .from(users)
      .where(ilike(users.email, cleanId.toLowerCase()))
      .limit(1);
  }

  if (found.length === 0) {
    throw new AuthUnauthorizedError('نام کاربری یا رمز عبور نادرست است.');
  }

  const user = found[0];
  const isPasswordValid =
    Boolean(user.passwordHash) && (await verifyPassword(cleanPassword, user.passwordHash!));
  if (!isPasswordValid) {
    throw new AuthUnauthorizedError('نام کاربری یا رمز عبور نادرست است.');
  }

  if (user.status === 'disabled') {
    throw new AuthForbiddenError('حساب کاربری شما توسط مدیر سیستم غیرفعال شده است.');
  }

  return user;
}

/**
 * Returns all registered/defined users in the system (without password hashes).
 */
export async function getAllUsers(): Promise<SafeUserDTO[]> {
  try {
    const rows = await db.select().from(users).orderBy(asc(users.id));
    return rows.map(serializeSafeUser);
  } catch (error) {
    console.error('Database query failed in getAllUsers:', error);
    throw new Error('خطا در دریافت لیست کاربران.', { cause: error });
  }
}

export interface AdminUserPayload {
  username?: string;
  password?: string;
  email?: string;
  name?: string;
  role: 'admin' | 'accountant' | 'viewer';
  status?: 'active' | 'disabled';
  canAdd?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canImport?: boolean;
  canExport?: boolean;
  canViewDashboard?: boolean;
  canViewLedger?: boolean;
  canViewPersons?: boolean;
  canViewReceipts?: boolean;
}

/**
 * Allows an admin to define a new user with username/password and/or pre-authorized email, role, and permissions.
 */
export async function createUserByAdmin(
  adminUser: UserRecord,
  payload: AdminUserPayload
): Promise<SafeUserDTO> {
  if (adminUser.role !== 'admin') {
    throw new AuthForbiddenError('تنها مدیر سیستم اجازه تعریف کاربران جدید را دارد.');
  }

  if (!VALID_ROLES.has(payload.role)) {
    throw new ValidationError('نقش کاربری انتخاب‌شده معتبر نیست.');
  }
  const resolvedStatus = payload.status || 'active';
  if (!VALID_STATUSES.has(resolvedStatus)) {
    throw new ValidationError('وضعیت کاربر معتبر نیست.');
  }

  const cleanUsername = (payload.username || '').trim();
  const cleanEmail = (payload.email || '').trim().toLowerCase();
  const cleanPassword = payload.password || '';

  if (!cleanUsername && !cleanEmail) {
    throw new ValidationError('حداقل یکی از موارد «نام کاربری و رمز عبور» یا «ایمیل» باید وارد شود.');
  }

  if (cleanUsername && !cleanPassword) {
    throw new ValidationError('برای کاربری که با نام کاربری وارد می‌شود، تعیین رمز عبور الزامی است.');
  }

  if (cleanPassword && !cleanUsername) {
    throw new ValidationError('برای تعیین رمز عبور، وارد کردن نام کاربری الزامی است.');
  }

  if (cleanPassword && cleanPassword.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError('رمز عبور باید حداقل ۶ کاراکتر باشد.');
  }

  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new ValidationError('فرمت ایمیل واردشده معتبر نیست.');
  }

  if (cleanUsername) {
    const existingByUsername = await db
      .select({ id: users.id })
      .from(users)
      .where(ilike(users.username, cleanUsername))
      .limit(1);

    if (existingByUsername.length > 0) {
      throw new ValidationError(`نام کاربری «${cleanUsername}» قبلاً در سیستم ثبت شده است.`);
    }
  }

  if (cleanEmail) {
    const existingByEmail = await db
      .select({ id: users.id })
      .from(users)
      .where(ilike(users.email, cleanEmail))
      .limit(1);

    if (existingByEmail.length > 0) {
      throw new ValidationError(`کاربری با ایمیل «${cleanEmail}» قبلاً در سیستم تعریف شده است.`);
    }
  }

  const isViewer = payload.role === 'viewer';
  const isAdmin = payload.role === 'admin';

  const canAdd = isAdmin ? 1 : payload.canAdd !== undefined ? (payload.canAdd ? 1 : 0) : isViewer ? 0 : 1;
  const canEdit = isAdmin ? 1 : payload.canEdit !== undefined ? (payload.canEdit ? 1 : 0) : isViewer ? 0 : 1;
  const canDelete = isAdmin ? 1 : payload.canDelete !== undefined ? (payload.canDelete ? 1 : 0) : 0;
  const canImport = isAdmin ? 1 : payload.canImport !== undefined ? (payload.canImport ? 1 : 0) : isViewer ? 0 : 1;
  const canExport = isAdmin ? 1 : payload.canExport !== undefined ? (payload.canExport ? 1 : 0) : 1;

  const canViewDashboard = isAdmin
    ? 1
    : payload.canViewDashboard !== undefined
    ? payload.canViewDashboard
      ? 1
      : 0
    : 1;
  const canViewLedger = isAdmin
    ? 1
    : payload.canViewLedger !== undefined
    ? payload.canViewLedger
      ? 1
      : 0
    : 1;
  const canViewPersons = isAdmin
    ? 1
    : payload.canViewPersons !== undefined
    ? payload.canViewPersons
      ? 1
      : 0
    : 1;
  const canViewReceipts = isAdmin
    ? 1
    : payload.canViewReceipts !== undefined
    ? payload.canViewReceipts
      ? 1
      : 0
    : 1;

  const hashedPassword = cleanPassword ? await hashPassword(cleanPassword) : null;

  const result = await db
    .insert(users)
    .values({
      username: cleanUsername || null,
      passwordHash: hashedPassword,
      email: cleanEmail || null,
      name: (payload.name || '').trim() || cleanUsername || cleanEmail || 'کاربر جدید',
      role: payload.role,
      status: resolvedStatus,
      canAdd,
      canEdit,
      canDelete,
      canImport,
      canExport,
      canViewDashboard,
      canViewLedger,
      canViewPersons,
      canViewReceipts,
      createdById: resolveWorkspaceOwnerId(adminUser),
    })
    .returning();

  return serializeSafeUser(result[0]);
}

/**
 * Updates an existing user's credentials, email, role, permissions, status or name.
 */
export async function updateUserByAdmin(
  adminUser: UserRecord,
  targetUserId: number,
  updates: Partial<AdminUserPayload>
): Promise<SafeUserDTO> {
  if (adminUser.role !== 'admin') {
    throw new AuthForbiddenError('تنها مدیر سیستم اجازه ویرایش دسترسی‌های کاربران را دارد.');
  }

  if (updates.role !== undefined && !VALID_ROLES.has(updates.role)) {
    throw new ValidationError('نقش کاربری انتخاب‌شده معتبر نیست.');
  }
  if (updates.status !== undefined && !VALID_STATUSES.has(updates.status)) {
    throw new ValidationError('وضعیت کاربر معتبر نیست.');
  }

  const target = await db
    .select()
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);

  if (target.length === 0) {
    throw new NotFoundError('کاربر مورد نظر یافت نشد.');
  }

  const existingUser = target[0];

  if (existingUser.id === adminUser.id) {
    if (updates.role && updates.role !== 'admin') {
      throw new ValidationError('شما نمی‌توانید نقش مدیریت خود را تغییر دهید.');
    }
    if (updates.status && updates.status !== 'active') {
      throw new ValidationError('شما نمی‌توانید حساب کاربری مدیریت خود را غیرفعال نمایید.');
    }
  }

  const patch: Record<string, unknown> = {};

  if (updates.name !== undefined) {
    patch.name = updates.name.trim();
  }

  let nextUsername = existingUser.username;
  if (updates.username !== undefined) {
    const cleanUsername = updates.username.trim();
    if (cleanUsername) {
      const dup = await db
        .select({ id: users.id })
        .from(users)
        .where(ilike(users.username, cleanUsername))
        .limit(1);
      if (dup.length > 0 && dup[0].id !== targetUserId) {
        throw new ValidationError(`نام کاربری «${cleanUsername}» توسط کاربر دیگری استفاده شده است.`);
      }
      patch.username = cleanUsername;
      nextUsername = cleanUsername;
    } else {
      patch.username = null;
      nextUsername = null;
    }
  }

  let nextEmail = existingUser.email;
  if (updates.email !== undefined) {
    const cleanEmail = updates.email.trim().toLowerCase();
    if (cleanEmail) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw new ValidationError('فرمت ایمیل واردشده معتبر نیست.');
      }
      const dup = await db
        .select({ id: users.id })
        .from(users)
        .where(ilike(users.email, cleanEmail))
        .limit(1);
      if (dup.length > 0 && dup[0].id !== targetUserId) {
        throw new ValidationError(`ایمیل «${cleanEmail}» قبلاً برای کاربر دیگری ثبت شده است.`);
      }
      patch.email = cleanEmail;
      nextEmail = cleanEmail;
    } else {
      patch.email = null;
      nextEmail = null;
    }
  }

  let hasNextPassword = Boolean(existingUser.passwordHash);
  if (updates.password !== undefined && updates.password !== '') {
    if (updates.password.length < MIN_PASSWORD_LENGTH) {
      throw new ValidationError('رمز عبور جدید باید حداقل ۶ کاراکتر باشد.');
    }
    patch.passwordHash = await hashPassword(updates.password);
    hasNextPassword = true;
  }

  if (nextUsername && !hasNextPassword) {
    throw new ValidationError('برای کاربر دارای نام کاربری، تعیین رمز عبور الزامی است.');
  }

  if (!nextEmail && (!nextUsername || !hasNextPassword)) {
    throw new ValidationError('کاربر باید حداقل دارای ایمیل گوگل یا نام کاربری و رمز عبور باشد.');
  }

  if (updates.role !== undefined) patch.role = updates.role;
  if (updates.status !== undefined) patch.status = updates.status;
  if (updates.canAdd !== undefined) patch.canAdd = updates.canAdd ? 1 : 0;
  if (updates.canEdit !== undefined) patch.canEdit = updates.canEdit ? 1 : 0;
  if (updates.canDelete !== undefined) patch.canDelete = updates.canDelete ? 1 : 0;
  if (updates.canImport !== undefined) patch.canImport = updates.canImport ? 1 : 0;
  if (updates.canExport !== undefined) patch.canExport = updates.canExport ? 1 : 0;
  if (updates.canViewDashboard !== undefined) {
    patch.canViewDashboard = updates.canViewDashboard ? 1 : 0;
  }
  if (updates.canViewLedger !== undefined) {
    patch.canViewLedger = updates.canViewLedger ? 1 : 0;
  }
  if (updates.canViewPersons !== undefined) {
    patch.canViewPersons = updates.canViewPersons ? 1 : 0;
  }
  if (updates.canViewReceipts !== undefined) {
    patch.canViewReceipts = updates.canViewReceipts ? 1 : 0;
  }

  const updated = await db
    .update(users)
    .set(patch)
    .where(eq(users.id, targetUserId))
    .returning();

  return serializeSafeUser(updated[0]);
}

/**
 * Deletes a user from the system safely without losing any financial transactions or person profiles.
 * Reassigns ownership to the acting admin inside a DB transaction and prevents deleting the last active admin.
 */
export async function deleteUserByAdmin(
  adminUser: UserRecord,
  targetUserId: number
): Promise<boolean> {
  if (adminUser.role !== 'admin') {
    throw new AuthForbiddenError('تنها مدیر سیستم اجازه حذف کاربران را دارد.');
  }

  if (targetUserId === adminUser.id) {
    throw new ValidationError('حذف حساب کاربری مدیر جاری مجاز نیست.');
  }

  return await db.transaction(async (tx) => {
    const target = await tx
      .select()
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);

    if (target.length === 0) {
      throw new NotFoundError('کاربر مورد نظر یافت نشد.');
    }

    if (target[0].role === 'admin' && target[0].status === 'active') {
      const activeAdmins = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'admin'), eq(users.status, 'active')));
      if (activeAdmins.length <= 1) {
        throw new ValidationError('حذف آخرین مدیر فعال سیستم مجاز نیست.');
      }
    }

    // Reassign any records created under this user to the acting admin before deletion
    await tx
      .update(transactions)
      .set({ userId: adminUser.id })
      .where(eq(transactions.userId, targetUserId));
    await tx
      .update(personProfiles)
      .set({ userId: adminUser.id })
      .where(eq(personProfiles.userId, targetUserId));

    const deleted = await tx
      .delete(users)
      .where(eq(users.id, targetUserId))
      .returning({ id: users.id });

    return deleted.length > 0;
  });
}
