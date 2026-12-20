import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Pool, type PoolClient } from "pg";
import { getEnv } from "./env";

const globalForDb = globalThis as unknown as {
  supabaseAdmin: SupabaseClient | undefined;
  pgPool: Pool | undefined;
};

function createSupabaseAdmin(): SupabaseClient {
  const env = getEnv();
  return createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );
}

export const supabaseAdmin: SupabaseClient =
  globalForDb.supabaseAdmin ?? createSupabaseAdmin();

if (process.env.NODE_ENV !== "production") {
  globalForDb.supabaseAdmin = supabaseAdmin;
}

export interface PgConnectionOptions {
  connectionString: string;
  max: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
  allowExitOnIdle: boolean;
  ssl: { rejectUnauthorized: boolean } | undefined;
}

/**
 * Normalizes PostgreSQL connection strings for serverless workloads:
 * - Upgrades Supabase Session Pooler (:5432) to Transaction Pooler (:6543 / PgBouncer)
 *   so concurrent serverless invocations do not exhaust session slots.
 * - Caps pool size per instance (`PG_POOL_MAX`, defaulting to 4 in production).
 */
export function resolvePgConnectionOptions(
  databaseUrl: string,
  opts?: { nodeEnv?: string; poolMax?: number },
): PgConnectionOptions {
  let normalizedUrl = databaseUrl.trim();
  try {
    const parsed = new URL(normalizedUrl);
    if (
      parsed.hostname.endsWith(".pooler.supabase.com") &&
      (parsed.port === "5432" || parsed.port === "")
    ) {
      parsed.port = "6543";
      normalizedUrl = parsed.toString();
    }
  } catch {
    // Preserve raw string if URL constructor cannot parse custom formats
  }

  const isLocal =
    normalizedUrl.includes("localhost") || normalizedUrl.includes("127.0.0.1");
  const isProd = opts?.nodeEnv === "production";
  const max =
    typeof opts?.poolMax === "number" && opts.poolMax > 0
      ? opts.poolMax
      : isProd
        ? 4
        : 8;

  return {
    connectionString: normalizedUrl,
    max,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 8_000,
    allowExitOnIdle: true,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  };
}

export function getPgPool(): Pool {
  if (!globalForDb.pgPool) {
    const env = getEnv();
    globalForDb.pgPool = new Pool(
      resolvePgConnectionOptions(env.DATABASE_URL, {
        nodeEnv: env.NODE_ENV,
        poolMax: env.PG_POOL_MAX,
      }),
    );
  }
  return globalForDb.pgPool;
}

export const pgPool = {
  query: (...args: Parameters<Pool["query"]>) => getPgPool().query(...args),
  connect: () => getPgPool().connect(),
};

export async function withPgTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getPgPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
