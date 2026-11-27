import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import * as dotenv from 'dotenv';
import { requireAuth, AuthRequest } from './src/middleware/auth.ts';
import {
  AuthForbiddenError,
  AuthUnauthorizedError,
  ValidationError,
  NotFoundError,
  authenticateWithCredentials,
  resolveGoogleUserStrict,
  resolveLocalSessionUser,
  serializeSafeUser,
  getAllUsers,
  createUserByAdmin,
  updateUserByAdmin,
  deleteUserByAdmin,
  resolveWorkspaceOwnerId,
} from './src/db/users.ts';
import {
  signLocalSessionToken,
  getPasswordSignature,
  validateSessionConfig,
  LOCAL_SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
} from './src/lib/local-auth.ts';
import {
  getUserTransactions,
  createSingleTransaction,
  batchImportTransactions,
  updateTransactionById,
  deleteTransactionById,
  deleteTransactionsByIds,
  clearAllUserTransactions,
} from './src/db/transactions.ts';
import { normalizeRawRow } from './src/lib/financial-processing.ts';
import {
  getUserPersonProfiles,
  upsertPersonProfile,
} from './src/db/person-profiles.ts';
import { ensureDatabaseSchema, seedInitialAdminIfNeeded } from './src/db/init.ts';
import { closePool } from './src/db/index.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Sliding-window in-memory rate limiter for login brute-force protection
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 12;
const loginAttemptsMap = new Map<string, number[]>();

function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - LOGIN_WINDOW_MS;
  const existing = (loginAttemptsMap.get(key) || []).filter((ts) => ts > cutoff);

  if (existing.length >= LOGIN_MAX_ATTEMPTS) {
    const oldest = existing[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + LOGIN_WINDOW_MS - now) / 1000));
    loginAttemptsMap.set(key, existing);
    return { allowed: false, retryAfterSec };
  }

  existing.push(now);
  loginAttemptsMap.set(key, existing);

  // Periodic cleanup to prevent unbounded memory growth
  if (loginAttemptsMap.size > 5000) {
    for (const [k, timestamps] of loginAttemptsMap.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) loginAttemptsMap.delete(k);
      else loginAttemptsMap.set(k, fresh);
    }
  }

  return { allowed: true, retryAfterSec: 0 };
}

function clearLoginRateLimit(key: string): void {
  loginAttemptsMap.delete(key);
}

function sendRouteError(res: express.Response, error: any, fallbackMessage: string) {
  const isKnownAppError =
    error instanceof AuthForbiddenError ||
    error instanceof AuthUnauthorizedError ||
    error instanceof ValidationError ||
    error instanceof NotFoundError ||
    typeof error?.statusCode === 'number';

  const status =
    typeof error?.statusCode === 'number'
      ? error.statusCode
      : error instanceof AuthForbiddenError
      ? 403
      : error instanceof AuthUnauthorizedError
      ? 401
      : error instanceof NotFoundError
      ? 404
      : error instanceof ValidationError
      ? 400
      : 500;

  const message =
    isKnownAppError || !IS_PRODUCTION
      ? error?.message || fallbackMessage
      : fallbackMessage;

  res.status(status).json({ error: message });
}

