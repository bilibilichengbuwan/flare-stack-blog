import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth.table";

/**
 * Free SSL certificates (/ssl), merged from the standalone freessl site.
 * Issuance itself stays in the freessl Worker (ACME client, its own D1);
 * this table is only the ownership map: which blog user owns which
 * freessl order, plus a cached copy of the order state for listing.
 * Certificate and (optionally saved) private key stay in freessl,
 * encrypted there; nothing secret is stored here.
 */
export const sslOrder = sqliteTable(
  "ssl_order",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Order id in the freessl Worker's orders table. */
    freesslOrderId: text("freessl_order_id").notNull().unique(),
    /** JSON array of domains as ordered (may include *. wildcards). */
    domains: text("domains").notNull(),
    ca: text("ca").notNull(),
    method: text("method", { enum: ["dns01", "http01"] }).notNull(),
    keyType: text("key_type", { enum: ["ec256", "rsa2048"] }).notNull(),
    /** Cached freessl status; "gone" once freessl has purged the order. */
    status: text("status", {
      enum: ["pending", "processing", "issued", "invalid", "gone"],
    })
      .default("pending")
      .notNull(),
    error: text("error"),
    /** Whether the private key was saved (encrypted) in freessl. */
    keySaved: integer("key_saved", { mode: "boolean" })
      .default(false)
      .notNull(),
    issuedAt: integer("issued_at", { mode: "timestamp_ms" }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("ssl_order_owner_idx").on(table.ownerId, table.createdAt)],
);
