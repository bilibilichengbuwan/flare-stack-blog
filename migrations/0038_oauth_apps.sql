-- OAuth applications registry: apps become rows the admin manages
-- (create/edit/disable/delete), seeded with the existing 欲蓝浏览器
-- public client so its client_id/redirect keep working unchanged.
-- owner_user_id + status (pending/approved/rejected) reserve the shape
-- for opening app creation to regular users later; admin-created apps
-- are approved. Client secrets are stored only as SHA-256 hashes.
CREATE TABLE `oauth_app` (
	`client_id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`icon_url` text,
	`description` text,
	`redirect_uris` text NOT NULL,
	`scopes` text NOT NULL,
	`is_public` integer DEFAULT true NOT NULL,
	`client_secret_hash` text,
	`owner_user_id` text,
	`status` text DEFAULT 'approved' NOT NULL,
	`disabled` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `oauth_app_ownerUserId_idx` ON `oauth_app` (`owner_user_id`);
--> statement-breakpoint
INSERT INTO `oauth_app` (`client_id`, `name`, `icon_url`, `description`, `redirect_uris`, `scopes`, `is_public`, `client_secret_hash`, `owner_user_id`, `status`, `disabled`, `created_at`, `updated_at`)
VALUES ('yulan-browser', '欲蓝浏览器', NULL, '欲蓝浏览器 Android 应用，登录博客账号共用 AI 额度。', '["yulanbrowser://oauth/callback"]', 'ai profile', 1, NULL, NULL, 'approved', 0, 1797741600000, 1797741600000);
