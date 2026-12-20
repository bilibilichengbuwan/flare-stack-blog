-- Ban/unban audit log: who acted, on whom, when, and the typed reason.
-- The current ban lives on `user` (banned / ban_reason from the Better
-- Auth admin plugin); this table keeps the history an unban would erase.
CREATE TABLE `user_ban_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`reason` text,
	`email_sent` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `user_ban_log_userId_idx` ON `user_ban_log` (`user_id`);
--> statement-breakpoint
CREATE INDEX `user_ban_log_createdAt_idx` ON `user_ban_log` (`created_at`);
