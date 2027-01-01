import { mysqlTable, index } from "drizzle-orm/mysql-core";
import { timestampMs, varchar191, longText } from "./columns";
import { user } from "./auth.table";

/**
 * User-issued keys for the public OpenAI-compatible AI API
 * (/v1/chat/completions). Deliberately separate from the Better Auth
 * apiKey table: those keys act as the issuing admin for content
 * management, while these only spend the owner's AI quota. Only the
 * SHA-256 hash is stored; the plaintext (sk-cbw-…) is shown once.
 */
export const aiApiKey = mysqlTable(
  "ai_api_key",
  {
    id: varchar191("id").primaryKey(),
    userId: varchar191("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: longText("name").notNull(),
    keyHash: varchar191("key_hash").notNull().unique(),
    /** First characters, for display in the profile list only. */
    keyPrefix: longText("key_prefix").notNull(),
    createdAt: timestampMs("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
    lastUsedAt: timestampMs("last_used_at"),
    revokedAt: timestampMs("revoked_at"),
  },
  (table) => [index("ai_api_key_user_idx").on(table.userId, table.createdAt)],
);
