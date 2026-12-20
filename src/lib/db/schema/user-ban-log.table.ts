import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth.table";

/**
 * One row per ban or unban an admin performs: who acted, on whom, when,
 * and the reason the admin typed. The `user` row only holds the current
 * ban; this log keeps the history after an unban clears it.
 */
export const userBanLog = sqliteTable(
  "user_ban_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    actorId: text("actor_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    action: text("action", { enum: ["ban", "unban"] }).notNull(),
    reason: text("reason"),
    emailSent: integer("email_sent", { mode: "boolean" })
      .default(false)
      .notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("user_ban_log_userId_idx").on(table.userId),
    index("user_ban_log_createdAt_idx").on(table.createdAt),
  ],
);