function buildSessionCookieHeader(token: string, maxAgeSec: number, isSecure: boolean): string {
  const parts = [
    `${LOCAL_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isSecure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

let activeServer: ReturnType<express.Express['listen']> | null = null;
let isShuttingDown = false;

async function gracefulShutdown(signal: string, exitCode = 0) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`Received ${signal}. Starting graceful shutdown...`);

  const forceTimer = setTimeout(() => {
    console.error('Forced shutdown after timeout.');
    process.exit(exitCode || 1);
  }, 10000);
  forceTimer.unref();

  try {
    if (activeServer) {
      await new Promise<void>((resolve) => {
        activeServer!.close(() => resolve());
      });
    }
    await closePool();
    console.log('HTTP server and database pool closed cleanly.');
  } catch (err) {
    console.error('Error during graceful shutdown:', err);
  } finally {
    process.exit(exitCode);
  }
}

async function startServer() {
  validateSessionConfig();
  await ensureDatabaseSchema();
  await seedInitialAdminIfNeeded();

  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
    })
  );
  app.use(compression());
  app.use(express.json({ limit: '25mb' }));

  // Health check endpoints for container and control-plane probes
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  async function resolveDbUser(req: AuthRequest) {
    if (req.localSession) {
      return await resolveLocalSessionUser(
        req.localSession.userId,
        req.localSession.pwSig
      );
    }
    if (req.user && req.user.uid) {
      return await resolveGoogleUserStrict(
        req.user.uid,
        req.user.email || '',
        req.user.email_verified
      );
    }
    throw new AuthUnauthorizedError('کاربر احراز هویت نشده است.');
  }

  // POST /api/auth/login — Authenticate with admin-defined username (or email) & password
  app.post('/api/auth/login', async (req, res) => {
    try {
      const identifier = String(req.body?.identifier ?? req.body?.username ?? '');
      const password = String(req.body?.password ?? '');
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      const rateKey = `${clientIp}:${identifier.trim().toLowerCase()}`;

      const limitResult = checkLoginRateLimit(rateKey);
      if (!limitResult.allowed) {
        res.setHeader('Retry-After', String(limitResult.retryAfterSec));
        res.status(429).json({
          error: `تعداد تلاش‌های ناموفق ورود بیش از حد مجاز است. لطفاً ${Math.ceil(
            limitResult.retryAfterSec / 60
          )} دقیقه دیگر مجدداً تلاش کنید.`,
        });
        return;
      }

      const dbUser = await authenticateWithCredentials(identifier, password);
      clearLoginRateLimit(rateKey);

      const token = signLocalSessionToken({
        userId: dbUser.id,
        username: dbUser.username || dbUser.email || String(dbUser.id),
        pwSig: getPasswordSignature(dbUser.passwordHash),
      });

      const isSecureReq =
        IS_PRODUCTION &&
        (req.secure || req.headers['x-forwarded-proto'] === 'https');
      res.setHeader(
        'Set-Cookie',
        buildSessionCookieHeader(token, Math.floor(SESSION_TTL_MS / 1000), isSecureReq)
      );

      res.json({
        token,
        user: serializeSafeUser(dbUser),
      });
    } catch (error: any) {
      sendRouteError(res, error, 'خطا در ورود به حساب کاربری');
    }
  });

  // POST /api/auth/logout — Clear HttpOnly session cookie
  app.post('/api/auth/logout', (req, res) => {
    const isSecureReq =
      IS_PRODUCTION &&
      (req.secure || req.headers['x-forwarded-proto'] === 'https');
    res.setHeader('Set-Cookie', buildSessionCookieHeader('', 0, isSecureReq));
    res.json({ ok: true });
  });

  // GET /api/me — Returns authenticated user profile, role and permissions
  app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await resolveDbUser(req);
      res.json({
        user: serializeSafeUser(dbUser),
      });
    } catch (error: any) {
      if (!(error instanceof AuthForbiddenError) && !(error instanceof AuthUnauthorizedError)) {
        console.error('Error in GET /api/me:', error);
      }
      sendRouteError(res, error, 'خطا در احراز مشخصات کاربر');
    }
  });

  // GET /api/users — List all system users (Admin only)
  app.get('/api/users', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await resolveDbUser(req);
      if (dbUser.role !== 'admin') {
        res.status(403).json({ error: 'دسترسی غیرمجاز: تنها مدیر سیستم مجاز به مشاهده کاربران است.' });
        return;
      }
      const allUsers = await getAllUsers();
      res.json({ users: allUsers });
    } catch (error: any) {
      console.error('Error in GET /api/users:', error);
      sendRouteError(res, error, 'خطا در دریافت لیست کاربران');
    }
  });

  // POST /api/users — Define a new user with credentials/email, role & permissions (Admin only)
  app.post('/api/users', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await resolveDbUser(req);
      if (dbUser.role !== 'admin') {
        res.status(403).json({ error: 'تنها مدیر سیستم اجازه تعریف کاربران جدید را دارد.' });
        return;
      }

      const {
        username,
        password,
        email,
        name,
        role,
        canAdd,
        canEdit,
        canDelete,
        canImport,
        canExport,
        canViewDashboard,
        canViewLedger,
        canViewPersons,
        canViewReceipts,
        status,
      } = req.body || {};

      const newUser = await createUserByAdmin(dbUser, {
        username,
        password,
        email,
        name,
        role: role || 'accountant',
        canAdd,
        canEdit,
        canDelete,
        canImport,
        canExport,
        canViewDashboard,
        canViewLedger,
        canViewPersons,
        canViewReceipts,
        status: status || 'active',
      });

      res.status(201).json({
        message: `کاربر «${newUser.name || newUser.username || newUser.email}» با موفقیت تعریف شد.`,
        user: newUser,
      });
    } catch (error: any) {
      console.error('Error in POST /api/users:', error);
      sendRouteError(res, error, 'خطا در ثبت کاربر جدید');
    }
  });

  // PUT /api/users/:id — Update credentials, role and permissions of an existing user (Admin only)
  app.put('/api/users/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await resolveDbUser(req);
      if (dbUser.role !== 'admin') {
        res.status(403).json({ error: 'تنها مدیر سیستم اجازه تغییر سطوح دسترسی را دارد.' });
        return;
      }

      const targetId = Number(req.params.id);
      if (!targetId || Number.isNaN(targetId)) {
        res.status(400).json({ error: 'شناسه کاربر نامعتبر است.' });
        return;
      }

      const updated = await updateUserByAdmin(dbUser, targetId, req.body || {});
      res.json({
        message: 'اطلاعات و سطح دسترسی کاربر با موفقیت به‌روزرسانی شد.',
        user: updated,
      });
    } catch (error: any) {
      console.error('Error in PUT /api/users/:id:', error);
      sendRouteError(res, error, 'خطا در ویرایش دسترسی کاربر');
    }
  });

  // DELETE /api/users/:id — Delete a user from system (Admin only)
  app.delete('/api/users/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await resolveDbUser(req);
      if (dbUser.role !== 'admin') {
        res.status(403).json({ error: 'تنها مدیر سیستم اجازه حذف کاربر را دارد.' });
        return;
      }

      const targetId = Number(req.params.id);
      if (!targetId || Number.isNaN(targetId)) {
        res.status(400).json({ error: 'شناسه کاربر نامعتبر است.' });
        return;
      }

      await deleteUserByAdmin(dbUser, targetId);
      res.json({ message: 'کاربر مورد نظر با موفقیت حذف گردید.' });
    } catch (error: any) {
      console.error('Error in DELETE /api/users/:id:', error);
      sendRouteError(res, error, 'خطا در حذف کاربر');
    }
  });

  // GET /api/transactions — Fetch all transactions (requires at least one view permission)
  app.get('/api/transactions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await resolveDbUser(req);
      if (dbUser.status === 'disabled') {
        res.status(403).json({ error: 'حساب کاربری شما توسط مدیر سیستم غیرفعال شده است.' });
        return;
      }

      const canReadTransactions =
        dbUser.role === 'admin' ||
        Boolean(dbUser.canViewDashboard) ||
        Boolean(dbUser.canViewLedger) ||
        Boolean(dbUser.canViewPersons) ||
        Boolean(dbUser.canViewReceipts);

      if (!canReadTransactions) {
        res.status(403).json({ error: 'شما مجوز مشاهده بخش‌های مالی و تراکنش‌ها را ندارید.' });
        return;
      }

      const ledgerUserId = resolveWorkspaceOwnerId(dbUser);
      const records = await getUserTransactions(ledgerUserId);
      res.json({ transactions: records });
    } catch (error: any) {
      if (!(error instanceof AuthForbiddenError) && !(error instanceof AuthUnauthorizedError)) {
        console.error('Error in GET /api/transactions:', error);
      }
      sendRouteError(res, error, 'خطا در بارگذاری اطلاعات تراکنش‌ها');
    }
  });

  // POST /api/transactions — Manual entry of a single transaction (permission: canAdd)
  app.post('/api/transactions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await resolveDbUser(req);
      if (dbUser.status === 'disabled') {
        res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است.' });
        return;
      }
      if (dbUser.role !== 'admin' && !dbUser.canAdd) {
        res.status(403).json({ error: 'شما دسترسی لازم برای ثبت تراکنش جدید را ندارید.' });
        return;
      }

      const ledgerUserId = resolveWorkspaceOwnerId(dbUser);
      const payload = normalizeRawRow(req.body || {}, 1);

      const result = await createSingleTransaction(ledgerUserId, payload);
      if (!result.created) {
        res.status(409).json({
          error:
            'این تراکنش تکراری است! رکوردی با همین [ردیف، تاریخ، نوع تراکنش، مبلغ، شخص/محل، توضیحات] قبلاً در سامانه ثبت شده است.',
          duplicate: true,
        });
        return;
      }

      res.status(201).json({
        message: 'تراکنش با موفقیت ثبت شد.',
        transaction: result.record,
      });
    } catch (error: any) {
      console.error('Error in POST /api/transactions:', error);
      sendRouteError(res, error, 'خطا در ثبت تراکنش جدید');
    }
  });

  // POST /api/transactions/batch — Batch import (permission: canImport)
  app.post(
    '/api/transactions/batch',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const dbUser = await resolveDbUser(req);
        if (dbUser.status === 'disabled') {
          res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است.' });
          return;
        }
        if (dbUser.role !== 'admin' && !dbUser.canImport) {
          res.status(403).json({ error: 'شما دسترسی لازم برای درون‌ریزی فایل را ندارید.' });
          return;
        }

        const ledgerUserId = resolveWorkspaceOwnerId(dbUser);
        const rawRows = Array.isArray(req.body?.rows) ? req.body.rows : [];
        const replaceExisting = Boolean(req.body?.replaceExisting);

        if (replaceExisting && dbUser.role !== 'admin') {
          res.status(403).json({ error: 'تنها مدیر سیستم مجاز به جایگزینی و بازنویسی کلیه اطلاعات است.' });
          return;
        }

        const normalizedItems = rawRows.map((row: Record<string, unknown>, idx: number) =>
          normalizeRawRow(row, idx + 1)
        );

        const stats = await batchImportTransactions(
          ledgerUserId,
          normalizedItems,
          replaceExisting
        );
        const allTransactions = await getUserTransactions(ledgerUserId);

        res.json({
          message: `عملیات درون‌ریزی انجام شد: ${stats.insertedCount} رکورد جدید افزوده شد و ${stats.skippedDuplicates} رکورد تکراری نادیده گرفته شد.`,
          stats,
          transactions: allTransactions,
        });
      } catch (error: any) {
        console.error('Error in POST /api/transactions/batch:', error);
        sendRouteError(res, error, 'خطا در درون‌ریزی دسته‌ای اطلاعات');
      }
    }
  );

  // PUT /api/transactions/:id — Update an existing transaction (permission: canEdit)
  app.put(
    '/api/transactions/:id',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const dbUser = await resolveDbUser(req);
        if (dbUser.status === 'disabled') {
          res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است.' });
          return;
        }
        if (dbUser.role !== 'admin' && !dbUser.canEdit) {
          res.status(403).json({ error: 'شما دسترسی لازم برای ویرایش تراکنش را ندارید.' });
          return;
        }

        const ledgerUserId = resolveWorkspaceOwnerId(dbUser);
        const transactionId = Number(req.params.id);
        if (!transactionId || Number.isNaN(transactionId)) {
          res.status(400).json({ error: 'شناسه تراکنش نامعتبر است.' });
          return;
        }

        const payload = normalizeRawRow(req.body || {}, 1);
        const updated = await updateTransactionById(
          ledgerUserId,
          transactionId,
          payload
        );

        res.json({
          message: 'تراکنش با موفقیت ویرایش شد.',
          transaction: updated,
        });
      } catch (error: any) {
        console.error('Error in PUT /api/transactions/:id:', error);
        sendRouteError(res, error, 'خطا در ویرایش تراکنش');
      }
    }
  );

  // POST /api/transactions/batch-delete — Delete multiple selected transactions (permission: canDelete or admin)
  app.post(
    '/api/transactions/batch-delete',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const dbUser = await resolveDbUser(req);
        if (dbUser.status === 'disabled') {
          res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است.' });
          return;
        }
        if (dbUser.role !== 'admin' && !dbUser.canDelete) {
          res.status(403).json({ error: 'شما دسترسی لازم برای حذف دسته‌ای تراکنش‌ها را ندارید.' });
          return;
        }

        const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
        const ids = rawIds
          .map((id: unknown) => Number(id))
          .filter((id: number) => Number.isInteger(id) && id > 0);

        if (ids.length === 0) {
          res.status(400).json({ error: 'هیچ شناسه معتبری برای حذف دسته‌ای ارسال نشده است.' });
          return;
        }

        const ledgerUserId = resolveWorkspaceOwnerId(dbUser);
        const deletedCount = await deleteTransactionsByIds(ledgerUserId, ids);

        res.json({
          message: `${deletedCount} تراکنش با موفقیت به صورت دسته‌ای حذف شد.`,
          deletedCount,
        });
      } catch (error: any) {
        console.error('Error in POST /api/transactions/batch-delete:', error);
        sendRouteError(res, error, 'خطا در حذف دسته‌ای تراکنش‌ها');
      }
    }
  );

  // DELETE /api/transactions/clear — Clear all transactions (Admin or canDelete)
  app.delete(
    '/api/transactions/clear',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const dbUser = await resolveDbUser(req);
        if (dbUser.status === 'disabled') {
          res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است.' });
          return;
        }
        if (dbUser.role !== 'admin' && !dbUser.canDelete) {
          res.status(403).json({
            error: 'دسترسی غیرمجاز: شما مجوز پاکسازی کلیه اطلاعات پایگاه داده را ندارید.',
          });
          return;
        }

        const ledgerUserId = resolveWorkspaceOwnerId(dbUser);
        const deletedCount = await clearAllUserTransactions(ledgerUserId);
        res.json({
          message: `تمامی تراکنش‌ها (${deletedCount} رکورد) با موفقیت پاکسازی شدند.`,
          deletedCount,
        });
      } catch (error: any) {
        console.error('Error in DELETE /api/transactions/clear:', error);
        sendRouteError(res, error, 'خطا در پاکسازی تراکنش‌ها');
      }
    }
  );

  // DELETE /api/transactions/:id — Delete a single transaction (permission: canDelete)
  app.delete(
    '/api/transactions/:id',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const dbUser = await resolveDbUser(req);
        if (dbUser.status === 'disabled') {
          res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است.' });
          return;
        }
        if (dbUser.role !== 'admin' && !dbUser.canDelete) {
          res.status(403).json({ error: 'شما دسترسی لازم برای حذف تراکنش را ندارید.' });
          return;
        }

        const ledgerUserId = resolveWorkspaceOwnerId(dbUser);
        const transactionId = Number(req.params.id);
        if (!transactionId || Number.isNaN(transactionId)) {
          res.status(400).json({ error: 'شناسه تراکنش نامعتبر است.' });
          return;
        }

        const deleted = await deleteTransactionById(ledgerUserId, transactionId);
        if (!deleted) {
          res.status(404).json({ error: 'تراکنش مورد نظر یافت نشد.' });
          return;
        }

        res.json({ message: 'تراکنش با موفقیت حذف شد.' });
      } catch (error: any) {
        console.error('Error in DELETE /api/transactions/:id:', error);
        sendRouteError(res, error, 'خطا در حذف تراکنش');
      }
    }
  );

  // GET /api/person-profiles — Fetch all person profiles (requires view permission)
  app.get('/api/person-profiles', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await resolveDbUser(req);
      if (dbUser.status === 'disabled') {
        res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است.' });
        return;
      }

      const canReadProfiles =
        dbUser.role === 'admin' ||
        Boolean(dbUser.canViewDashboard) ||
        Boolean(dbUser.canViewLedger) ||
        Boolean(dbUser.canViewPersons);

      if (!canReadProfiles) {
        res.status(403).json({ error: 'شما مجوز مشاهده شناسنامه اشخاص را ندارید.' });
        return;
      }

      const ledgerUserId = resolveWorkspaceOwnerId(dbUser);
      const profiles = await getUserPersonProfiles(ledgerUserId);
      res.json({ profiles });
    } catch (error: any) {
      if (!(error instanceof AuthForbiddenError) && !(error instanceof AuthUnauthorizedError)) {
        console.error('Error in GET /api/person-profiles:', error);
      }
      sendRouteError(res, error, 'خطا در دریافت پروفایل اشخاص');
    }
  });

  // PUT /api/person-profiles — Upsert a person profile (permission: canEdit or canAdd)
  app.put('/api/person-profiles', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await resolveDbUser(req);
      if (dbUser.status === 'disabled') {
        res.status(403).json({ error: 'حساب کاربری شما غیرفعال شده است.' });
        return;
      }
      if (dbUser.role !== 'admin' && !dbUser.canEdit && !dbUser.canAdd) {
        res.status(403).json({ error: 'شما دسترسی لازم برای ویرایش شناسنامه اشخاص را ندارید.' });
        return;
      }
      const ledgerUserId = resolveWorkspaceOwnerId(dbUser);
      const profile = await upsertPersonProfile(ledgerUserId, req.body || {});
      res.json({
        message: `شناسنامه و اطلاعات «${profile.personName}» با موفقیت ذخیره شد.`,
        profile,
      });
    } catch (error: any) {
      console.error('Error in PUT /api/person-profiles:', error);
      sendRouteError(res, error, 'خطا در ذخیره پروفایل شخص');
    }
  });

  // Vite middleware in development, static assets in production
  if (!IS_PRODUCTION) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Global error handler middleware (never leaks raw internal errors in production)
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled server error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        error: IS_PRODUCTION
          ? 'خطای غیرمنتظره در سرور رخ داد.'
          : err?.message || 'خطای غیرمنتظره در سرور',
      });
    }
  });

  activeServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on port ${PORT} (http://localhost:${PORT})`);
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });

  return activeServer;
}

process.on('SIGTERM', () => {
  void gracefulShutdown('SIGTERM', 0);
});

process.on('SIGINT', () => {
  void gracefulShutdown('SIGINT', 0);
});

process.on('uncaughtException', (err) => {
  console.error('Fatal process uncaughtException:', err);
  void gracefulShutdown('uncaughtException', 1);
});

process.on('unhandledRejection', (reason) => {
  console.error('Process unhandledRejection:', reason);
});

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
