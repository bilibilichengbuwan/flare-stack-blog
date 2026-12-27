import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth.table";

/**
 * User-issued keys for the public OpenAI-compatible AI API
 * (/v1/chat/completions). Deliberately separate from the Better Auth
 * apiKey table: those keys act as the issuing admin for content
 * management, while these only spend the owner's AI quota. Only the
 * SHA-256 hash is stored; the plaintext (sk-cbw-…) is shown once.
 */
export const aiApiKey = sqliteTable(
  "ai_api_key",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    /** First characters, for display in the profile list only. */
    keyPrefix: text("key_prefix").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  },
  (table) => [index("ai_api_key_user_idx").on(table.userId, table.createdAt)],
);
