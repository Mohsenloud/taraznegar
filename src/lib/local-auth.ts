import crypto from 'crypto';
import { promisify } from 'util';
import * as dotenv from 'dotenv';

dotenv.config();

const scryptAsync = promisify(crypto.scrypt);

const LOCAL_TOKEN_PREFIX = 'local.';
export const LOCAL_SESSION_COOKIE_NAME = 'taraznegar_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

let cachedSecretKey: Buffer | null = null;

function getSessionSecretKey(): Buffer {
  if (cachedSecretKey) return cachedSecretKey;

  const envSecret = (process.env.SESSION_SECRET || '').trim();
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    if (!envSecret || envSecret.length < 16 || envSecret.startsWith('CHANGE_ME')) {
      throw new Error(
        'SESSION_SECRET must be set to a strong random string (at least 16 chars) in production.'
      );
    }
    cachedSecretKey = crypto.createHash('sha256').update(envSecret).digest();
    return cachedSecretKey;
  }

  const devRawSecret =
    envSecret ||
    process.env.SQL_PASSWORD ||
    process.env.DATABASE_URL ||
    crypto.randomBytes(32).toString('hex');

  if (!envSecret) {
    console.warn(
      'SESSION_SECRET is not set; using derived development key. Set SESSION_SECRET in production.'
    );
  }

  cachedSecretKey = crypto.createHash('sha256').update(devRawSecret).digest();
  return cachedSecretKey;
}

export function validateSessionConfig(): void {
  getSessionSecretKey();
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${derivedKey.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  try {
    const keyBuffer = Buffer.from(keyHex, 'hex');
    const derivedKey = (await scryptAsync(password, salt, 64)) as Buffer;
    if (keyBuffer.length !== derivedKey.length) return false;
    return crypto.timingSafeEqual(keyBuffer, derivedKey);
  } catch {
    return false;
  }
}

export function getPasswordSignature(storedHash: string | null | undefined): string {
  if (!storedHash) return '';
  return crypto.createHash('sha256').update(storedHash).digest('hex').slice(0, 16);
}

export interface LocalSessionPayload {
  userId: number;
  username: string;
  pwSig: string;
  exp: number;
}

export function signLocalSessionToken(data: {
  userId: number;
  username: string;
  pwSig: string;
}): string {
  const payload: LocalSessionPayload = {
    userId: data.userId,
    username: data.username,
    pwSig: data.pwSig,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const hmac = crypto
    .createHmac('sha256', getSessionSecretKey())
    .update(encodedPayload)
    .digest('base64url');
  return `${LOCAL_TOKEN_PREFIX}${encodedPayload}.${hmac}`;
}

export function verifyLocalSessionToken(token: string): LocalSessionPayload | null {
  if (!token.startsWith(LOCAL_TOKEN_PREFIX)) return null;
  const body = token.slice(LOCAL_TOKEN_PREFIX.length);
  const dotIdx = body.indexOf('.');
  if (dotIdx <= 0) return null;

  const encodedPayload = body.slice(0, dotIdx);
  const providedSig = body.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecretKey())
      .update(encodedPayload)
      .digest('base64url');

    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    const decoded = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as LocalSessionPayload;

    if (
      !decoded ||
      typeof decoded.userId !== 'number' ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }

    return decoded;
  } catch {
    return null;
  }
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}
