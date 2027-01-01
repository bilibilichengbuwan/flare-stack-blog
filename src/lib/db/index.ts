import {
  and,
  eq,
  createTableRelationsHelpers,
  extractTablesRelationalConfig,
  getTableColumns,
  inArray,
  or,
  type Logger,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { drizzle } from "drizzle-orm/d1";
import { MySqlTable } from "drizzle-orm/mysql-core";
import type {
  MySqlInsertValue,
  MySqlUpdateSetSource,
} from "drizzle-orm/mysql-core";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import type {
  SQLiteInsertValue,
  SQLiteUpdateSetSource,
} from "drizzle-orm/sqlite-core";
import * as schema from "./schema";
import * as tidbSchema from "./tidb";
import { getTidbDb, isTidbConfigured, type TidbDb } from "./tidb/client";

export {
  isTidbConfigured,
  tidbRawQuery,
  withTidbRequestScope,
} from "./tidb/client";

/**
 * The split database. Posts, comments and their satellites (categories,
 * tags, post_tags, post_public_tags, post_media, post_revisions,
 * post_revision_media, search_*) stay on D1; every other table lives in
 * TiDB (MySQL), reached over mysql2+TLS when the TIDB_* secrets are set.
 *
 * `getDb` returns one proxy over both. A query is routed by the table
 * object it names: the migrated tables are MySQL table objects
 * (`src/lib/db/tidb`), the rest are SQLite ones, so `insert`/`update`/
 * `delete`/`select().from()` dispatch on that, `query.*` merges both
 * relational schemas, and `batch` runs a homogeneous batch atomically
 * (D1 batch, or a TiDB transaction) and a mixed one in order.
 *
 * While TiDB is unconfigured (tests, rollback) the MySQL tables run
 * against D1: Drizzle renders a MySQL table with the SQLite dialect and
 * the columns' driver conversions match D1's storage (epoch integers,
 * 0/1 booleans, JSON text), so the same code works on either side. Two
 * SQLite spellings are translated for TiDB instead of leaking into call
 * sites: `onConflictDoUpdate` becomes `onDuplicateKeyUpdate`,
 * `onConflictDoNothing` becomes INSERT IGNORE, and `returning()` — which
 * MySQL has no form of — is emulated by reading the written rows back by
 * primary key inside the same statement flow.
 */

type AnyTable = MySqlTable | SQLiteTable;
type D1Db = DrizzleD1Database<typeof schema>;
/** A TiDB database or a transaction on one; both build the same queries. */
type TidbLike = Pick<
  TidbDb,
  "insert" | "update" | "delete" | "select" | "selectDistinct" | "query"
>;

type InsertValue<T extends AnyTable> = T extends MySqlTable
  ? MySqlInsertValue<T>
  : T extends SQLiteTable
    ? SQLiteInsertValue<T>
    : never;

type UpdateSet<T extends AnyTable> = T extends MySqlTable
  ? MySqlUpdateSetSource<T>
  : T extends SQLiteTable
    ? SQLiteUpdateSetSource<T>
    : never;

type ReturningFields = Record<string, unknown>;
type ReturningRow<T extends AnyTable, F> = F extends ReturningFields
  ? {
      [K in keyof F]: F[K] extends { _: { data: infer D } } ? D : unknown;
    }
  : T["$inferSelect"];

/** One statement a `batch` can run; also awaitable on its own. */
export interface DualBatchItem<T = unknown> extends PromiseLike<T> {
  readonly __dualResult?: T;
  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<T | TResult>;
  finally(onfinally?: (() => void) | null): Promise<T>;
}

export interface DualInsertValues<
  T extends AnyTable,
> extends DualBatchItem<unknown> {
  onConflictDoUpdate(config: {
    target?: unknown;
    set: UpdateSet<T>;
    where?: SQL;
  }): DualInsertValues<T>;
  onConflictDoNothing(config?: {
    target?: unknown;
    where?: SQL;
  }): DualInsertValues<T>;
  onDuplicateKeyUpdate(config: { set: UpdateSet<T> }): DualInsertValues<T>;
  returning(): DualBatchItem<Array<T["$inferSelect"]>>;
  returning<F extends ReturningFields>(
    fields: F,
  ): DualBatchItem<Array<ReturningRow<T, F>>>;
  execute(): Promise<unknown>;
}

export interface DualInsert<T extends AnyTable> {
  values(value: InsertValue<T> | Array<InsertValue<T>>): DualInsertValues<T>;
  select(query: SQL | SQLWrapper): DualInsertValues<T>;
  ignore(): DualInsert<T>;
}

export interface DualUpdateValues<
  T extends AnyTable,
> extends DualBatchItem<unknown> {
  where(where?: SQL): DualUpdateValues<T>;
  returning(): DualBatchItem<Array<T["$inferSelect"]>>;
  returning<F extends ReturningFields>(
    fields: F,
  ): DualBatchItem<Array<ReturningRow<T, F>>>;
  execute(): Promise<unknown>;
}

export interface DualUpdate<T extends AnyTable> {
  set(values: UpdateSet<T>): DualUpdateValues<T>;
}

export interface DualDelete<T extends AnyTable> extends DualBatchItem<unknown> {
  where(where?: SQL): DualDelete<T>;
  returning(): DualBatchItem<Array<T["$inferSelect"]>>;
  returning<F extends ReturningFields>(
    fields: F,
  ): DualBatchItem<Array<ReturningRow<T, F>>>;
  execute(): Promise<unknown>;
}

type D1QueryKeys =
  | "CategoriesTable"
  | "CommentsTable"
  | "PostMediaTable"
  | "PostPublicTagsTable"
  | "PostRevisionMediaTable"
  | "PostRevisionsTable"
  | "PostTagsTable"
  | "PostsTable"
  | "SearchDocumentsTable"
  | "SearchIndexMetaTable"
  | "TagsTable";

export interface DB {
  query: Pick<D1Db["query"], D1QueryKeys> & TidbDb["query"];
  insert<T extends AnyTable>(table: T): DualInsert<T>;
  update<T extends AnyTable>(table: T): DualUpdate<T>;
  delete<T extends AnyTable>(table: T): DualDelete<T>;
  select: D1Db["select"] & TidbDb["select"];
  selectDistinct: D1Db["selectDistinct"] & TidbDb["selectDistinct"];
  batch<const T extends ReadonlyArray<DualBatchItem<unknown>>>(
    statements: T,
  ): Promise<{
    [K in keyof T]: T[K] extends DualBatchItem<infer R> ? R : Awaited<T[K]>;
  }>;
  /** Runs `callback` in a TiDB transaction (plain, on D1 fallback). */
  transaction<T>(callback: (tx: DB) => Promise<T>): Promise<T>;
  /** Raw SQL against D1, for the posts-side tables that stayed there. */
  run(query: SQL): Promise<unknown>;
  all<T>(query: SQL): Promise<Array<T>>;
  /** Drizzle internals Better Auth's adapter reads (`schema`/`fullSchema`). */
  readonly _: D1Db["_"] | TidbDb["_"];
}

// ------------------------------------------------------------------ routing

interface Targets {
  d1: D1Db;
  /** Whether the TIDB_* secrets are set; unconfigured means all-D1. */
  configured: boolean;
  /**
   * Resolves the TiDB instance (loading mysql2 on first use), or the
   * transaction this proxy is bound to. Null while unconfigured.
   */
  tidb: () => Promise<TidbLike | null>;
  /** The pool-backed instance transactions start from, when there is one. */
  tidbRoot: () => Promise<TidbDb | null>;
}

type Kind = "d1" | "tidb";

function kindOf(targets: Targets, table: unknown): Kind {
  return targets.configured && table instanceof MySqlTable ? "tidb" : "d1";
}

async function requireTidb(targets: Targets): Promise<TidbDb> {
  const tidb = await targets.tidb();
  if (!tidb) throw new Error("TiDB is not configured");
  return tidb as TidbDb;
}

// --------------------------------------------------------------- statements

interface StatementSpec {
  kind: Kind;
  /** Builds the raw Drizzle builder on the given targets (D1 batch). */
  build: (targets: Targets) => unknown;
  /** Executes, emulating `returning()` on TiDB where needed. */
  run: (targets: Targets) => Promise<unknown>;
}

class DualStatement<T> implements DualBatchItem<T> {
  readonly __dualResult?: T;
  constructor(
    readonly spec: StatementSpec,
    private readonly targets: Targets,
  ) {}
  // A statement is awaitable like the Drizzle builders it wraps; batch
  // needs the object itself, so it cannot be a plain Promise.
  // oxlint-disable-next-line unicorn/no-thenable
  then<TResult1 = T, TResult2 = never>(
    onfulfilled?: ((value: T) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return (this.spec.run(this.targets) as Promise<T>).then(
      onfulfilled,
      onrejected,
    );
  }
  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<T | TResult> {
    return this.then(undefined, onrejected);
  }
  finally(onfinally?: (() => void) | null): Promise<T> {
    return (this.spec.run(this.targets) as Promise<T>).finally(onfinally);
  }
  execute(): Promise<unknown> {
    return this.spec.run(this.targets);
  }
}

function statement<T>(targets: Targets, spec: StatementSpec): DualStatement<T> {
  return new DualStatement<T>(spec, targets);
}

/** The table's primary-key columns by property name. */
function primaryKeys(table: AnyTable) {
  return Object.entries(getTableColumns(table as never)).filter(
    ([, column]) => (column as { primaryKey?: boolean }).primaryKey,
  ) as Array<[string, never]>;
}

function pkCondition(
  table: AnyTable,
  rows: Array<Record<string, unknown>>,
): SQL | undefined {
  const pks = primaryKeys(table);
  if (pks.length === 0 || rows.length === 0) return undefined;
  if (pks.length === 1) {
    const [prop, column] = pks[0];
    return inArray(
      column,
      rows.map((row) => row[prop]),
    );
  }
  return or(
    ...rows.map((row) =>
      and(...pks.map(([prop, column]) => eq(column, row[prop]))),
    ),
  );
}

async function selectReturning(
  targets: Targets,
  table: AnyTable,
  fields: ReturningFields | undefined,
  where: SQL | undefined,
): Promise<Array<Record<string, unknown>>> {
  const tidb = await requireTidb(targets);
  const selection = fields ?? getTableColumns(table as never);
  return (await tidb
    .select(selection as never)
    .from(table as never)
    .where(where)) as Array<Record<string, unknown>>;
}

function affectedRows(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  if (header && typeof header === "object") {
    const rows = (header as { affectedRows?: unknown }).affectedRows;
    if (typeof rows === "number") return rows;
    const meta = (header as { meta?: { changes?: unknown } }).meta;
    if (typeof meta?.changes === "number") return meta.changes;
  }
  return -1;
}

function insertIdOf(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result;
  if (header && typeof header === "object") {
    const id = (header as { insertId?: unknown }).insertId;
    if (typeof id === "number") return id;
  }
  return 0;
}

// ------------------------------------------------------------------- insert

interface InsertState {
  table: AnyTable;
  values?: Array<Record<string, unknown>>;
  selectQuery?: SQL | SQLWrapper;
  ignore: boolean;
  onConflict?: {
    set?: Record<string, unknown>;
    where?: SQL;
    nothing?: boolean;
    target?: unknown;
  };
}

interface InsertBuilderLike {
  onDuplicateKeyUpdate(config: { set: unknown }): unknown;
  onConflictDoNothing(): unknown;
  onConflictDoUpdate(config: unknown): unknown;
  returning(fields?: unknown): unknown;
}

async function buildInsert(
  targets: Targets,
  state: InsertState,
): Promise<unknown> {
  const kind = kindOf(targets, state.table);
  if (kind === "tidb") {
    const tidb = await requireTidb(targets);
    let builder = tidb.insert(state.table as never) as never as {
      ignore(): typeof builder;
      values(v: unknown): InsertBuilderLike;
      select(q: SQL): InsertBuilderLike;
    };
    if (state.ignore || state.onConflict?.nothing) builder = builder.ignore();
    const base = state.selectQuery
      ? builder.select(state.selectQuery as SQL)
      : builder.values(
          state.values && state.values.length === 1
            ? state.values[0]
            : state.values,
        );
    if (state.onConflict?.set) {
      return base.onDuplicateKeyUpdate({ set: state.onConflict.set });
    }
    return base;
  }
  const d1 = targets.d1;
  const builder = d1.insert(state.table as never) as never as {
    values(v: unknown): InsertBuilderLike;
    select(q: SQL): InsertBuilderLike;
  };
  const base = state.selectQuery
    ? builder.select(state.selectQuery as SQL)
    : builder.values(
        state.values && state.values.length === 1
          ? state.values[0]
          : state.values,
      );
  if (state.onConflict?.nothing || state.ignore) {
    return base.onConflictDoNothing();
  }
  if (state.onConflict?.set) {
    return base.onConflictDoUpdate({
      target:
        state.onConflict.target ??
        primaryKeys(state.table).map(([, column]) => column),
      set: state.onConflict.set,
      ...(state.onConflict.where ? { where: state.onConflict.where } : {}),
    });
  }
  return base;
}

/**
 * The D1 form of an insert, built synchronously for `db.batch`. Only
 * called for D1-kind statements; TiDB statements build after the driver
 * loads, in `run`.
 */
function buildInsertD1(targets: Targets, state: InsertState): unknown {
  const builder = targets.d1.insert(state.table as never) as never as {
    values(v: unknown): InsertBuilderLike;
    select(q: SQL): InsertBuilderLike;
  };
  const base = state.selectQuery
    ? builder.select(state.selectQuery as SQL)
    : builder.values(
        state.values && state.values.length === 1
          ? state.values[0]
          : state.values,
      );
  if (state.onConflict?.nothing || state.ignore) {
    return base.onConflictDoNothing();
  }
  if (state.onConflict?.set) {
    return base.onConflictDoUpdate({
      target:
        state.onConflict.target ??
        primaryKeys(state.table).map(([, column]) => column),
      set: state.onConflict.set,
      ...(state.onConflict.where ? { where: state.onConflict.where } : {}),
    });
  }
  return base;
}

function insertValues<T extends AnyTable>(
  targets: Targets,
  state: InsertState,
): DualInsertValues<T> {
  const spec: StatementSpec = {
    kind: kindOf(targets, state.table),
    build: (t) => buildInsertD1(t, state),
    run: async (t) => (await buildInsert(t, state)) as Promise<unknown>,
  };
  const self = statement<unknown>(targets, spec) as DualStatement<unknown> &
    DualInsertValues<T>;
  self.onConflictDoUpdate = (config) =>
    insertValues(targets, {
      ...state,
      onConflict: {
        set: config.set as Record<string, unknown>,
        where: config.where,
        // The conflict target is the caller's; SQLite needs it spelled
        // out, and the primary key is not always it (a unique email is).
        target: config.target,
      },
    });
  self.onDuplicateKeyUpdate = (config) =>
    insertValues(targets, {
      ...state,
      onConflict: { set: config.set as Record<string, unknown> },
    });
  self.onConflictDoNothing = () =>
    insertValues(targets, { ...state, onConflict: { nothing: true } });
  self.returning = ((fields?: ReturningFields) => {
    const returningSpec: StatementSpec = {
      kind: spec.kind,
      build: (t) =>
        (buildInsertD1(t, state) as InsertBuilderLike).returning(fields),
      run: async (t) => {
        if (kindOf(t, state.table) !== "tidb") {
          return (buildInsertD1(t, state) as InsertBuilderLike).returning(
            fields,
          ) as Promise<unknown>;
        }
        const result = await ((await buildInsert(
          t,
          state,
        )) as Promise<unknown>);
        if (state.selectQuery) {
          throw new Error(
            "returning() after insert().select() is not supported on TiDB",
          );
        }
        const values = state.values ?? [];
        const pks = primaryKeys(state.table);
        const rows: Array<Record<string, unknown>> = [];
        if (
          pks.length > 0 &&
          values.every((value) =>
            pks.every(([prop]) => value[prop] !== undefined),
          )
        ) {
          rows.push(...values);
        } else if (pks.length === 1) {
          const [prop] = pks[0];
          const firstId = insertIdOf(result);
          if (!firstId) return [];
          for (let i = 0; i < values.length; i += 1) {
            rows.push({ [prop]: firstId + i });
          }
        } else {
          return [];
        }
        return selectReturning(
          t,
          state.table,
          fields,
          pkCondition(state.table, rows),
        );
      },
    };
    return statement(targets, returningSpec);
  }) as DualInsertValues<T>["returning"];
  return self;
}

// ------------------------------------------------------------------- update

interface UpdateState {
  table: AnyTable;
  set: Record<string, unknown>;
  where?: SQL;
}

type UpdateBuilderDb = {
  update(table: unknown): {
    set(v: unknown): { where(w?: SQL): unknown };
  };
};

async function buildUpdate(
  targets: Targets,
  state: UpdateState,
): Promise<unknown> {
  const db = (kindOf(targets, state.table) === "tidb"
    ? await requireTidb(targets)
    : targets.d1) as unknown as UpdateBuilderDb;
  return db.update(state.table).set(state.set).where(state.where);
}

function buildUpdateD1(targets: Targets, state: UpdateState): unknown {
  const db = targets.d1 as unknown as UpdateBuilderDb;
  return db.update(state.table).set(state.set).where(state.where);
}

function updateValues<T extends AnyTable>(
  targets: Targets,
  state: UpdateState,
): DualUpdateValues<T> {
  const spec: StatementSpec = {
    kind: kindOf(targets, state.table),
    build: (t) => buildUpdateD1(t, state),
    run: async (t) => (await buildUpdate(t, state)) as Promise<unknown>,
  };
  const self = statement<unknown>(targets, spec) as DualStatement<unknown> &
    DualUpdateValues<T>;
  self.where = (where) => updateValues(targets, { ...state, where });
  self.returning = ((fields?: ReturningFields) => {
    const returningSpec: StatementSpec = {
      kind: spec.kind,
      build: (t) =>
        (buildUpdateD1(t, state) as InsertBuilderLike).returning(fields),
      run: async (t) => {
        if (kindOf(t, state.table) !== "tidb") {
          return (buildUpdateD1(t, state) as InsertBuilderLike).returning(
            fields,
          ) as Promise<unknown>;
        }
        const pks = primaryKeys(state.table);
        const pkFields = Object.fromEntries(pks);
        const before = await selectReturning(
          t,
          state.table,
          pkFields,
          state.where,
        );
        const result = await ((await buildUpdate(
          t,
          state,
        )) as Promise<unknown>);
        if (before.length === 0 || affectedRows(result) === 0) return [];
        return selectReturning(
          t,
          state.table,
          fields,
          pkCondition(state.table, before),
        );
      },
    };
    return statement(targets, returningSpec);
  }) as DualUpdateValues<T>["returning"];
  return self;
}

// ------------------------------------------------------------------- delete

interface DeleteState {
  table: AnyTable;
  where?: SQL;
}

type DeleteBuilderDb = {
  delete(table: unknown): { where(w?: SQL): unknown };
};

async function buildDelete(
  targets: Targets,
  state: DeleteState,
): Promise<unknown> {
  const db = (kindOf(targets, state.table) === "tidb"
    ? await requireTidb(targets)
    : targets.d1) as unknown as DeleteBuilderDb;
  return db.delete(state.table).where(state.where);
}

function buildDeleteD1(targets: Targets, state: DeleteState): unknown {
  const db = targets.d1 as unknown as DeleteBuilderDb;
  return db.delete(state.table).where(state.where);
}

function deleteValues<T extends AnyTable>(
  targets: Targets,
  state: DeleteState,
): DualDelete<T> {
  const spec: StatementSpec = {
    kind: kindOf(targets, state.table),
    build: (t) => buildDeleteD1(t, state),
    run: async (t) => (await buildDelete(t, state)) as Promise<unknown>,
  };
  const self = statement<unknown>(targets, spec) as DualStatement<unknown> &
    DualDelete<T>;
  self.where = (where) => deleteValues(targets, { ...state, where });
  self.returning = ((fields?: ReturningFields) => {
    const returningSpec: StatementSpec = {
      kind: spec.kind,
      build: (t) =>
        (buildDeleteD1(t, state) as InsertBuilderLike).returning(fields),
      run: async (t) => {
        if (kindOf(t, state.table) !== "tidb") {
          return (buildDeleteD1(t, state) as InsertBuilderLike).returning(
            fields,
          ) as Promise<unknown>;
        }
        const before = await selectReturning(
          t,
          state.table,
          fields,
          state.where,
        );
        const result = await ((await buildDelete(
          t,
          state,
        )) as Promise<unknown>);
        return affectedRows(result) === 0 ? [] : before;
      },
    };
    return statement(targets, returningSpec);
  }) as DualDelete<T>["returning"];
  return self;
}

// -------------------------------------------------------------------- proxy

/**
 * A select builder whose TiDB instance is still loading: chained calls
 * are recorded and replayed on the real builder once mysql2 arrives.
 * Awaiting it (or `execute()`) is what waits. Only TiDB selects need
 * this; D1 selects build synchronously, so subqueries and `exists`
 * keep working on the posts side.
 */
export function lazySelectBuilder(
  load: () => Promise<{ builder: unknown }>,
): unknown {
  const calls: Array<[string, Array<unknown>]> = [];
  const materialize = async () => {
    // The builder arrives wrapped: a Drizzle builder is thenable, so
    // awaiting it bare would execute the half-built query (no where,
    // no limit yet) and hand back rows instead of the builder.
    let builder = (await load()).builder as Record<
      string,
      (...args: Array<unknown>) => unknown
    >;
    for (const [method, args] of calls) {
      builder = builder[method](...args) as typeof builder;
    }
    // Wrapped on the way out too: returning the thenable builder from
    // an async function would execute it before `execute()` could.
    return { builder };
  };
  const proxy: unknown = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "then") {
          return (
            onFulfilled?: ((value: unknown) => unknown) | null,
            onRejected?: ((reason: unknown) => unknown) | null,
          ) =>
            materialize()
              .then(({ builder }) => builder as unknown as PromiseLike<unknown>)
              .then(onFulfilled, onRejected);
        }
        if (prop === "catch") {
          return (onRejected?: ((reason: unknown) => unknown) | null) =>
            materialize()
              .then(({ builder }) => builder as unknown as PromiseLike<unknown>)
              .catch(onRejected);
        }
        if (prop === "finally") {
          return (onFinally?: (() => void) | null) =>
            materialize()
              .then(({ builder }) => builder as unknown as PromiseLike<unknown>)
              .finally(onFinally);
        }
        if (prop === "execute") {
          return async () => {
            const { builder } = await materialize();
            return (builder.execute as () => Promise<unknown>)();
          };
        }
        if (typeof prop !== "string") return undefined;
        return (...args: Array<unknown>) => {
          calls.push([prop, args]);
          return proxy;
        };
      },
    },
  );
  return proxy;
}

