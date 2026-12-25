import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth.table";

/**
 * User-submitted mini games (/games). The single-file HTML lives in
 * R2 under games/<slug>.html; this table is metadata + review state.
 * Only status=approved is listed or playable. The HTML is served
 * sandboxed (opaque origin), never same-origin with the blog.
 */
export const userGame = sqliteTable(
  "user_game",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    slug: text("slug").notNull().unique(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Author display name snapshot at submit time. */
    authorName: text("author_name").notNull(),
    name: text("name").notNull(),
    line: text("line").notNull(),
    r2Key: text("r2_key").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    status: text("status", {
      enum: ["pending", "approved", "rejected", "removed"],
    })
      .default("pending")
      .notNull(),
    reviewReason: text("review_reason"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("user_game_status_idx").on(table.status, table.createdAt),
    index("user_game_owner_idx").on(table.ownerId, table.createdAt),
  ],
);
