-- Return-visit claim for unclaimed freessl-era certificates: the old
-- site keyed orders by a browser device id (localStorage cbw_device_id
-- on freessl.chengbuwan.com). Only SHA-256 hashes of device ids are
-- stored here; claim tokens are likewise stored hashed, single-use,
-- short-lived. Plaintext device ids never touch the database.
CREATE TABLE `ssl_device_claim` (
  `device_hash` text NOT NULL,
  `order_id` integer NOT NULL REFERENCES `ssl_order`(`id`) ON DELETE CASCADE,
  `created_at` integer NOT NULL,
  PRIMARY KEY (`device_hash`, `order_id`)
);
--> statement-breakpoint
CREATE TABLE `ssl_claim_token` (
  `token_hash` text PRIMARY KEY NOT NULL,
  `device_hash` text NOT NULL,
  `expires_at` integer NOT NULL,
  `used_at` integer,
  `created_at` integer NOT NULL
);
