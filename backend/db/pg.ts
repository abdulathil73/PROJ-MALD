import { AsyncLocalStorage } from "async_hooks";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import pg from "pg";

dotenv.config();

const { Pool } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const explicitPglite = String(process.env.USE_PGLITE || "").trim().toLowerCase();
const hasAnyDatabaseUrl = Boolean(
  process.env.DATABASE_URL ||
    process.env.DATABASE_URL_CITY_SALES ||
    process.env.DATABASE_URL_FB_EVENING ||
    process.env.DATABASE_URL_FB_FIHARA ||
    process.env.DATABASE_URL_ANNLEE
);
const autoPglite =
  explicitPglite !== "false" && process.env.NODE_ENV !== "production" && !hasAnyDatabaseUrl;
const usePglite = explicitPglite === "true" || autoPglite;

export const COMPANY_DB_MAP = {
  city_sales: "rjgoc_city_sales",
  fb_evening: "rjgoc_fb_evening",
  fb_fihara: "rjgoc_fb_fihara",
  annlee: "rjgoc_annlee",
} as const;

export type CompanyId = keyof typeof COMPANY_DB_MAP;
export const ALL_COMPANY_IDS = Object.keys(COMPANY_DB_MAP) as CompanyId[];
export const DEFAULT_COMPANY_ID: CompanyId = "city_sales";

const ENV_OVERRIDE_KEYS: Record<CompanyId, string> = {
  city_sales: "DATABASE_URL_CITY_SALES",
  fb_evening: "DATABASE_URL_FB_EVENING",
  fb_fihara: "DATABASE_URL_FB_FIHARA",
  annlee: "DATABASE_URL_ANNLEE",
};

interface QueryLikeClient {
  query: (text: string, values?: any[]) => Promise<{ rows: any[]; rowCount: number | null }>;
  release: () => void;
}

const pgliteInstances: Partial<Record<CompanyId, Promise<any>>> = {};
const pgliteMutexes: Record<CompanyId, Promise<void>> = {
  city_sales: Promise.resolve(),
  fb_evening: Promise.resolve(),
  fb_fihara: Promise.resolve(),
  annlee: Promise.resolve(),
};

async function getPgliteInstance(companyId: CompanyId): Promise<any> {
  if (!pgliteInstances[companyId]) {
    pgliteInstances[companyId] = (async () => {
      const mod = await import("@electric-sql/pglite");
      const extensions: Record<string, any> = {};
      try {
        const vecMod: any = await import("@electric-sql/pglite/contrib/vector" as string);
        if (vecMod?.vector) extensions.vector = vecMod.vector;
      } catch {
        // Native pgvector optional
      }
      const baseDir = process.env.PGLITE_DATA_DIR || (autoPglite ? ".pglite-data" : undefined);
      const dataDir = baseDir ? path.join(baseDir, companyId) : undefined;
      const openDb = async () => {
        if (dataDir) {
          fs.mkdirSync(dataDir, { recursive: true });
          const pidFile = path.join(dataDir, "postmaster.pid");
          if (fs.existsSync(pidFile)) {
            try {
              fs.unlinkSync(pidFile);
            } catch {
              // Ignore if already removed or inaccessible
            }
          }
        }
        const db = new mod.PGlite(dataDir, Object.keys(extensions).length > 0 ? { extensions } : {});
        await db.waitReady;
        return db;
      };

      try {
        return await openDb();
      } catch (err: any) {
        if (dataDir && fs.existsSync(dataDir)) {
          const backupDir = `${dataDir}.corrupt.${Date.now()}`;
          console.warn(
            `[DB:${companyId}] PGlite dataDir "${dataDir}" failed to initialize (${err?.message || err}). Backing up to "${backupDir}" and re-initializing cleanly.`
          );
          try {
            fs.renameSync(dataDir, backupDir);
          } catch {
            fs.rmSync(dataDir, { recursive: true, force: true });
          }
          return await openDb();
        }
        throw err;
      }
    })().catch((err) => {
      delete pgliteInstances[companyId];
      throw err;
    });
  }
  return pgliteInstances[companyId]!;
}

