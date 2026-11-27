import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const TRANSIENT_IDLE_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  '57P01', // admin_shutdown (e.g. Cloud SQL scale-to-zero)
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
]);

function isTransientIdleDisconnect(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  if (e.code && TRANSIENT_IDLE_CODES.has(e.code)) return true;
  const msg = String(e.message || '');
  return (
    msg.includes('Connection terminated unexpectedly') ||
    msg.includes('Connection terminated') ||
    msg.includes('Client has encountered a connection error')
  );
}

export const createPool = () => {
  if (!global._postgresPool) {
    const sharedPoolOptions: PoolConfig = {
      max: 10,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    };

    const connectionString = process.env.DATABASE_URL;
    global._postgresPool = connectionString
      ? new Pool({
          ...sharedPoolOptions,
          connectionString,
        })
      : new Pool({
          ...sharedPoolOptions,
          host: process.env.SQL_HOST,
          port: process.env.SQL_PORT ? Number(process.env.SQL_PORT) : 5432,
          user: process.env.SQL_USER,
          password: process.env.SQL_PASSWORD,
          database: process.env.SQL_DB_NAME,
        });

    global._postgresPool.on('error', (err) => {
      // pg.Pool automatically evicts broken idle clients and opens fresh ones on next query.
      if (isTransientIdleDisconnect(err)) {
        console.warn(
          `[DB Pool] Idle PostgreSQL connection closed (${err.message}); will reconnect automatically on next query.`
        );
        return;
      }
      console.error('[DB Pool] Idle client error:', err?.message || String(err));
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });

export async function closePool(): Promise<void> {
  if (global._postgresPool) {
    const activePool = global._postgresPool;
    global._postgresPool = undefined;
    await activePool.end();
  }
}
