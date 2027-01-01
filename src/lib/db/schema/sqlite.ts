/**
 * The D1 (SQLite) schema as it was before the split: every table, in its
 * SQLite form. `drizzle-kit` generates D1 migrations from this, and the
 * Better Auth adapter uses the SQLite auth tables while TiDB is
 * unconfigured. App code imports `@/lib/db/schema` instead, which routes
 * the migrated tables to their TiDB mirrors.
 */
export * from "./ai-api-keys.table";
export * from "./auth.table";
export * from "./billing.table";
export * from "./comments.table";
export * from "./config.table";
export * from "./friend-links.table";
export * from "./games.table";
export * from "./hosting.table";
export * from "./media.table";
export * from "./moments.table";
export * from "./oauth.table";
export * from "./pairing-codes.table";
export * from "./post-revisions.table";
export * from "./posts.table";
export * from "./search.table";
export * from "./shop.table";
export * from "./ssl.table";
export * from "./user-ban-log.table";
