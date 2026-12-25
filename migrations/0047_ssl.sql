-- Free SSL (/ssl): blog-side ownership map for freessl orders.
-- Issuance stays in the freessl Worker; this table only records which
-- blog user owns which freessl order, with a cached status for listing.
CREATE TABLE `ssl_order` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `owner_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `freessl_order_id` text NOT NULL,
  `domains` text NOT NULL,
  `ca` text NOT NULL,
  `method` text NOT NULL,
  `key_type` text NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `error` text,
  `key_saved` integer DEFAULT 0 NOT NULL,
  `issued_at` integer,
  `expires_at` integer,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ssl_order_freessl_order_id_unique` ON `ssl_order` (`freessl_order_id`);
--> statement-breakpoint
CREATE INDEX `ssl_order_owner_idx` ON `ssl_order` (`owner_id`, `created_at`);
