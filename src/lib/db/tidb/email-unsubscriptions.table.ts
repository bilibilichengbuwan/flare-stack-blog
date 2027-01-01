import { mysqlTable, primaryKey, varchar } from "drizzle-orm/mysql-core";
import { EMAIL_UNSUBSCRIBE_TYPES } from "../../enum-values";
import { user } from "./auth.table";
import { createdAtSec as createdAt, varchar191 } from "./columns";

export { EMAIL_UNSUBSCRIBE_TYPES };

export const EmailUnsubscriptionsTable = mysqlTable(
  "email_unsubscriptions",
  {
    userId: varchar191("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: varchar("type", {
      length: 191,
      enum: EMAIL_UNSUBSCRIBE_TYPES,
    }).notNull(),
    createdAt,
  },
  (table) => [primaryKey({ columns: [table.userId, table.type] })],
);

export type EmailUnsubscription = typeof EmailUnsubscriptionsTable.$inferSelect;
export type EmailUnsubscribeType = (typeof EMAIL_UNSUBSCRIBE_TYPES)[number];
