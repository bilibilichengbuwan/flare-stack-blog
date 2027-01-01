import { mysqlTable, index, primaryKey, varchar } from "drizzle-orm/mysql-core";
import {
  timestampMs,
  boolCol,
  bigintCol,
  varchar191,
  longText,
} from "./columns";
import { user } from "./auth.table";

/**
 * Free SSL certificates (/ssl). Issuance runs in the blog Worker
 * (ssl_acme_order below); this table is the ownership map: which blog
 * user owns which ACME order, plus a cached copy of the order state
 * for listing. Nothing secret is stored here.
 */
export const sslOrder = mysqlTable(
  "ssl_order",
  {
    id: bigintCol("id").primaryKey().autoincrement(),
    ownerId: varchar191("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Order id in ssl_acme_order (column name kept from the freessl era). */
    freesslOrderId: varchar191("freessl_order_id").notNull().unique(),
    /** JSON array of domains as ordered (may include *. wildcards). */
    domains: longText("domains").notNull(),
    ca: varchar191("ca").notNull(),
    method: varchar("method", {
      length: 191,
      enum: ["dns01", "http01"],
    }).notNull(),
    keyType: varchar("key_type", {
      length: 191,
      enum: ["ec256", "rsa2048"],
    }).notNull(),
    /** Cached ACME status; "gone" once cleanup has purged the order. */
    status: varchar("status", {
      length: 191,
      enum: ["pending", "processing", "issued", "invalid", "gone"],
    })
      .default("pending")
      .notNull(),
    error: longText("error"),
    /** Whether the private key was saved (encrypted) server-side. */
    keySaved: boolCol("key_saved").default(false).notNull(),
    issuedAt: timestampMs("issued_at"),
    expiresAt: timestampMs("expires_at"),
    createdAt: timestampMs("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: timestampMs("updated_at")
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
export const sslAcmeAccount = mysqlTable("ssl_acme_account", {
  id: varchar191("id").primaryKey(),
  kid: longText("kid").notNull(),
  jwkEnc: longText("jwk_enc").notNull(),
  createdAt: bigintCol("created_at").notNull(),
});

export const sslAcmeOrder = mysqlTable(
  "ssl_acme_order",
  {
    id: varchar191("id").primaryKey(),
    ca: varchar191("ca").notNull(),
    domains: longText("domains").notNull(),
    method: varchar191("method").notNull(),
    keyType: varchar191("key_type").notNull(),
    status: varchar191("status").notNull(),
    error: longText("error"),
    orderUrl: longText("order_url"),
    finalizeUrl: longText("finalize_url"),
    authzJson: longText("authz_json"),
    csr: longText("csr"),
    keyEnc: longText("key_enc"),
    certChain: longText("cert_chain"),
    issuedAt: bigintCol("issued_at"),
    expiresAt: bigintCol("expires_at"),
    createdAt: bigintCol("created_at").notNull(),
    updatedAt: bigintCol("updated_at").notNull(),
  },
  (table) => [
    index("ssl_acme_order_status_idx").on(table.status, table.createdAt),
  ],
);

export const sslSecret = mysqlTable("ssl_secret", {
  key: varchar191("key").primaryKey(),
  valueEnc: longText("value_enc").notNull(),
  updatedAt: bigintCol("updated_at").notNull(),
});

/**
 * Return-visit claim for unclaimed freessl-era certificates. The old
 * site keyed orders by a browser device id (localStorage
 * cbw_device_id on freessl.chengbuwan.com); only its SHA-256 hash is
 * stored here, mapped to the ssl_order rows still parked under the
 * ssl-unclaimed placeholder. Claim tokens are hashed too, single-use
 * and short-lived. Plaintext device ids never touch the database.
 */
export const sslDeviceClaim = mysqlTable(
  "ssl_device_claim",
  {
    deviceHash: varchar191("device_hash").notNull(),
    orderId: bigintCol("order_id")
      .notNull()
      .references(() => sslOrder.id, { onDelete: "cascade" }),
    createdAt: timestampMs("created_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.deviceHash, table.orderId] })],
);

export const sslClaimToken = mysqlTable("ssl_claim_token", {
  tokenHash: varchar191("token_hash").primaryKey(),
  deviceHash: varchar191("device_hash").notNull(),
  expiresAt: timestampMs("expires_at").notNull(),
  usedAt: timestampMs("used_at"),
  createdAt: timestampMs("created_at").notNull(),
});