function createPglitePoolAdapter(companyId: CompanyId): pg.Pool {
  const runQuery = async (text: string, values?: any[]) => {
    const db = await getPgliteInstance(companyId);
    const res = await db.query(text, values ?? []);
    return {
      rows: res.rows || [],
      rowCount: res.affectedRows ?? (res.rows ? res.rows.length : 0),
    };
  };

  const adapter: any = {
    query: runQuery,
    connect: async (): Promise<QueryLikeClient> => {
      let releaseLock!: () => void;
      const prev = pgliteMutexes[companyId];
      pgliteMutexes[companyId] = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });
      await prev;
      let released = false;
      return {
        query: runQuery,
        release: () => {
          if (!released) {
            released = true;
            releaseLock();
          }
        },
      };
    },
    on: () => adapter,
    end: async () => {
      if (pgliteInstances[companyId]) {
        const db = await pgliteInstances[companyId]!;
        await db.close?.();
        delete pgliteInstances[companyId];
      }
    },
  };

  return adapter as pg.Pool;
}

if (autoPglite) {
  console.warn("[DB] DATABASE_URL is not set — using local embedded PGlite database (.pglite-data/) for development.");
} else if (!usePglite && !hasAnyDatabaseUrl) {
  console.warn("[DB] WARNING: DATABASE_URL is not set in environment.");
}

export function normalizeCompanyId(raw?: string | null): CompanyId {
  const cleaned = String(raw || "").trim().toLowerCase();
  if (cleaned in COMPANY_DB_MAP) {
    return cleaned as CompanyId;
  }
  return DEFAULT_COMPANY_ID;
}

function buildConnectionString(companyId: CompanyId): string | undefined {
  const override = process.env[ENV_OVERRIDE_KEYS[companyId]];
  if (override && override.trim()) return override.trim();

  const base = process.env.DATABASE_URL;
  if (!base) return undefined;

  try {
    const parsed = new URL(base);
    parsed.pathname = `/${COMPANY_DB_MAP[companyId]}`;
    return parsed.toString();
  } catch {
    return base;
  }
}

const companyContext = new AsyncLocalStorage<CompanyId>();

export const companyPools: Record<CompanyId, pg.Pool> = {} as Record<CompanyId, pg.Pool>;
const companyIsolationMode: Record<CompanyId, string> = {
  city_sales: "pending",
  fb_evening: "pending",
  fb_fihara: "pending",
  annlee: "pending",
};

