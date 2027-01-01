/**
 * The TiDB (MySQL) half of the split database: every table except posts,
 * comments and their satellites, which stay on D1 (`src/lib/db/schema`).
 * Export names match the D1 schema they mirror, so call sites import the
 * same names from `@/lib/db/schema`, which re-exports these.
 */
export * from "./ai-api-keys.table";
export * from "./auth.table";
export * from "./billing.table";
export * from "./config.table";
export * from "./email-unsubscriptions.table";
export * from "./friend-links.table";
export * from "./games.table";
export * from "./hosting.table";
export * from "./media.table";
export * from "./moments.table";
export * from "./oauth.table";
export * from "./pairing-codes.table";
export * from "./shop.table";
export * from "./ssl.table";
export * from "./user-ban-log.table";
