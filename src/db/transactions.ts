import { db } from './index.ts';
import { transactions, TransactionRecord } from './schema.ts';
import { eq, asc, inArray, and } from 'drizzle-orm';
import {
  normalizeJalaliDate,
  normalizePersianText,
  resolveSignedAmountByType,
  resolveTransactionNature,
} from '../lib/financial-processing.ts';
import { NotFoundError } from './users.ts';

/**
 * Exact columns matching testcsv.csv + 'نام فایل' (Source File):
 * ردیف, تاریخ, نوع تراکنش, حساب/صندوق, دسته‌بندی, شخص / محل, مبلغ (ریال/تومان), توضیحات, نام فایل
 */
export interface PersianTransactionDTO {
  id: number;
  'ردیف': number;
  'تاریخ': string;
  'نوع تراکنش': string;
  'حساب/صندوق': string;
  'دسته‌بندی': string;
  'شخص / محل': string;
  'مبلغ (ریال/تومان)': number;
  'توضیحات': string;
  'نام فایل': string;
  'روش پرداخت': string;
  'جزییات پرداخت': string;
}

export interface TransactionInputPayload {
  rowNumber: number;
  date: string;
  type: string;
  account: string;
  category: string;
  description: string; // شخص / محل
  amount: number;
  note: string; // توضیحات
  sourceFile: string; // نام فایل
  time?: string;
  balance?: number;
  paymentMethod?: string;
  paymentDetails?: string;
}

function buildDedupKey(item: {
  rowNumber: number;
  date: string;
  type?: string;
  amount: number;
  description: string;
  note?: string;
}): string {
  const absAmount = Math.abs(Number(item.amount) || 0);
  const nature = resolveTransactionNature(item.type, item.amount);
  const normDate = normalizeJalaliDate(item.date, item.date.trim());
  const normDesc = normalizePersianText(item.description);
  const normNote = normalizePersianText(item.note ?? '');
  return `${item.rowNumber}|${normDate}|${nature}|${absAmount}|${normDesc}|${normNote}`;
}

export function mapToPersianDTO(record: TransactionRecord): PersianTransactionDTO {
  const signedAmount = resolveSignedAmountByType(Number(record.amount), record.type);
  return {
    id: record.id,
    'ردیف': record.rowNumber,
    'تاریخ': record.date,
    'نوع تراکنش': record.type,
    'حساب/صندوق': record.account || 'بانک گردشگری',
    'دسته‌بندی': record.category,
    'شخص / محل': record.description,
    'مبلغ (ریال/تومان)': signedAmount,
    'توضیحات': record.note,
    'نام فایل': record.sourceFile || 'ثبت دستی',
    'روش پرداخت': record.paymentMethod || '',
    'جزییات پرداخت': record.paymentDetails || '',
  };
}

export async function getUserTransactions(_userId?: number): Promise<PersianTransactionDTO[]> {
  try {
    const rows = await db
      .select()
      .from(transactions)
      .orderBy(asc(transactions.rowNumber), asc(transactions.id));
    return rows.map(mapToPersianDTO);
  } catch (error) {
    console.error('Database query failed in getUserTransactions:', error);
    throw new Error('خطا در دریافت فهرست تراکنش‌ها از پایگاه داده.', { cause: error });
  }
}

