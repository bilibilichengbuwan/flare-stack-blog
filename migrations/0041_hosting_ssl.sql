-- Custom-domain SSL (freessl automation): per-site cert state.
CREATE TABLE `hosted_site_cert` (
	`site_id` integer PRIMARY KEY NOT NULL,
	`domain` text NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'none' NOT NULL,
	`freessl_order_id` text,
	`challenge_token` text,
	`challenge_content` text,
	`cert_pem` text,
	`key_enc` text,
	`expires_at` integer,
	`force_https` integer DEFAULT false NOT NULL,
	`error` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `hosted_site`(`id`) ON UPDATE no action ON DELETE cascade
);
