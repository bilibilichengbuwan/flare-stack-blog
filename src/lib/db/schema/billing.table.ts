import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth.table";

/**
 * Subscriptions (/pricing): Plus/Pro subscriptions. No payment channel is integrated yet;
 * prices live in billing_config (admin-editable) and plans are
 * granted manually. Orders table is kept for a future channel.
 */
export const billingOrder = sqliteTable(
  "billing_order",
  {
    /** Merchant order number. */
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    plan: text("plan", { enum: ["plus", "pro"] }).notNull(),
    months: integer("months").notNull(),
    amountCents: integer("amount_fen").notNull(),
    status: text("status", { enum: ["pending", "paid", "closed"] })
      .default("pending")
      .notNull(),
    providerRef: text("provider_ref"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    paidAt: integer("paid_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("billing_order_user_idx").on(table.userId, table.createdAt),
    index("billing_order_status_idx").on(table.status, table.createdAt),
  ],
);

/**
 * A user's paid plan and when it ends. Kept out of the Better Auth
 * user table; an expired row simply reads as free at quota time.
 */
export const userPlan = sqliteTable("user_plan", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  plan: text("plan", { enum: ["free", "plus", "pro"] })
    .default("free")
    .notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/** Small key/value store; key "settings" holds the plan settings JSON. */
export const billingConfig = sqliteTable("billing_config", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/** Grant/deduct audit trail (orders and manual admin adjustments). */
export const billingLog = sqliteTable(
  "billing_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id").notNull(),
    action: text("action").notNull(),
    plan: text("plan").notNull(),
    detail: text("detail").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("billing_log_user_idx").on(table.userId, table.createdAt)],
);

/**
 * Subscription waitlist for regions where paid plans are not offered
 * yet (mainland China). Email is used only to notify when the region
 * opens; joining twice is idempotent on the unique email.
 */
export const billingWaitlist = sqliteTable(
  "billing_waitlist",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    email: text("email").notNull().unique(),
    userId: text("user_id"),
    region: text("region"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    notifiedAt: integer("notified_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("billing_waitlist_created_idx").on(table.createdAt)],
);
