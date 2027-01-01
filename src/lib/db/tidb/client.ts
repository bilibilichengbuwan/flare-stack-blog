import { AsyncLocalStorage } from "node:async_hooks";
import type { MySql2Database } from "drizzle-orm/mysql2";
import type { Pool } from "mysql2/promise";
import * as tidbSchema from "./index";

/**
 * The TiDB connection: one mysql2 pool per request, created on first use.
 * TiDB holds every table except posts/comments and their satellites (see
 * `src/lib/db/index.ts` for the routing and the D1 fallback).
 *
 * Per request, not per isolate: Workers binds every socket to the
 * request that created it and refuses I/O on behalf of a different
 * request, so an isolate-wide pool hands later requests dead sockets
 * and their first TiDB query fails fast (the intermittent OAuth
 * authorize 500 / shop 503 after the migration). Entry points wrap
 * each invocation in `withTidbRequestScope`; queries inside one
 * request share its pool, and the runtime closes the sockets when
 * the request ends. Outside a scope (tests, unwrapped paths) a
 * process-wide pool is kept, as before.
 *
 * Configuration is four Worker secrets. All four set means TiDB is live;
 * any missing means the whole app stays on D1, which is how tests run and
 * how a rollback works: remove the secrets and the migrated tables read
 * their D1 copies again.
 *
 * mysql2 is imported dynamically, on the first TiDB query: it requires
 * Node builtins (`node:process`, `node:net`, `node:tls`) that only exist
 * under the Worker's nodejs_compat, and a static import would also break
 * the test runtime, which has no such modules and never configures TiDB.
 */
export interface TidbConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

type TidbEnv = Partial<
  Record<"TIDB_HOST" | "TIDB_USER" | "TIDB_PASSWORD" | "TIDB_BLOG_DB", string>
>;

export function tidbConfig(env: Env): TidbConfig | null {
  const { TIDB_HOST, TIDB_USER, TIDB_PASSWORD, TIDB_BLOG_DB } = env as TidbEnv;
  if (!TIDB_HOST || !TIDB_USER || !TIDB_PASSWORD || !TIDB_BLOG_DB) {
    return null;
  }
  // TIDB_HOST may carry an explicit port ("host:4000"); TiDB Cloud's is 4000.
  const [host, portText] = TIDB_HOST.split(":");
  const port = portText ? Number(portText) : 4000;
  if (!host || !Number.isInteger(port) || port <= 0) return null;
  return {
    host,
    port,
    user: TIDB_USER,
    password: TIDB_PASSWORD,
    database: TIDB_BLOG_DB,
  };
}

export function isTidbConfigured(env: Env): boolean {
  return tidbConfig(env) !== null;
}

export type TidbDb = MySql2Database<typeof tidbSchema>;

interface TidbPool {
  pool: Pool;
  db: TidbDb;
}

const pools = new Map<string, Promise<TidbPool>>();
const requestPools = new AsyncLocalStorage<Map<string, Promise<TidbPool>>>();

/** Runs one Worker invocation with its own TiDB pool (see above). */
export function withTidbRequestScope<T>(fn: () => Promise<T>): Promise<T> {
  return requestPools.run(new Map(), fn);
}

function poolFor(config: TidbConfig): Promise<TidbPool> {
  const store = requestPools.getStore() ?? pools;
  const key = `${config.host}:${config.port}/${config.database}@${config.user}`;
  let entry = store.get(key);
  if (!entry) {
    entry = (async () => {
      const [{ createPool }, { drizzle }] = await Promise.all([
        import("mysql2/promise"),
        import("drizzle-orm/mysql2"),
      ]);
      const pool = createPool({
        host: config.host,
        port: config.port,
        user: config.user,
        password: config.password,
        database: config.database,
        // TiDB Cloud requires TLS. Certificates chain to a public CA, so
        // verification stays on; if the Workers trust store cannot verify
        // the chain this fails loudly at connect time rather than silently
        // downgrading.
        ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true },
        connectionLimit: 10,
        waitForConnections: true,
        queueLimit: 0,
        connectTimeout: 10_000,
        // Workers forbids code generation from strings; mysql2 must not
        // eval its row parser (menglin adapter learned this first).
        disableEval: true,
        enableKeepAlive: true,
        // Integer columns are bigint (epoch ms, ids, byte counts): read
        // them as numbers while they fit, which every value this app
        // stores does.
        supportBigNumbers: true,
        bigNumberStrings: false,
        // affectedRows counts matched rows, as SQLite's changes() does, so
        // write results mean the same on both sides of the split.
        flags: ["+FOUND_ROWS"],
        timezone: "Z",
      });
      return {
        pool,
        db: drizzle(pool, { schema: tidbSchema, mode: "default" }),
      };
    })();
    store.set(key, entry);
  }
  return entry;
}

/** The TiDB Drizzle instance, or null while TiDB is unconfigured. */
export async function getTidbDb(env: Env): Promise<TidbDb | null> {
  const config = tidbConfig(env);
  return config ? (await poolFor(config)).db : null;
}

export interface TidbRawResult<T> {
  rows: Array<T>;
  affectedRows: number;
  insertId: number;
}

/**
 * One raw statement against TiDB, for the hosting reservation/lock SQL
 * whose D1 form has no Drizzle equivalent. Throws while unconfigured;
 * callers branch on `isTidbConfigured` and keep their D1 statement.
 */
export async function tidbRawQuery<T = Record<string, unknown>>(
  env: Env,
  sqlText: string,
  params: Array<unknown>,
): Promise<TidbRawResult<T>> {
  const config = tidbConfig(env);
  if (!config) throw new Error("TiDB is not configured");
  const { pool } = await poolFor(config);
  const [result] = await pool.query(sqlText, params);
  if (Array.isArray(result)) {
    return { rows: result as Array<T>, affectedRows: 0, insertId: 0 };
  }
  const header = result as { affectedRows?: number; insertId?: number };
  return {
    rows: [],
    affectedRows: header.affectedRows ?? 0,
    insertId: header.insertId ?? 0,
  };
}
