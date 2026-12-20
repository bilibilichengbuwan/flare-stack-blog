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
