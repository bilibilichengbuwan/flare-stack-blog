import { mysqlTable, index } from "drizzle-orm/mysql-core";
import {
  timestampMs,
  boolCol,
  bigintCol,
  varchar191,
  longText,
} from "./columns";
import { relations } from "drizzle-orm";

export const user = mysqlTable("user", {
  id: varchar191("id").primaryKey(),
  name: longText("name").notNull(),
  email: varchar191("email").notNull().unique(),
  emailVerified: boolCol("email_verified").default(false).notNull(),
  image: longText("image"),
  createdAt: timestampMs("created_at")
    .$defaultFn(() => new Date())
    .notNull(),
  updatedAt: timestampMs("updated_at")
    .$defaultFn(() => new Date())
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
  role: varchar191("role"),
  banned: boolCol("banned").default(false),
  banReason: longText("ban_reason"),
  banExpires: timestampMs("ban_expires"),
  mutedAt: timestampMs("muted_at"),
});

export const session = mysqlTable(
  "session",
  {
    id: varchar191("id").primaryKey(),
    expiresAt: timestampMs("expires_at").notNull(),
    token: varchar191("token").notNull().unique(),
    createdAt: timestampMs("created_at")
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: timestampMs("updated_at")
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
    ipAddress: longText("ip_address"),
    userAgent: longText("user_agent"),
    userId: varchar191("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    impersonatedBy: varchar191("impersonated_by"),
  },
  (table) => [index("session_userId_idx").on(table.userId)],
);

export const account = mysqlTable(
  "account",
  {
    id: varchar191("id").primaryKey(),
    accountId: varchar191("account_id").notNull(),
    providerId: varchar191("provider_id").notNull(),
    userId: varchar191("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: longText("access_token"),
    refreshToken: longText("refresh_token"),
    idToken: longText("id_token"),
    accessTokenExpiresAt: timestampMs("access_token_expires_at"),
    refreshTokenExpiresAt: timestampMs("refresh_token_expires_at"),
    scope: longText("scope"),
    password: longText("password"),
    createdAt: timestampMs("created_at")
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: timestampMs("updated_at")
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("account_userId_idx").on(table.userId)],
);

export const verification = mysqlTable(
  "verification",
  {
    id: varchar191("id").primaryKey(),
    identifier: varchar191("identifier").notNull(),
    value: longText("value").notNull(),
    expiresAt: timestampMs("expires_at").notNull(),
    createdAt: timestampMs("created_at")
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: timestampMs("updated_at")
      .$defaultFn(() => new Date())
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const apikey = mysqlTable(
  "apikey",
  {
    id: varchar191("id").primaryKey(),
    configId: varchar191("config_id").default("default").notNull(),
    name: longText("name"),
    start: varchar191("start"),
    referenceId: varchar191("reference_id").notNull(),
    prefix: varchar191("prefix"),
    key: varchar191("key").notNull(),
    refillInterval: bigintCol("refill_interval"),
    refillAmount: bigintCol("refill_amount"),
    lastRefillAt: timestampMs("last_refill_at"),
    enabled: boolCol("enabled").default(true),
    rateLimitEnabled: boolCol("rate_limit_enabled").default(true),
    rateLimitTimeWindow: bigintCol("rate_limit_time_window").default(86400000),
    rateLimitMax: bigintCol("rate_limit_max").default(10),
    requestCount: bigintCol("request_count").default(0),
    remaining: bigintCol("remaining"),
    lastRequest: timestampMs("last_request"),
    expiresAt: timestampMs("expires_at"),
    createdAt: timestampMs("created_at").notNull(),
    updatedAt: timestampMs("updated_at").notNull(),
    permissions: longText("permissions"),
    metadata: longText("metadata"),
  },
  (table) => [
    index("apikey_configId_idx").on(table.configId),
    index("apikey_referenceId_idx").on(table.referenceId),
    index("apikey_key_idx").on(table.key),
  ],
);

export const userRelations = relations(user, ({ many }) => ({
  sessions: many(session),
  accounts: many(account),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));
