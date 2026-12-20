-- Free PHP hosting (/hosting): site metadata lives here, files and
-- MySQL databases live on the Europe server (Altare). Status flow:
-- pending (moderation) -> active | rejected; disabled is admin-only.
CREATE TABLE `hosted_site` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`owner_id` text NOT NULL,
	`status` text NOT NULL,
	`review_reason` text,
	`size_bytes` integer DEFAULT 0 NOT NULL,
	`file_count` integer DEFAULT 0 NOT NULL,
	`views` integer DEFAULT 0 NOT NULL,
	`custom_domain` text,
	`domain_status` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hosted_site_slug_unique` ON `hosted_site` (`slug`);
--> statement-breakpoint
CREATE UNIQUE INDEX `hosted_site_domain_unique` ON `hosted_site` (`custom_domain`);
--> statement-breakpoint
CREATE INDEX `hosted_site_owner_idx` ON `hosted_site` (`owner_id`);
--> statement-breakpoint
CREATE TABLE `moderation_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`slug` text NOT NULL,
	`owner_id` text NOT NULL,
	`verdict` text NOT NULL,
	`category` text,
	`detail` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `moderation_log_owner_idx` ON `moderation_log` (`owner_id`, `created_at`);
--> statement-breakpoint
CREATE TABLE `hosting_meta` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
