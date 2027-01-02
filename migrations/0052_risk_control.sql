-- 风控系统：自动封禁。只在触发阈值/管理员操作时写，普通请求零写入。
CREATE TABLE `risk_ban` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`subject_type` text NOT NULL,
	`subject` text NOT NULL,
	`rule` text NOT NULL,
	`reason` text NOT NULL,
	`level` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`lifted_at` integer,
	`lifted_by` text
);
--> statement-breakpoint
CREATE INDEX `risk_ban_subject_idx` ON `risk_ban` (`subject_type`,`subject`);
--> statement-breakpoint
CREATE INDEX `risk_ban_expires_idx` ON `risk_ban` (`expires_at`);
--> statement-breakpoint
CREATE TABLE `risk_event` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`subject_type` text NOT NULL,
	`subject` text NOT NULL,
	`rule` text,
	`detail` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `risk_event_created_idx` ON `risk_event` (`created_at`);
--> statement-breakpoint
CREATE TABLE `risk_whitelist` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`subject_type` text NOT NULL,
	`subject` text NOT NULL,
	`note` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `risk_whitelist_subject_idx` ON `risk_whitelist` (`subject_type`,`subject`);
