import { mysqlTable, index, varchar } from "drizzle-orm/mysql-core";
import { timestampMs, bigintCol, varchar191, longText } from "./columns";
import { user } from "./auth.table";

/**
 * Subscriptions (/pricing): Go/Plus/Pro subscriptions.
 * prices live in billing_config (admin-editable) and plans are
 * granted manually. Orders table is kept for a future channel.
 */
export const billingOrder = mysqlTable(
  "billing_order",
  {
    /** Merchant order number. */
    id: varchar191("id").primaryKey(),
    userId: varchar191("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    plan: varchar("plan", {
      length: 191,
      enum: ["go", "plus", "pro"],
    }).notNull(),
    months: bigintCol("months").notNull(),
    amountCents: bigintCol("amount_fen").notNull(),
    status: varchar("status", {
      length: 191,
      enum: ["pending", "paid", "closed"],
    })
      .default("pending")
      .notNull(),
    providerRef: longText("provider_ref"),
    createdAt: timestampMs("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
    paidAt: timestampMs("paid_at"),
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
export const userPlan = mysqlTable("user_plan", {
  userId: varchar191("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  plan: varchar("plan", { length: 191, enum: ["free", "go", "plus", "pro"] })
    .default("free")
    .notNull(),
  expiresAt: timestampMs("expires_at").notNull(),
  updatedAt: timestampMs("updated_at")
    .notNull()
    .$defaultFn(() => new Date()),
});

/** Small key/value store; key "settings" holds the plan settings JSON. */
export const billingConfig = mysqlTable("billing_config", {
  key: varchar191("key").primaryKey(),
  value: longText("value").notNull(),
  updatedAt: timestampMs("updated_at")
    .notNull()
    .$defaultFn(() => new Date()),
});

/** Grant/deduct audit trail (orders and manual admin adjustments). */
export const billingLog = mysqlTable(
  "billing_log",
  {
    id: bigintCol("id").primaryKey().autoincrement(),
    userId: varchar191("user_id").notNull(),
    action: varchar191("action").notNull(),
    plan: varchar191("plan").notNull(),
    detail: longText("detail").notNull(),
    createdAt: timestampMs("created_at")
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
export const billingWaitlist = mysqlTable(
  "billing_waitlist",
  {
    id: bigintCol("id").primaryKey().autoincrement(),
    email: varchar191("email").notNull().unique(),
    userId: varchar191("user_id"),
    region: varchar191("region"),
    createdAt: timestampMs("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
    notifiedAt: timestampMs("notified_at"),
  },
  (table) => [index("billing_waitlist_created_idx").on(table.createdAt)],
);
