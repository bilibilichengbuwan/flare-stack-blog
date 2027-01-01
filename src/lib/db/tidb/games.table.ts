import { mysqlTable, index, varchar } from "drizzle-orm/mysql-core";
import { timestampMs, bigintCol, varchar191, longText } from "./columns";
import { user } from "./auth.table";

/**
 * User-submitted mini games (/games). The single-file HTML lives in
 * R2 under games/<slug>.html; this table is metadata + review state.
 * Only status=approved is listed or playable. The HTML is served
 * sandboxed (opaque origin), never same-origin with the blog.
 */
export const userGame = mysqlTable(
  "user_game",
  {
    id: bigintCol("id").primaryKey().autoincrement(),
    slug: varchar191("slug").notNull().unique(),
    ownerId: varchar191("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Author display name snapshot at submit time. */
    authorName: varchar191("author_name").notNull(),
    name: longText("name").notNull(),
    line: longText("line").notNull(),
    r2Key: varchar191("r2_key").notNull(),
    sizeBytes: bigintCol("size_bytes").notNull(),
    status: varchar("status", {
      length: 191,
      enum: ["pending", "approved", "rejected", "removed"],
    })
      .default("pending")
      .notNull(),
    reviewReason: longText("review_reason"),
    createdAt: timestampMs("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: timestampMs("updated_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("user_game_status_idx").on(table.status, table.createdAt),
    index("user_game_owner_idx").on(table.ownerId, table.createdAt),
  ],
);
