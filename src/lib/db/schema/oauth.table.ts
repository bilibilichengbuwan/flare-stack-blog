import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth.table";

/**
 * OAuth 2.0 grants for the 欲蓝浏览器 app (public client `yulan-browser`).
 * One grant is one authorized device; codes and tokens hang off it and
 * are stored only as SHA-256 hashes, never in plaintext.
 */
export const oauthGrant = sqliteTable(
  "oauth_grant",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    scope: text("scope").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("oauth_grant_userId_idx").on(table.userId)],
);

export const oauthCode = sqliteTable(
  "oauth_code",
  {
    codeHash: text("code_hash").primaryKey(),
    /** Filled in at exchange, so a replayed code can kill its family. */
    grantId: text("grant_id").references(() => oauthGrant.id, {
      onDelete: "cascade",
    }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    scope: text("scope").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    usedAt: integer("used_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("oauth_code_userId_idx").on(table.userId)],
);

export const oauthToken = sqliteTable(
  "oauth_token",
  {
    tokenHash: text("token_hash").primaryKey(),
    grantId: text("grant_id")
      .notNull()
      .references(() => oauthGrant.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    kind: text("kind", { enum: ["access", "refresh"] }).notNull(),
    scope: text("scope").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    /**
     * Set when a refresh token is rotated out. Presenting it again is a
     * replay (theft signal): the whole grant family is revoked.
     */
    rotatedAt: integer("rotated_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("oauth_token_grantId_idx").on(table.grantId),
    index("oauth_token_userId_idx").on(table.userId),
  ],
);
