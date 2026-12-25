-- SSL issuance moved into the blog Worker (freessl standalone site retired).
CREATE TABLE IF NOT EXISTS `ssl_acme_account` (
  `id` text PRIMARY KEY NOT NULL,
  `kid` text NOT NULL,
  `jwk_enc` text NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ssl_acme_order` (
  `id` text PRIMARY KEY NOT NULL,
  `ca` text NOT NULL,
  `domains` text NOT NULL,
  `method` text NOT NULL,
  `key_type` text NOT NULL,
  `status` text NOT NULL,
  `error` text,
  `order_url` text,
  `finalize_url` text,
  `authz_json` text,
  `csr` text,
  `key_enc` text,
  `cert_chain` text,
  `issued_at` integer,
  `expires_at` integer,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ssl_acme_order_status_idx` ON `ssl_acme_order` (`status`, `created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `ssl_secret` (
  `key` text PRIMARY KEY NOT NULL,
  `value_enc` text NOT NULL,
  `updated_at` integer NOT NULL
);