const tidbRelationalConfig = extractTablesRelationalConfig(
  tidbSchema,
  createTableRelationsHelpers,
);

const tidbQueryKeys = Object.entries(tidbSchema)
  .filter(([, value]) => value instanceof MySqlTable)
  .map(([key]) => key);

function makeDb(targets: Targets): DB {
  const selectFrom =
    (distinct: boolean) =>
    (...args: Array<unknown>) => ({
      from: (table: unknown) => {
        if (kindOf(targets, table) === "tidb") {
          return lazySelectBuilder(async () => {
            const tidb = await requireTidb(targets);
            const builder = (
              distinct
                ? tidb.selectDistinct(...(args as [never]))
                : tidb.select(...(args as [never]))
            ) as { from(t: unknown): unknown };
            return { builder: builder.from(table) };
          });
        }
        const builder = (
          distinct
            ? targets.d1.selectDistinct(...(args as [never]))
            : targets.d1.select(...(args as [never]))
        ) as { from(t: unknown): unknown };
        return builder.from(table);
      },
    });

  const query: Record<string, unknown> = { ...targets.d1.query };
  if (targets.configured) {
    for (const key of tidbQueryKeys) {
      query[key] = {
        findFirst: async (config?: unknown) => {
          const tidb = await requireTidb(targets);
          const builder = tidb.query[
            key as keyof TidbDb["query"]
          ] as unknown as {
            findFirst(c?: unknown): Promise<unknown>;
          };
          return builder.findFirst(config);
        },
        findMany: async (config?: unknown) => {
          const tidb = await requireTidb(targets);
          const builder = tidb.query[
            key as keyof TidbDb["query"]
          ] as unknown as {
            findMany(c?: unknown): Promise<unknown>;
          };
          return builder.findMany(config);
        },
      };
    }
  }

  const db: DB = {
    query: query as DB["query"],
    insert: (table) => ({
      values: (value) =>
        insertValues(targets, {
          table,
          values: (Array.isArray(value) ? value : [value]) as Array<
            Record<string, unknown>
          >,
          ignore: false,
        }),
      select: (query_) =>
        insertValues(targets, { table, selectQuery: query_, ignore: false }),
      ignore: () => ({
        values: (value) =>
          insertValues(targets, {
            table,
            values: (Array.isArray(value) ? value : [value]) as Array<
              Record<string, unknown>
            >,
            ignore: true,
          }),
        select: (query_) =>
          insertValues(targets, {
            table,
            selectQuery: query_,
            ignore: true,
          }),
        ignore: () => db.insert(table),
      }),
    }),
    update: (table) => ({
      set: (values) =>
        updateValues(targets, {
          table,
          set: values as Record<string, unknown>,
        }),
    }),
    delete: (table) => deleteValues(targets, { table }),
    select: selectFrom(false) as DB["select"],
    selectDistinct: selectFrom(true) as DB["selectDistinct"],
    batch: async (statements) => {
      const specs = statements.map((item) => {
        if (!(item instanceof DualStatement)) {
          throw new Error("db.batch takes statements built from this db");
        }
        return item.spec;
      });
      const kinds = new Set(specs.map((spec) => spec.kind));
      if (kinds.size === 1 && kinds.has("d1")) {
        // One D1 batch: atomic, as before the split.
        const builders = specs.map((spec) => spec.build(targets));
        return targets.d1.batch(
          builders as [never, ...Array<never>],
        ) as Promise<never>;
      }
      const root = kinds.has("tidb") ? await targets.tidbRoot() : null;
      if (kinds.size === 1 && kinds.has("tidb") && root) {
        // One TiDB transaction: atomic, as the D1 batch was.
        return root.transaction(async (tx) => {
          const txTargets: Targets = {
            ...targets,
            tidb: async () => tx as unknown as TidbLike,
            tidbRoot: async () => null,
          };
          const results: Array<unknown> = [];
          for (const spec of specs) {
            results.push(await spec.run(txTargets));
          }
          return results as never;
        });
      }
      // Mixed (or already inside a transaction): in order, no cross-store
      // atomicity exists to preserve.
      const results: Array<unknown> = [];
      for (const spec of specs) {
        results.push(await spec.run(targets));
      }
      return results as never;
    },
    transaction: async (callback) => {
      const root = await targets.tidbRoot();
      if (!root) return callback(db);
      return root.transaction(async (tx) =>
        callback(
          makeDb({
            ...targets,
            tidb: async () => tx as unknown as TidbLike,
            tidbRoot: async () => null,
          }),
        ),
      );
    },
    run: (query_) =>
      (targets.d1 as unknown as { run(q: SQL): Promise<unknown> }).run(query_),
    all: (query_) =>
      (
        targets.d1 as unknown as {
          all<T>(q: SQL): Promise<Array<T>>;
        }
      ).all(query_),
    _: targets.configured
      ? ({
          schema: tidbRelationalConfig.tables,
          fullSchema: tidbSchema,
          tableNamesMap: tidbRelationalConfig.tableNamesMap,
        } as unknown as DB["_"])
      : targets.d1._,
  };
  return db;
}

// Building the D1 instance walks the whole schema (about 1 ms), and
// requests ask for it several times; one proxy per binding is safe to
// share, as the D1 session and the TiDB pool both are.
const instances = new WeakMap<D1Database, DB>();

export function getDb(env: Env, options?: { logger?: Logger }): DB {
  const targets = (d1: D1Db): Targets => ({
    d1,
    configured: isTidbConfigured(env),
    tidb: () => getTidbDb(env),
    tidbRoot: () => getTidbDb(env),
  });
  if (options?.logger) {
    return makeDb(targets(drizzle(env.DB, { schema, logger: options.logger })));
  }
  let db = instances.get(env.DB);
  if (!db) {
    db = makeDb(targets(drizzle(env.DB, { schema })));
    instances.set(env.DB, db);
  }
  return db;
}
