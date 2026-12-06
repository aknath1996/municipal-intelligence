import "server-only";
import { Pool, PoolClient } from "pg";

/**
 * Server-only connection pool for the customer-facing `municipal_app` role.
 * That role is read-only and every table enforces row-level security, so a
 * query can only ever see the tenant data of the user set in
 * app.current_user_id for the current transaction.
 */
const globalForPool = globalThis as unknown as { __miPool?: Pool };

function createPool(): Pool {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set (server-only, municipal_app role)");
  const url = new URL(raw.replace(/^postgresql\+psycopg:/, "postgresql:"));
  if (url.username !== "municipal_app") {
    throw new Error("DATABASE_URL must use the restricted municipal_app role");
  }
  const sslmode = url.searchParams.get("sslmode");
  if (!sslmode || !["require", "verify-ca", "verify-full"].includes(sslmode)) {
    throw new Error("DATABASE_URL must set sslmode=require");
  }
  url.searchParams.delete("sslmode");
  url.searchParams.delete("channel_binding");
  return new Pool({
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: true },
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}

export function pool(): Pool {
  globalForPool.__miPool ??= createPool();
  return globalForPool.__miPool;
}

/** Runs `fn` in a transaction scoped to one verified user (fails closed under RLS). */
export async function asUser<T>(userId: string, fn: (db: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
