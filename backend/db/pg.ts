import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import pg from "pg";

dotenv.config();

const { Pool } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const usePglite = String(process.env.USE_PGLITE || "").toLowerCase() === "true";

interface QueryLikeClient {
  query: (text: string, values?: any[]) => Promise<{ rows: any[]; rowCount: number | null }>;
  release: () => void;
}

let pgliteInstancePromise: Promise<any> | null = null;
let pgliteMutex: Promise<void> = Promise.resolve();

async function getPgliteInstance(): Promise<any> {
  if (!pgliteInstancePromise) {
    pgliteInstancePromise = (async () => {
      const mod = await import("@electric-sql/pglite");
      const extensions: Record<string, any> = {};
      try {
        const vecMod: any = await import("@electric-sql/pglite/contrib/vector" as string);
        if (vecMod?.vector) extensions.vector = vecMod.vector;
      } catch {
        // Native pgvector optional; vectorStore.ts automatically uses hybrid JSONB 1024d cosine + PG FTS RRF
      }
      const dataDir = process.env.PGLITE_DATA_DIR || undefined;
      const db = new mod.PGlite(dataDir, Object.keys(extensions).length > 0 ? { extensions } : {});
      await db.waitReady;
      return db;
    })();
  }
  return pgliteInstancePromise;
}

function createPglitePoolAdapter(): pg.Pool {
  const runQuery = async (text: string, values?: any[]) => {
    const db = await getPgliteInstance();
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
      const prev = pgliteMutex;
      pgliteMutex = new Promise<void>((resolve) => {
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
      if (pgliteInstancePromise) {
        const db = await pgliteInstancePromise;
        await db.close?.();
        pgliteInstancePromise = null;
      }
    },
  };

  return adapter as pg.Pool;
}

if (!usePglite && !process.env.DATABASE_URL) {
  console.warn("[DB] WARNING: DATABASE_URL is not set in environment.");
}

export const pool: pg.Pool = usePglite
  ? createPglitePoolAdapter()
  : new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });

pool.on("error", (err) => {
  console.error("[DB] Unexpected PostgreSQL pool error:", err.message);
});

/** Run a callback inside a PostgreSQL transaction (BEGIN / COMMIT / ROLLBACK). */
export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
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
  const client = await pool.connect();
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

/** Apply backend/db/schema.sql idempotently on startup. */
export async function ensureSchema(): Promise<void> {
  const schemaPath = path.join(__dirname, "schema.sql");
  const sql = fs.readFileSync(schemaPath, "utf-8");
  if (usePglite) {
    const db = await getPgliteInstance();
    await db.exec(sql);
    return;
  }
  await pool.query(sql);
}
