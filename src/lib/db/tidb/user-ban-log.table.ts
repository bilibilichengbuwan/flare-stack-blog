import { mysqlTable, index, varchar } from "drizzle-orm/mysql-core";
import {
  timestampMs,
  boolCol,
  bigintCol,
  varchar191,
  longText,
} from "./columns";
import { user } from "./auth.table";

/**
 * One row per ban or unban an admin performs: who acted, on whom, when,
 * and the reason the admin typed. The `user` row only holds the current
 * ban; this log keeps the history after an unban clears it.
 */
export const userBanLog = mysqlTable(
  "user_ban_log",
  {
    id: bigintCol("id").primaryKey().autoincrement(),
    userId: varchar191("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    actorId: varchar191("actor_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    action: varchar("action", {
      length: 191,
      enum: ["ban", "unban"],
    }).notNull(),
    reason: longText("reason"),
    emailSent: boolCol("email_sent").default(false).notNull(),
    createdAt: timestampMs("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("user_ban_log_userId_idx").on(table.userId),
    index("user_ban_log_createdAt_idx").on(table.createdAt),
  ],
);
