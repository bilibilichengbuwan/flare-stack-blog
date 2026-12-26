import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";
import { user } from "./auth.table";

/**
 * Free SSL certificates (/ssl). Issuance runs in the blog Worker
 * (ssl_acme_order below); this table is the ownership map: which blog
 * user owns which ACME order, plus a cached copy of the order state
 * for listing. Nothing secret is stored here.
 */
export const sslOrder = sqliteTable(
  "ssl_order",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Order id in ssl_acme_order (column name kept from the freessl era). */
    freesslOrderId: text("freessl_order_id").notNull().unique(),
    /** JSON array of domains as ordered (may include *. wildcards). */
    domains: text("domains").notNull(),
    ca: text("ca").notNull(),
    method: text("method", { enum: ["dns01", "http01"] }).notNull(),
    keyType: text("key_type", { enum: ["ec256", "rsa2048"] }).notNull(),
    /** Cached ACME status; "gone" once cleanup has purged the order. */
    status: text("status", {
      enum: ["pending", "processing", "issued", "invalid", "gone"],
    })
      .default("pending")
      .notNull(),
    error: text("error"),
    /** Whether the private key was saved (encrypted) server-side. */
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

/**
 * ACME issuance state, moved in from the standalone freessl Worker
 * (2026-12-25): the blog Worker is now the ACME client itself.
 * ssl_acme_account holds one CA account per CA (account JWK encrypted
 * with a key derived from the internal token); ssl_acme_order is the
 * full order record (challenges, CSR, issued chain, optionally saved
 * private key encrypted the same way); ssl_secret holds encrypted
 * service credentials transferred from freessl (ZeroSSL API key).
 */
export const sslAcmeAccount = sqliteTable("ssl_acme_account", {
  id: text("id").primaryKey(),
  kid: text("kid").notNull(),
  jwkEnc: text("jwk_enc").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const sslAcmeOrder = sqliteTable(
  "ssl_acme_order",
  {
    id: text("id").primaryKey(),
    ca: text("ca").notNull(),
    domains: text("domains").notNull(),
    method: text("method").notNull(),
    keyType: text("key_type").notNull(),
    status: text("status").notNull(),
    error: text("error"),
    orderUrl: text("order_url"),
    finalizeUrl: text("finalize_url"),
    authzJson: text("authz_json"),
    csr: text("csr"),
    keyEnc: text("key_enc"),
    certChain: text("cert_chain"),
    issuedAt: integer("issued_at"),
    expiresAt: integer("expires_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("ssl_acme_order_status_idx").on(table.status, table.createdAt),
  ],
);

export const sslSecret = sqliteTable("ssl_secret", {
  key: text("key").primaryKey(),
  valueEnc: text("value_enc").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/**
 * Return-visit claim for unclaimed freessl-era certificates. The old
 * site keyed orders by a browser device id (localStorage
 * cbw_device_id on freessl.chengbuwan.com); only its SHA-256 hash is
 * stored here, mapped to the ssl_order rows still parked under the
 * ssl-unclaimed placeholder. Claim tokens are hashed too, single-use
 * and short-lived. Plaintext device ids never touch the database.
 */
export const sslDeviceClaim = sqliteTable(
  "ssl_device_claim",
  {
    deviceHash: text("device_hash").notNull(),
    orderId: integer("order_id")
      .notNull()
      .references(() => sslOrder.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.deviceHash, table.orderId] })],
);

export const sslClaimToken = sqliteTable("ssl_claim_token", {
  tokenHash: text("token_hash").primaryKey(),
  deviceHash: text("device_hash").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  usedAt: integer("used_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});
