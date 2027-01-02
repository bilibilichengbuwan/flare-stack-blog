import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * 公告：管理员发布/编辑/下线。只有管理员操作写库；
 * 前台读取走缓存，普通请求零写入。starts_at/ends_at 为空表示不限。
 */
export const announcement = sqliteTable(
  "announcement",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    body: text("body").notNull(),
    titleEn: text("title_en"),
    bodyEn: text("body_en"),
    pinned: integer("pinned").notNull().default(0),
    status: text("status", { enum: ["draft", "published", "offline"] })
      .notNull()
      .default("published"),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }),
    endsAt: integer("ends_at", { mode: "timestamp_ms" }),
    createdBy: text("created_by"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("announcement_status_idx").on(table.status, table.pinned)],
);
