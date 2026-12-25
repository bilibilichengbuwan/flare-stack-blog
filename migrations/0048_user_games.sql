-- User-submitted mini games (/games): metadata + review state.
-- The single-file HTML lives in R2 (games/<slug>.html), served
-- sandboxed; only status='approved' is listed or playable.
CREATE TABLE `user_game` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `slug` text NOT NULL,
  `owner_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `author_name` text NOT NULL,
  `name` text NOT NULL,
  `line` text NOT NULL,
  `r2_key` text NOT NULL,
  `size_bytes` integer NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `review_reason` text,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_game_slug_unique` ON `user_game` (`slug`);
--> statement-breakpoint
CREATE INDEX `user_game_status_idx` ON `user_game` (`status`, `created_at`);
--> statement-breakpoint
CREATE INDEX `user_game_owner_idx` ON `user_game` (`owner_id`, `created_at`);
