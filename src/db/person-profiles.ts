import { asc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { personProfiles, PersonProfileRecord } from './schema.ts';
import { normalizePersianText } from '../lib/financial-processing.ts';
import { ValidationError } from './users.ts';

export interface PersonProfileInput {
  personName: string;
  role?: string;
  phone?: string;
  nationalId?: string;
  cardNumber?: string;
  shebaNumber?: string;
  baseMonthlySalary?: number;
  dailyWageRate?: number;
  projectOrDepartment?: string;
  note?: string;
}

export async function getUserPersonProfiles(_userId?: number): Promise<PersonProfileRecord[]> {
  try {
    const rows = await db
      .select()
      .from(personProfiles)
      .orderBy(asc(personProfiles.personName));

    // Deduplicate using normalized Persian text (unifying Arabic/Persian ی/ک & ZWNJ), keeping latest record
    const byName = new Map<string, PersonProfileRecord>();
    for (const row of rows) {
      const key = normalizePersianText(row.personName);
      if (!key) continue;
      const existing = byName.get(key);
      if (!existing || row.id > existing.id) {
        byName.set(key, row);
      }
    }
    return Array.from(byName.values());
  } catch (error) {
    console.error('Database query failed in getUserPersonProfiles:', error);
    throw new Error('خطا در دریافت پروفایل اشخاص از پایگاه داده.', { cause: error });
  }
}

export async function upsertPersonProfile(
  ownerUserId: number,
  input: PersonProfileInput
): Promise<PersonProfileRecord> {
  const cleanName = String(input.personName || '').trim();
  const normalizedTarget = normalizePersianText(cleanName);
  if (!cleanName || !normalizedTarget) {
    throw new ValidationError('نام شخص برای ذخیره پروفایل الزامی است.');
  }

  try {
    const allProfiles = await db
      .select({ id: personProfiles.id, personName: personProfiles.personName })
      .from(personProfiles);
    const matched = allProfiles.find(
      (p) => normalizePersianText(p.personName) === normalizedTarget
    );

    const values = {
      personName: cleanName,
      role: String(input.role ?? 'کارگر / پرسنل').trim() || 'کارگر / پرسنل',
      phone: String(input.phone ?? '').trim(),
      nationalId: String(input.nationalId ?? '').trim(),
      cardNumber: String(input.cardNumber ?? '').trim(),
      shebaNumber: String(input.shebaNumber ?? '').trim(),
      baseMonthlySalary: Math.max(0, Math.trunc(Number(input.baseMonthlySalary) || 0)),
      dailyWageRate: Math.max(0, Math.trunc(Number(input.dailyWageRate) || 0)),
      projectOrDepartment: String(input.projectOrDepartment ?? '').trim(),
      note: String(input.note ?? '').trim(),
      updatedAt: new Date(),
    };

    if (matched) {
      const updated = await db
        .update(personProfiles)
        .set(values)
        .where(eq(personProfiles.id, matched.id))
        .returning();
      return updated[0];
    } else {
      const inserted = await db
        .insert(personProfiles)
        .values({
          userId: ownerUserId,
          ...values,
        })
        .returning();
      return inserted[0];
    }
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    console.error('Database query failed in upsertPersonProfile:', error);
    throw new Error('خطا در ذخیره شناسنامه و پروفایل شخص در پایگاه داده.', { cause: error });
  }
}
