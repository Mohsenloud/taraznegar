import { sql } from 'drizzle-orm';
import { db } from './index.ts';
import { users } from './schema.ts';
import { hashPassword } from '../lib/local-auth.ts';

/**
 * Idempotently ensures required PostgreSQL tables & indexes exist for fresh VPS / Docker deployments.
 * First checks via a non-privileged SELECT whether tables already exist (so restricted
 * runtime DB roles like Cloud SQL app users never hit schema DDL permission errors).
 */
export async function ensureDatabaseSchema(): Promise<void> {
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      // Fast non-DDL check: if all tables already exist, do nothing
      await db.execute(sql`SELECT 1 FROM users LIMIT 1;`);
      await db.execute(sql`SELECT 1 FROM transactions LIMIT 1;`);
      await db.execute(sql`SELECT 1 FROM person_profiles LIMIT 1;`);
      return;
    } catch (checkErr: any) {
      const code = checkErr?.cause?.code || checkErr?.code;
      // 42P01 = undefined_table (fresh database, e.g. new Docker PostgreSQL container)
      if (code === '42P01') {
        try {
          await db.execute(sql`
            CREATE TABLE IF NOT EXISTS users (
              id SERIAL PRIMARY KEY,
              uid TEXT UNIQUE,
              username TEXT,
              password_hash TEXT,
              email TEXT,
              name TEXT NOT NULL DEFAULT '',
              role TEXT NOT NULL DEFAULT 'accountant',
              status TEXT NOT NULL DEFAULT 'active',
              can_add INTEGER NOT NULL DEFAULT 1,
              can_edit INTEGER NOT NULL DEFAULT 1,
              can_delete INTEGER NOT NULL DEFAULT 1,
              can_import INTEGER NOT NULL DEFAULT 1,
              can_export INTEGER NOT NULL DEFAULT 1,
              can_view_dashboard INTEGER NOT NULL DEFAULT 1,
              can_view_ledger INTEGER NOT NULL DEFAULT 1,
              can_view_persons INTEGER NOT NULL DEFAULT 1,
              can_view_receipts INTEGER NOT NULL DEFAULT 1,
              created_by_id INTEGER,
              created_at TIMESTAMP DEFAULT NOW()
            );
          `);

          await db.execute(sql`
            CREATE TABLE IF NOT EXISTS transactions (
              id SERIAL PRIMARY KEY,
              user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
              "ردیف" INTEGER NOT NULL,
              "تاریخ" TEXT NOT NULL,
              "نوع" TEXT NOT NULL DEFAULT 'برداشت',
              "حساب/صندوق" TEXT NOT NULL DEFAULT 'بانک گردشگری',
              "دسته بندی" TEXT NOT NULL DEFAULT 'اشخاص',
              "شرح" TEXT NOT NULL,
              "مبلغ (ریال)" BIGINT NOT NULL,
              "توضیح" TEXT NOT NULL DEFAULT '',
              "نام فایل" TEXT NOT NULL DEFAULT 'ثبت دستی',
              "زمان" TEXT NOT NULL DEFAULT '12:00:00',
              "مانده" BIGINT NOT NULL DEFAULT 0,
              "روش پرداخت" TEXT NOT NULL DEFAULT '',
              "جزییات پرداخت" TEXT NOT NULL DEFAULT '',
              created_at TIMESTAMP DEFAULT NOW()
            );
          `);

          await db.execute(sql`
            CREATE TABLE IF NOT EXISTS person_profiles (
              id SERIAL PRIMARY KEY,
              user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
              person_name TEXT NOT NULL,
              role TEXT NOT NULL DEFAULT 'کارگر / پرسنل',
              phone TEXT NOT NULL DEFAULT '',
              national_id TEXT NOT NULL DEFAULT '',
              card_number TEXT NOT NULL DEFAULT '',
              sheba_number TEXT NOT NULL DEFAULT '',
              base_monthly_salary BIGINT NOT NULL DEFAULT 0,
              daily_wage_rate BIGINT NOT NULL DEFAULT 0,
              project_or_department TEXT NOT NULL DEFAULT '',
              note TEXT NOT NULL DEFAULT '',
              updated_at TIMESTAMP DEFAULT NOW()
            );
          `);

          await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_users_username ON users (username);`);
          await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);`);
          await db.execute(
            sql`CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username_lower ON users (LOWER(username)) WHERE username IS NOT NULL;`
          );
          await db.execute(
            sql`CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower ON users (LOWER(email)) WHERE email IS NOT NULL;`
          );
          await db.execute(
            sql`CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON transactions (user_id);`
          );
          await db.execute(
            sql`CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions ("تاریخ");`
          );
          await db.execute(
            sql`CREATE INDEX IF NOT EXISTS idx_transactions_description ON transactions ("شرح");`
          );
          await db.execute(
            sql`CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions ("دسته بندی");`
          );
          await db.execute(
            sql`CREATE INDEX IF NOT EXISTS idx_transactions_row_date ON transactions ("ردیف", "تاریخ");`
          );
          await db.execute(
            sql`CREATE INDEX IF NOT EXISTS idx_person_profiles_user_id ON person_profiles (user_id);`
          );
          await db.execute(
            sql`CREATE INDEX IF NOT EXISTS idx_person_profiles_name ON person_profiles (person_name);`
          );
          return;
        } catch (ddlErr) {
          console.error('Failed to initialize missing database tables:', ddlErr);
          return;
        }
      }

      if (attempt === maxAttempts) {
        console.warn('Database schema check skipped after retries:', checkErr?.message || checkErr);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
}

/**
 * Bootstraps an initial local admin account automatically on fresh VPS / Docker installs
 * when the `users` table is empty and INIT_ADMIN_USERNAME + INIT_ADMIN_PASSWORD are configured.
 */
export async function seedInitialAdminIfNeeded(): Promise<void> {
  const initUsername = (process.env.INIT_ADMIN_USERNAME || '').trim();
  const initPassword = process.env.INIT_ADMIN_PASSWORD || '';
  const initName = (process.env.INIT_ADMIN_NAME || 'مدیر سیستم').trim();
  const initEmail = (process.env.PRIMARY_ADMIN_EMAIL || '').trim().toLowerCase() || null;

  if (!initUsername || !initPassword) return;
  if (initPassword.startsWith('CHANGE_ME')) {
    console.warn(
      'INIT_ADMIN_PASSWORD still has a placeholder value; skipping automatic admin seeding.'
    );
    return;
  }

  try {
    const existing = await db.select({ id: users.id }).from(users).limit(1);
    if (existing.length > 0) return;

    const passwordHash = await hashPassword(initPassword);
    await db.insert(users).values({
      username: initUsername,
      passwordHash,
      email: initEmail,
      name: initName,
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
    });
    console.log(`Initial admin account "${initUsername}" created successfully.`);
  } catch (err) {
    console.error('Failed to seed initial admin account:', err);
  }
}
