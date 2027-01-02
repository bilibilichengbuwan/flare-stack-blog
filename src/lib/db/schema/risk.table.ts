import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * 风控封禁：一行一次封禁。只在触发阈值或管理员手动封禁时写，
 * 普通请求不写。expires_at 到期自动失效（查询时过滤，不用定时任务）；
 * lifted_at 是管理员提前解封。
 */
export const riskBan = sqliteTable(
  "risk_ban",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    subjectType: text("subject_type", { enum: ["ip", "user"] }).notNull(),
    subject: text("subject").notNull(),
    rule: text("rule").notNull(),
    reason: text("reason").notNull(),
    level: integer("level").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    liftedAt: integer("lifted_at", { mode: "timestamp_ms" }),
    liftedBy: text("lifted_by"),
  },
  (table) => [
    index("risk_ban_subject_idx").on(table.subjectType, table.subject),
    index("risk_ban_expires_idx").on(table.expiresAt),
  ],
);

/** 风控事件：只记封禁/解封/白名单变更，不记每次失败信号。 */
export const riskEvent = sqliteTable(
  "risk_event",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind", {
      enum: ["ban", "lift", "whitelist-add", "whitelist-remove"],
    }).notNull(),
    subjectType: text("subject_type", { enum: ["ip", "user"] }).notNull(),
    subject: text("subject").notNull(),
    rule: text("rule"),
    detail: text("detail"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("risk_event_created_idx").on(table.createdAt)],
);

/** 白名单：里面的 IP/账号永不自动封禁。 */
export const riskWhitelist = sqliteTable(
  "risk_whitelist",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    subjectType: text("subject_type", { enum: ["ip", "user"] }).notNull(),
    subject: text("subject").notNull(),
    note: text("note"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("risk_whitelist_subject_idx").on(table.subjectType, table.subject),
  ],
);
