import { mysqlTable, index, varchar } from "drizzle-orm/mysql-core";
import {
  timestampMs,
  boolCol,
  bigintCol,
  varchar191,
  longText,
} from "./columns";
import { user } from "./auth.table";

/**
 * Free PHP hosting metadata. Files and MySQL databases live on the
 * Europe server; this table is the panel's source of truth for who
 * owns which suffix, its moderation/admin status and bound domain.
 */
export const hostedSite = mysqlTable(
  "hosted_site",
  {
    id: bigintCol("id").primaryKey().autoincrement(),
    slug: varchar191("slug").notNull().unique(),
    ownerId: varchar191("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: varchar("status", {
      length: 191,
      enum: ["active", "pending", "rejected", "disabled"],
    }).notNull(),
    reviewReason: longText("review_reason"),
    sizeBytes: bigintCol("size_bytes").default(0).notNull(),
    fileCount: bigintCol("file_count").default(0).notNull(),
    views: bigintCol("views").default(0).notNull(),
    /** Which free address is primary; the other stays reachable. */
    primaryDomain: varchar("primary_domain", {
      length: 191,
      enum: ["xyz", "de5", "dpdns"],
    })
      .default("xyz")
      .notNull(),
    /** PHP runtime chosen at publish / in settings ("8.1".."8.5"). */
    phpVersion: varchar191("php_version").default("8.4").notNull(),
    /** Database runtime; only MariaDB 11.8 exists for now. */
    mysqlVersion: varchar191("mysql_version").default("mariadb-11.8").notNull(),
    customDomain: longText("custom_domain").unique(),
    domainStatus: varchar("domain_status", {
      length: 191,
      enum: ["pending_dns", "pending_activation", "active"],
    }),
    createdAt: timestampMs("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: timestampMs("updated_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("hosted_site_owner_idx").on(table.ownerId)],
);

/** One row per publish moderation verdict (also the publish rate log). */
export const moderationLog = mysqlTable(
  "moderation_log",
  {
    id: bigintCol("id").primaryKey().autoincrement(),
    slug: varchar191("slug").notNull(),
    ownerId: varchar191("owner_id").notNull(),
    verdict: varchar191("verdict").notNull(),
    category: varchar191("category"),
    detail: longText("detail"),
    createdAt: timestampMs("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("moderation_log_owner_idx").on(table.ownerId, table.createdAt),
  ],
);

/** Small key/value store (the Altare tunnel URL registers itself here). */
export const hostingMeta = mysqlTable("hosting_meta", {
  key: varchar191("key").primaryKey(),
  value: longText("value").notNull(),
  updatedAt: timestampMs("updated_at")
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Custom-domain SSL state (freessl automation). One row per site that
 * opted into SSL; private key AES-GCM encrypted, cert PEM as issued.
 * The TLS termination machine syncs domain->cert from here.
 */
export const hostedSiteCert = mysqlTable("hosted_site_cert", {
  siteId: bigintCol("site_id")
    .primaryKey()
    .references(() => hostedSite.id, { onDelete: "cascade" }),
  domain: varchar191("domain").notNull(),
  enabled: boolCol("enabled").default(false).notNull(),
  status: varchar("status", {
    length: 191,
    enum: ["none", "pending_dns", "challenge", "issuing", "issued", "failed"],
  })
    .default("none")
    .notNull(),
  freesslOrderId: varchar191("freessl_order_id"),
  challengeToken: longText("challenge_token"),
  challengeContent: longText("challenge_content"),
  certPem: longText("cert_pem"),
  keyEnc: longText("key_enc"),
  expiresAt: timestampMs("expires_at"),
  forceHttps: boolCol("force_https").default(false).notNull(),
  error: longText("error"),
  updatedAt: timestampMs("updated_at")
    .notNull()
    .$defaultFn(() => new Date()),
});
