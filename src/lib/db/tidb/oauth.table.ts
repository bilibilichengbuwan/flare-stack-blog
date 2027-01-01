import { mysqlTable, index, varchar } from "drizzle-orm/mysql-core";
import { timestampMs, boolCol, varchar191, longText } from "./columns";
import { user } from "./auth.table";

/**
 * OAuth 2.0 applications and grants. Apps are registered rows (the
 * 欲蓝浏览器 is seeded by migration 0038) so the admin can create more,
 * and the owner/status columns leave room to open self-service app
 * creation to regular users later without a remodel: admin-created apps
 * are `approved`, user-created ones would start `pending`. Codes and
 * tokens hang off grants and are stored only as SHA-256 hashes.
 */
export const oauthApp = mysqlTable(
  "oauth_app",
  {
    clientId: varchar191("client_id").primaryKey(),
    name: longText("name").notNull(),
    iconUrl: longText("icon_url"),
    description: longText("description"),
    /** JSON array of exact redirect URIs. */
    redirectUris: longText("redirect_uris").notNull(),
    /** Space-separated subset of the defined scopes. */
    scopes: varchar191("scopes").notNull(),
    /** Public clients authenticate with PKCE only; confidential ones
     * must also present the client secret at the token endpoint. */
    isPublic: boolCol("is_public").default(true).notNull(),
    clientSecretHash: varchar191("client_secret_hash"),
    ownerUserId: varchar191("owner_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    status: varchar("status", {
      length: 191,
      enum: ["pending", "approved", "rejected"],
    })
      .default("approved")
      .notNull(),
    disabled: boolCol("disabled").default(false).notNull(),
    /**
     * Set when the owner's subscription no longer covers this app
     * (plan lapsed past the 7-day grace, or downgraded below the app
     * count). Synced daily and on every authorize/token/Bearer check;
     * renewal clears it and the app works again. Distinct from the
     * admin/owner `disabled` switch, which renewal never touches.
     */
    planSuspended: boolCol("plan_suspended").default(false).notNull(),
    createdAt: timestampMs("created_at").notNull(),
    updatedAt: timestampMs("updated_at").notNull(),
  },
  (table) => [index("oauth_app_ownerUserId_idx").on(table.ownerUserId)],
);
export const oauthGrant = mysqlTable(
  "oauth_grant",
  {
    id: varchar191("id").primaryKey(),
    userId: varchar191("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: varchar191("client_id").notNull(),
    scope: longText("scope").notNull(),
    createdAt: timestampMs("created_at").notNull(),
    lastUsedAt: timestampMs("last_used_at"),
    revokedAt: timestampMs("revoked_at"),
  },
  (table) => [
    index("oauth_grant_userId_idx").on(table.userId),
    // One active grant per user+app (migration 0045): re-authorizing
    // refreshes the row instead of stacking duplicates in the list.
    // Revoked rows stay as history, so the index is partial.
    index("oauth_grant_user_client_active_idx").on(
      table.userId,
      table.clientId,
    ),
  ],
);

export const oauthCode = mysqlTable(
  "oauth_code",
  {
    codeHash: varchar191("code_hash").primaryKey(),
    /** Filled in at exchange, so a replayed code can kill its family. */
    grantId: varchar191("grant_id").references(() => oauthGrant.id, {
      onDelete: "cascade",
    }),
    userId: varchar191("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: varchar191("client_id").notNull(),
    redirectUri: varchar191("redirect_uri").notNull(),
    scope: longText("scope").notNull(),
    codeChallenge: varchar191("code_challenge").notNull(),
    expiresAt: timestampMs("expires_at").notNull(),
    createdAt: timestampMs("created_at").notNull(),
    usedAt: timestampMs("used_at"),
  },
  (table) => [index("oauth_code_userId_idx").on(table.userId)],
);

export const oauthToken = mysqlTable(
  "oauth_token",
  {
    tokenHash: varchar191("token_hash").primaryKey(),
    grantId: varchar191("grant_id")
      .notNull()
      .references(() => oauthGrant.id, { onDelete: "cascade" }),
    userId: varchar191("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: varchar191("client_id").notNull(),
    kind: varchar("kind", {
      length: 191,
      enum: ["access", "refresh"],
    }).notNull(),
    scope: longText("scope").notNull(),
    expiresAt: timestampMs("expires_at").notNull(),
    createdAt: timestampMs("created_at").notNull(),
    revokedAt: timestampMs("revoked_at"),
    /**
     * Set when a refresh token is rotated out. Presenting it again is a
     * replay (theft signal): the whole grant family is revoked.
     */
    rotatedAt: timestampMs("rotated_at"),
  },
  (table) => [
    index("oauth_token_grantId_idx").on(table.grantId),
    index("oauth_token_userId_idx").on(table.userId),
  ],
);
