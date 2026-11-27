import { relations } from 'drizzle-orm';
import {
  bigint,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

// Define the 'users' table with Firebase Auth UID, local username/password, roles and granular permissions
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').unique(), // Firebase Auth UID (null if local username/password user or pending pre-defined email user)
    username: text('username'), // Login username defined by admin (case-insensitive unique enforced in app)
    passwordHash: text('password_hash'), // Salted scrypt hash for username/password login
    email: text('email'), // Pre-authorized Google email (optional if user logs in only with username/password)
    name: text('name').notNull().default(''),
    role: text('role').notNull().default('accountant'), // 'admin' | 'accountant' | 'viewer'
    status: text('status').notNull().default('active'), // 'active' | 'disabled'
    canAdd: integer('can_add').notNull().default(1),
    canEdit: integer('can_edit').notNull().default(1),
    canDelete: integer('can_delete').notNull().default(1),
    canImport: integer('can_import').notNull().default(1),
    canExport: integer('can_export').notNull().default(1),
    canViewDashboard: integer('can_view_dashboard').notNull().default(1),
    canViewLedger: integer('can_view_ledger').notNull().default(1),
    canViewPersons: integer('can_view_persons').notNull().default(1),
    canViewReceipts: integer('can_view_receipts').notNull().default(1),
    createdById: integer('created_by_id'),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    index('idx_users_username').on(table.username),
    index('idx_users_email').on(table.email),
  ]
);

// Define the 'transactions' table supporting exact Persian columns + 'نام فایل':
// ردیف, تاریخ, نوع تراکنش, حساب/صندوق, دسته‌بندی, شخص / محل, مبلغ (ریال/تومان), توضیحات, نام فایل
export const transactions = pgTable(
  'transactions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    rowNumber: integer('ردیف').notNull(),
    date: text('تاریخ').notNull(),
    type: text('نوع').notNull().default('برداشت'),
    account: text('حساب/صندوق').notNull().default('بانک گردشگری'),
    category: text('دسته بندی').notNull().default('اشخاص'),
    description: text('شرح').notNull(),
    amount: bigint('مبلغ (ریال)', { mode: 'number' }).notNull(),
    note: text('توضیح').notNull().default(''),
    sourceFile: text('نام فایل').notNull().default('ثبت دستی'),
    time: text('زمان').notNull().default('12:00:00'),
    balance: bigint('مانده', { mode: 'number' }).notNull().default(0),
    paymentMethod: text('روش پرداخت').notNull().default(''), // 'نقدی' | 'بیعانه' | 'چک' | ''
    paymentDetails: text('جزییات پرداخت').notNull().default(''), // JSON string of PaymentDetailsData
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    index('idx_transactions_user_id').on(table.userId),
    index('idx_transactions_date').on(table.date),
    index('idx_transactions_description').on(table.description),
    index('idx_transactions_category').on(table.category),
    index('idx_transactions_row_date').on(table.rowNumber, table.date),
  ]
);

export const personProfiles = pgTable(
  'person_profiles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    personName: text('person_name').notNull(),
    role: text('role').notNull().default('کارگر / پرسنل'), // 'کارگر / پرسنل' | 'پیمانکار' | 'تأمین‌کننده / فروشنده' | 'مشتری' | 'راننده / حمل‌ونقل' | 'سایر'
    phone: text('phone').notNull().default(''),
    nationalId: text('national_id').notNull().default(''),
    cardNumber: text('card_number').notNull().default(''),
    shebaNumber: text('sheba_number').notNull().default(''),
    baseMonthlySalary: bigint('base_monthly_salary', { mode: 'number' }).notNull().default(0),
    dailyWageRate: bigint('daily_wage_rate', { mode: 'number' }).notNull().default(0),
    projectOrDepartment: text('project_or_department').notNull().default(''),
    note: text('note').notNull().default(''),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    index('idx_person_profiles_user_id').on(table.userId),
    index('idx_person_profiles_name').on(table.personName),
  ]
);

export const usersRelations = relations(users, ({ many }) => ({
  transactions: many(transactions),
  personProfiles: many(personProfiles),
}));

export const transactionsRelations = relations(transactions, ({ one }) => ({
  user: one(users, {
    fields: [transactions.userId],
    references: [users.id],
  }),
}));

export const personProfilesRelations = relations(personProfiles, ({ one }) => ({
  user: one(users, {
    fields: [personProfiles.userId],
    references: [users.id],
  }),
}));

export type UserRecord = typeof users.$inferSelect;
export type TransactionRecord = typeof transactions.$inferSelect;
export type NewTransactionRecord = typeof transactions.$inferInsert;
export type PersonProfileRecord = typeof personProfiles.$inferSelect;
export type NewPersonProfileRecord = typeof personProfiles.$inferInsert;
