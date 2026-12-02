import { Pool, PoolConfig, QueryResult, QueryResultRow } from "pg";
import { config } from "../config";

let poolInstance: Pool | null = null;

const LOCAL_DB_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "postgres",
  "cloudpulse-postgres",
]);

/**
 * Resolves PostgreSQL SSL configuration for both local Docker databases (no SSL)
 * and managed cloud PostgreSQL providers like Neon, Supabase, and Render (SSL required).
 */
export function resolvePgSslConfig(
  connectionString?: string,
  sslMode: "auto" | "true" | "false" = config.db.sslMode,
  nodeEnv: string = config.nodeEnv
): PoolConfig["ssl"] {
  if (sslMode === "false") {
    return undefined;
  }
  if (sslMode === "true") {
    return { rejectUnauthorized: false };
  }

  if (!connectionString) {
    return undefined;
  }

  try {
    const parsed = new URL(connectionString);
    const querySslMode = parsed.searchParams.get("sslmode")?.toLowerCase();

    if (querySslMode === "disable") {
      return undefined;
    }
    if (
      querySslMode === "require" ||
      querySslMode === "verify-ca" ||
      querySslMode === "verify-full" ||
      querySslMode === "no-verify"
    ) {
      return { rejectUnauthorized: false };
    }

    const host = parsed.hostname.toLowerCase();
    if (nodeEnv === "production" && host && !LOCAL_DB_HOSTS.has(host)) {
      return { rejectUnauthorized: false };
    }
  } catch {
    // Fallback if connectionString is non-standard
    if (connectionString.includes("sslmode=require")) {
      return { rejectUnauthorized: false };
    }
  }

  return undefined;
}

export function getPoolConfig(): PoolConfig {
  const connectionString = process.env.DATABASE_URL || config.databaseUrl;
  const ssl = resolvePgSslConfig(connectionString);

  if (process.env.DATABASE_URL || config.databaseUrl) {
    return {
      connectionString,
      ssl,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: ssl ? 10000 : 5000,
    };
  }

  return {
    host: process.env.PGHOST || "localhost",
    port: process.env.PGPORT ? parseInt(process.env.PGPORT, 10) : 5432,
    user: process.env.PGUSER || "postgres",
    password: process.env.PGPASSWORD || "postgres",
    database: process.env.PGDATABASE || "cloudpulse",
    ssl,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: ssl ? 10000 : 5000,
  };
}

export function getPool(): Pool {
  if (!poolInstance) {
    poolInstance = new Pool(getPoolConfig());

    poolInstance.on("error", function (err: Error): void {
      console.error("[Database] Unexpected error on idle PostgreSQL client:", err.message);
    });
  }

  return poolInstance;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  const pool = getPool();
  return pool.query<T>(text, params);
}

export async function closePool(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}