export async function createSingleTransaction(
  ownerUserId: number,
  payload: TransactionInputPayload
): Promise<{ created: boolean; record?: PersianTransactionDTO }> {
  try {
    const normalizedDate = normalizeJalaliDate(payload.date, payload.date.trim());
    const dateCandidates = Array.from(new Set([normalizedDate, payload.date.trim()].filter(Boolean)));

    // Narrow indexed lookup instead of loading the entire table
    const existingCandidates = await db
      .select({
        rowNumber: transactions.rowNumber,
        date: transactions.date,
        type: transactions.type,
        amount: transactions.amount,
        description: transactions.description,
        note: transactions.note,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.rowNumber, payload.rowNumber),
          inArray(transactions.date, dateCandidates)
        )
      );

    const candidateKey = buildDedupKey({ ...payload, date: normalizedDate });
    const isDuplicate = existingCandidates.some((r) => buildDedupKey(r) === candidateKey);
    if (isDuplicate) {
      return { created: false };
    }

    const inserted = await db
      .insert(transactions)
      .values({
        userId: ownerUserId,
        rowNumber: payload.rowNumber,
        date: normalizedDate,
        type: payload.type || (payload.amount >= 0 ? 'واریز' : 'برداشت'),
        account: payload.account || 'بانک گردشگری',
        category: payload.category || 'اشخاص',
        description: payload.description,
        amount: payload.amount,
        note: payload.note ?? '',
        sourceFile: payload.sourceFile || 'ثبت دستی',
        time: payload.time || '12:00:00',
        balance: payload.balance ?? 0,
        paymentMethod: payload.paymentMethod ?? '',
        paymentDetails: payload.paymentDetails ?? '',
      })
      .returning();

    if (inserted.length === 0) {
      return { created: false };
    }
    return { created: true, record: mapToPersianDTO(inserted[0]) };
  } catch (error) {
    console.error('Database query failed in createSingleTransaction:', error);
    throw new Error('خطا در ثبت تراکنش جدید در پایگاه داده.', { cause: error });
  }
}

export async function batchImportTransactions(
  ownerUserId: number,
  items: TransactionInputPayload[],
  replaceExisting = false
): Promise<{ totalSubmitted: number; insertedCount: number; skippedDuplicates: number }> {
  try {
    return await db.transaction(async (tx) => {
      if (replaceExisting) {
        await tx.delete(transactions);
      }

      if (items.length === 0) {
        return { totalSubmitted: 0, insertedCount: 0, skippedDuplicates: 0 };
      }

      const seenKeys = new Set<string>();

      if (!replaceExisting) {
        // Fetch only existing rows matching dates present in the incoming batch
        const uniqueDates = Array.from(
          new Set(
            items.flatMap((it) => {
              const raw = (it.date || '').trim();
              const norm = normalizeJalaliDate(raw, raw);
              return raw === norm ? [norm] : [raw, norm];
            }).filter(Boolean)
          )
        );

        const dateChunkSize = 500;
        for (let i = 0; i < uniqueDates.length; i += dateChunkSize) {
          const dateChunk = uniqueDates.slice(i, i + dateChunkSize);
          const existingRows = await tx
            .select({
              rowNumber: transactions.rowNumber,
              date: transactions.date,
              type: transactions.type,
              amount: transactions.amount,
              description: transactions.description,
              note: transactions.note,
            })
            .from(transactions)
            .where(inArray(transactions.date, dateChunk));

          for (const row of existingRows) {
            seenKeys.add(buildDedupKey(row));
          }
        }
      }

      const uniqueBatch: TransactionInputPayload[] = [];

      for (const item of items) {
        const normalizedDate = normalizeJalaliDate(item.date, item.date.trim());
        const normalizedItem = { ...item, date: normalizedDate };
        const key = buildDedupKey(normalizedItem);
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          uniqueBatch.push(normalizedItem);
        }
      }

      let insertedCount = 0;
      const chunkSize = 500;

      for (let i = 0; i < uniqueBatch.length; i += chunkSize) {
        const chunk = uniqueBatch.slice(i, i + chunkSize);
        const valuesToInsert = chunk.map((payload) => ({
          userId: ownerUserId,
          rowNumber: payload.rowNumber,
          date: payload.date,
          type: payload.type || (payload.amount >= 0 ? 'واریز' : 'برداشت'),
          account: payload.account || 'بانک گردشگری',
          category: payload.category || 'اشخاص',
          description: payload.description,
          amount: payload.amount,
          note: payload.note ?? '',
          sourceFile: payload.sourceFile || 'فایل درون‌ریزی‌شده',
          time: payload.time || '12:00:00',
          balance: payload.balance ?? 0,
          paymentMethod: payload.paymentMethod ?? '',
          paymentDetails: payload.paymentDetails ?? '',
        }));

        const inserted = await tx
          .insert(transactions)
          .values(valuesToInsert)
          .returning({ id: transactions.id });

        insertedCount += inserted.length;
      }

      return {
        totalSubmitted: items.length,
        insertedCount,
        skippedDuplicates: items.length - insertedCount,
      };
    });
  } catch (error) {
    console.error('Database query failed in batchImportTransactions:', error);
    throw new Error('خطا در درون‌ریزی دسته‌ای تراکنش‌ها در پایگاه داده.', { cause: error });
  }
}

