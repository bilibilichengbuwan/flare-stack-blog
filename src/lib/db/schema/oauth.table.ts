import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { user } from "./auth.table";

/**
 * OAuth 2.0 applications and grants. Apps are registered rows (the
 * 欲蓝浏览器 is seeded by migration 0038) so the admin can create more,
 * and the owner/status columns leave room to open self-service app
 * creation to regular users later without a remodel: admin-created apps
 * are `approved`, user-created ones would start `pending`. Codes and
 * tokens hang off grants and are stored only as SHA-256 hashes.
 */
export const oauthApp = sqliteTable(
  "oauth_app",
  {
    clientId: text("client_id").primaryKey(),
    name: text("name").notNull(),
    iconUrl: text("icon_url"),
    description: text("description"),
    /** JSON array of exact redirect URIs. */
    redirectUris: text("redirect_uris").notNull(),
    /** Space-separated subset of the defined scopes. */
    scopes: text("scopes").notNull(),
    /** Public clients authenticate with PKCE only; confidential ones
     * must also present the client secret at the token endpoint. */
    isPublic: integer("is_public", { mode: "boolean" }).default(true).notNull(),
    clientSecretHash: text("client_secret_hash"),
    ownerUserId: text("owner_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    status: text("status", { enum: ["pending", "approved", "rejected"] })
      .default("approved")
      .notNull(),
    disabled: integer("disabled", { mode: "boolean" }).default(false).notNull(),
    /**
     * Set when the owner's subscription no longer covers this app
     * (plan lapsed past the 7-day grace, or downgraded below the app
     * count). Synced daily and on every authorize/token/Bearer check;
     * renewal clears it and the app works again. Distinct from the
     * admin/owner `disabled` switch, which renewal never touches.
     */
    planSuspended: integer("plan_suspended", { mode: "boolean" })
      .default(false)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("oauth_app_ownerUserId_idx").on(table.ownerUserId)],
);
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
  (table) => [
    index("oauth_grant_userId_idx").on(table.userId),
    // One active grant per user+app (migration 0045): re-authorizing
    // refreshes the row instead of stacking duplicates in the list.
    // Revoked rows stay as history, so the index is partial.
    uniqueIndex("oauth_grant_user_client_active_idx")
      .on(table.userId, table.clientId)
      .where(sql`${table.revokedAt} IS NULL`),
  ],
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
