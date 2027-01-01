import { mysqlTable, index, varchar } from "drizzle-orm/mysql-core";
import { varchar191, longText } from "./columns";
import { user } from "./auth.table";
import { FRIEND_LINK_STATUSES } from "../../enum-values";
import {
  createdAtSec as createdAt,
  autoincrementId as id,
  updatedAtSec as updatedAt,
} from "./columns";

export { FRIEND_LINK_STATUSES };

export const FriendLinksTable = mysqlTable(
  "friend_links",
  {
    id,
    siteName: longText("site_name").notNull(),
    siteUrl: longText("site_url").notNull(),
    description: longText("description"),
    logoUrl: longText("logo_url"),
    status: varchar("status", { length: 191, enum: FRIEND_LINK_STATUSES })
      .notNull()
      .default("pending"),
    rejectionReason: longText("rejection_reason"),
    userId: varchar191("user_id").references(() => user.id, {
      onDelete: "cascade",
    }),
    createdAt,
    updatedAt,
  },
  (table) => [
    index("friend_links_status_created_idx").on(table.status, table.createdAt),
    index("friend_links_user_idx").on(table.userId),
  ],
);

// ==================== types ====================
export type FriendLink = typeof FriendLinksTable.$inferSelect;
export type FriendLinkStatus = (typeof FRIEND_LINK_STATUSES)[number];