export async function updateTransactionById(
  _userId: number,
  transactionId: number,
  payload: TransactionInputPayload
): Promise<PersianTransactionDTO> {
  try {
    const existingRows = await db
      .select()
      .from(transactions)
      .where(eq(transactions.id, transactionId))
      .limit(1);

    if (existingRows.length === 0) {
      throw new NotFoundError('تراکنش مورد نظر یافت نشد.');
    }

    const existing = existingRows[0];
    const nextType = payload.type || (payload.amount >= 0 ? 'واریز' : 'برداشت');
    const nextNature = resolveTransactionNature(nextType, payload.amount);

    const updated = await db
      .update(transactions)
      .set({
        rowNumber: payload.rowNumber,
        date: normalizeJalaliDate(payload.date, payload.date.trim()),
        type: nextType,
        account: payload.account || existing.account || 'بانک گردشگری',
        category: payload.category || existing.category || 'اشخاص',
        description: payload.description,
        amount: payload.amount,
        note: payload.note ?? '',
        sourceFile: payload.sourceFile || existing.sourceFile || 'ثبت دستی',
        time: payload.time !== undefined ? payload.time : existing.time,
        balance: payload.balance !== undefined ? payload.balance : existing.balance,
        paymentMethod:
          nextNature !== 'deposit'
            ? ''
            : payload.paymentMethod !== undefined
            ? payload.paymentMethod
            : existing.paymentMethod,
        paymentDetails:
          nextNature !== 'deposit'
            ? ''
            : payload.paymentDetails !== undefined
            ? payload.paymentDetails
            : existing.paymentDetails,
      })
      .where(eq(transactions.id, transactionId))
      .returning();

    return mapToPersianDTO(updated[0]);
  } catch (error: any) {
    if (error instanceof NotFoundError) throw error;
    console.error('Database query failed in updateTransactionById:', error);
    throw new Error('خطا در ویرایش تراکنش در پایگاه داده.', { cause: error });
  }
}

export async function deleteTransactionById(
  _userId: number,
  transactionId: number
): Promise<boolean> {
  try {
    const deleted = await db
      .delete(transactions)
      .where(eq(transactions.id, transactionId))
      .returning({ id: transactions.id });

    return deleted.length > 0;
  } catch (error) {
    console.error('Database query failed in deleteTransactionById:', error);
    throw new Error('خطا در حذف تراکنش از پایگاه داده.', { cause: error });
  }
}

export async function deleteTransactionsByIds(
  _userId: number,
  transactionIds: number[]
): Promise<number> {
  const uniqueIds = Array.from(
    new Set(
      transactionIds
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0)
    )
  );
  if (uniqueIds.length === 0) return 0;

  try {
    let totalDeleted = 0;
    const chunkSize = 500;
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize);
      const deleted = await db
        .delete(transactions)
        .where(inArray(transactions.id, chunk))
        .returning({ id: transactions.id });
      totalDeleted += deleted.length;
    }
    return totalDeleted;
  } catch (error) {
    console.error('Database query failed in deleteTransactionsByIds:', error);
    throw new Error('خطا در حذف دسته‌ای تراکنش‌ها از پایگاه داده.', { cause: error });
  }
}

export async function clearAllUserTransactions(_userId?: number): Promise<number> {
  try {
    const deleted = await db
      .delete(transactions)
      .returning({ id: transactions.id });

    return deleted.length;
  } catch (error) {
    console.error('Database query failed in clearAllUserTransactions:', error);
    throw new Error('خطا در پاکسازی کل تراکنش‌ها از پایگاه داده.', { cause: error });
  }
}
