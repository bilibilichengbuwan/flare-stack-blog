-- Subscription waitlist (regions where paid plans are not offered yet).
CREATE TABLE `billing_waitlist` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`email` text NOT NULL,
	`user_id` text,
	`region` text,
	`created_at` integer NOT NULL,
	`notified_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `billing_waitlist_email_unique` ON `billing_waitlist` (`email`);
--> statement-breakpoint
CREATE INDEX `billing_waitlist_created_idx` ON `billing_waitlist` (`created_at`);
