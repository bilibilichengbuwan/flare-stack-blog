-- Keys for the public OpenAI-compatible AI API (/v1/chat/completions).
-- Separate from the Better Auth apiKey table on purpose: those keys act
-- as the issuing admin, these only spend the owner's AI quota. Only
-- SHA-256 hashes are stored; plaintext is shown to the owner once.
CREATE TABLE `ai_api_key` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `name` text NOT NULL,
  `key_hash` text NOT NULL UNIQUE,
  `key_prefix` text NOT NULL,
  `created_at` integer NOT NULL,
  `last_used_at` integer,
  `revoked_at` integer
);
--> statement-breakpoint
CREATE INDEX `ai_api_key_user_idx` ON `ai_api_key` (`user_id`, `created_at`);
