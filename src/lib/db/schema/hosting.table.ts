import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth.table";

/**
 * Free PHP hosting metadata. Files and MySQL databases live on the
 * Europe server; this table is the panel's source of truth for who
 * owns which suffix, its moderation/admin status and bound domain.
 */
export const hostedSite = sqliteTable(
  "hosted_site",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    slug: text("slug").notNull().unique(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: text("status", {
      enum: ["active", "pending", "rejected", "disabled"],
    }).notNull(),
    reviewReason: text("review_reason"),
    sizeBytes: integer("size_bytes").default(0).notNull(),
    fileCount: integer("file_count").default(0).notNull(),
    views: integer("views").default(0).notNull(),
    /** Which free address is primary; the other stays reachable. */
    primaryDomain: text("primary_domain", { enum: ["xyz", "de5", "dpdns"] })
      .default("xyz")
      .notNull(),
    /** PHP runtime chosen at publish / in settings ("8.1".."8.5"). */
    phpVersion: text("php_version").default("8.4").notNull(),
    /** Database runtime; only MariaDB 11.8 exists for now. */
    mysqlVersion: text("mysql_version").default("mariadb-11.8").notNull(),
    customDomain: text("custom_domain").unique(),
    domainStatus: text("domain_status", {
      enum: ["pending_dns", "pending_activation", "active"],
    }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("hosted_site_owner_idx").on(table.ownerId)],
);

/** One row per publish moderation verdict (also the publish rate log). */
export const moderationLog = sqliteTable(
  "moderation_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    slug: text("slug").notNull(),
    ownerId: text("owner_id").notNull(),
    verdict: text("verdict").notNull(),
    category: text("category"),
    detail: text("detail"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("moderation_log_owner_idx").on(table.ownerId, table.createdAt),
  ],
);

/** Small key/value store (the Altare tunnel URL registers itself here). */
export const hostingMeta = sqliteTable("hosting_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Custom-domain SSL state (freessl automation). One row per site that
 * opted into SSL; private key AES-GCM encrypted, cert PEM as issued.
 * The TLS termination machine syncs domain->cert from here.
 */
export const hostedSiteCert = sqliteTable("hosted_site_cert", {
  siteId: integer("site_id")
    .primaryKey()
    .references(() => hostedSite.id, { onDelete: "cascade" }),
  domain: text("domain").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).default(false).notNull(),
  status: text("status", {
    enum: ["none", "pending_dns", "challenge", "issuing", "issued", "failed"],
  })
    .default("none")
    .notNull(),
  freesslOrderId: text("freessl_order_id"),
  challengeToken: text("challenge_token"),
  challengeContent: text("challenge_content"),
  certPem: text("cert_pem"),
  keyEnc: text("key_enc"),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  forceHttps: integer("force_https", { mode: "boolean" })
    .default(false)
    .notNull(),
  error: text("error"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