function createStandardPool(companyId: CompanyId, connectionString?: string, options?: string): pg.Pool {
  const p = new Pool({
    connectionString,
    options,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  p.on("error", (err) => {
    console.error(`[DB:${companyId}] Unexpected PostgreSQL pool error:`, err.message);
  });
  return p;
}

for (const companyId of ALL_COMPANY_IDS) {
  companyPools[companyId] = usePglite
    ? createPglitePoolAdapter(companyId)
    : createStandardPool(companyId, buildConnectionString(companyId));
}

/**
 * Verify each of the 4 company databases is reachable.
 * - First tries each company's dedicated PostgreSQL database (rjgoc_city_sales, rjgoc_fb_evening, rjgoc_fb_fihara, rjgoc_annlee).
 * - If a database doesn't exist yet (3D000), attempts CREATE DATABASE automatically.
 * - If the DB user lacks CREATEDB permission, falls back to a dedicated isolated PostgreSQL schema
 *   (`company_<id>`) inside DATABASE_URL with its own connection pool and `search_path`.
 */
export async function initCompanyPools(): Promise<void> {
  if (usePglite) {
    for (const companyId of ALL_COMPANY_IDS) {
      companyIsolationMode[companyId] = `pglite:${companyId}`;
    }
    return;
  }

  for (const companyId of ALL_COMPANY_IDS) {
    const dbName = COMPANY_DB_MAP[companyId];
    try {
      await companyPools[companyId].query("SELECT 1");
      companyIsolationMode[companyId] = `database:${dbName}`;
      console.log(`[DB:${companyId}] Connected to dedicated database "${dbName}".`);
      continue;
    } catch (err: any) {
      console.warn(`[DB:${companyId}] Dedicated DB "${dbName}" not directly reachable (${err?.code || err?.message}). Attempting auto-provision...`);
    }

    // Attempt to CREATE DATABASE on the base server
    if (process.env.DATABASE_URL) {
      const adminPool = new Pool({
        connectionString: process.env.DATABASE_URL,
        max: 2,
        connectionTimeoutMillis: 5_000,
      });
      let createdDb = false;
      try {
        const exists = await adminPool.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [dbName]);
        if (exists.rows.length === 0) {
          await adminPool.query(`CREATE DATABASE "${dbName}"`);
          console.log(`[DB:${companyId}] Created dedicated PostgreSQL database "${dbName}".`);
        }
        createdDb = true;
      } catch (createErr: any) {
        console.warn(`[DB:${companyId}] Could not CREATE DATABASE "${dbName}" (${createErr?.message}). Falling back to isolated schema.`);
      }

      if (createdDb) {
        try {
          await companyPools[companyId].query("SELECT 1");
          companyIsolationMode[companyId] = `database:${dbName}`;
          await adminPool.end().catch(() => {});
          continue;
        } catch {
          // Fall through to schema isolation
        }
      }

      // Fallback: strict per-company PostgreSQL schema inside DATABASE_URL
      const schemaName = `company_${companyId}`;
      try {
        await adminPool.query(`CREATE SCHEMA IF NOT EXISTS "${schemaName}"`);
        await adminPool.end().catch(() => {});
        await companyPools[companyId].end().catch(() => {});
        companyPools[companyId] = createStandardPool(
          companyId,
          process.env.DATABASE_URL,
          `-c search_path=${schemaName},public`
        );
        await companyPools[companyId].query("SELECT 1");
        companyIsolationMode[companyId] = `schema:${schemaName}`;
        console.log(`[DB:${companyId}] Connected to isolated PostgreSQL schema "${schemaName}".`);
      } catch (schemaErr: any) {
        await adminPool.end().catch(() => {});
        throw new Error(`[DB:${companyId}] Failed to initialize both dedicated DB and isolated schema: ${schemaErr?.message}`);
      }
    }
  }
}

export function getCompanyIsolationMode(): Record<CompanyId, string> {
  return { ...companyIsolationMode };
}

/** Run an async or sync callback bound to a specific company's PostgreSQL database. */
export function runWithCompany<T>(companyId: CompanyId, fn: () => T): T {
  return companyContext.run(companyId, fn);
}

/** Get the company ID bound to the current async execution context. */
export function getActiveCompanyId(): CompanyId {
  return companyContext.getStore() || DEFAULT_COMPANY_ID;
}

/** Get the PostgreSQL pool for the current company context (or an explicit companyId). */
export function getActivePool(companyId?: CompanyId): pg.Pool {
  return companyPools[companyId || getActiveCompanyId()];
}

/**
 * Context-aware Pool proxy: routes every pool.query() / pool.connect() call
 * to the PostgreSQL database of the active company in AsyncLocalStorage.
 */
export const pool: pg.Pool = new Proxy({} as pg.Pool, {
  get(_target, prop, _receiver) {
    if (prop === "end") {
      return async () => {
        await Promise.all(ALL_COMPANY_IDS.map((id) => companyPools[id].end().catch(() => {})));
      };
    }
    const active = getActivePool();
    const value = (active as any)[prop];
    return typeof value === "function" ? value.bind(active) : value;
  },
});

/** Run a callback inside a PostgreSQL transaction (BEGIN / COMMIT / ROLLBACK). */
export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getActivePool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Execute a strictly sandboxed READ ONLY SQL query for AI Agent tools.
 * Enforces PostgreSQL engine-level `BEGIN READ ONLY`, `statement_timeout`, and `ROLLBACK`
 * so no AI tool can ever mutate state or lock tables.
 */
export async function executeReadOnlyQuery<T = Record<string, any>>(
  sql: string,
  params: any[] = [],
  timeoutMs = Number(process.env.AI_SQL_TIMEOUT_MS || 3000)
): Promise<T[]> {
  const safeTimeout = Math.max(250, Math.min(10_000, Math.floor(timeoutMs)));
  const client = await getActivePool().connect();
  try {
    await client.query("BEGIN READ ONLY");
    if (!usePglite) {
      await client.query(`SET LOCAL statement_timeout = '${safeTimeout}ms'`);
    }
    const res = await client.query(sql, params);
    await client.query("ROLLBACK");
    return (res.rows || []) as T[];
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Apply backend/db/schema.sql idempotently on the active company's database. */
export async function ensureSchema(): Promise<void> {
  const schemaPath = path.join(__dirname, "schema.sql");
  const sql = fs.readFileSync(schemaPath, "utf-8");
  if (usePglite) {
    const db = await getPgliteInstance(getActiveCompanyId());
    await db.exec(sql);
    await db.exec("CHECKPOINT;").catch(() => {});
    return;
  }
  await getActivePool().query(sql);
}
