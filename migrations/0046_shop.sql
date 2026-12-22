-- Built-in shop (/shop): fk.chengbuwan.com card shop merged into the
-- blog. Virtual (card pool / fixed content / manual) and physical
-- (express) goods, coupons, CNY fen prices, Waffo payment.
CREATE TABLE `shop_category` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `name` text NOT NULL,
  `slug` text NOT NULL,
  `sort` integer DEFAULT 0 NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shop_category_slug_unique` ON `shop_category` (`slug`);
--> statement-breakpoint
CREATE INDEX `shop_category_sort_idx` ON `shop_category` (`status`, `sort`);
--> statement-breakpoint
CREATE TABLE `shop_product` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `category_id` integer REFERENCES `shop_category`(`id`) ON DELETE SET NULL,
  `name` text NOT NULL,
  `slug` text NOT NULL,
  `subtitle` text,
  `description` text,
  `cover` text,
  `price_fen` integer NOT NULL,
  `original_price_fen` integer,
  `type` text DEFAULT 'virtual' NOT NULL,
  `delivery_type` text DEFAULT 'fixed' NOT NULL,
  `fixed_content` text,
  `stock` integer,
  `shipping_fee_fen` integer DEFAULT 0 NOT NULL,
  `min_buy` integer DEFAULT 1 NOT NULL,
  `max_buy` integer DEFAULT 99 NOT NULL,
  `purchase_note` text,
  `status` text DEFAULT 'draft' NOT NULL,
  `sort` integer DEFAULT 0 NOT NULL,
  `sales_count` integer DEFAULT 0 NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shop_product_slug_unique` ON `shop_product` (`slug`);
--> statement-breakpoint
CREATE INDEX `shop_product_status_sort_idx` ON `shop_product` (`status`, `sort`);
--> statement-breakpoint
CREATE INDEX `shop_product_category_idx` ON `shop_product` (`category_id`);
--> statement-breakpoint
CREATE TABLE `shop_card` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `product_id` integer NOT NULL REFERENCES `shop_product`(`id`) ON DELETE CASCADE,
  `content` text NOT NULL,
  `status` text DEFAULT 'unused' NOT NULL,
  `order_id` text,
  `sold_at` integer,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `shop_card_product_status_idx` ON `shop_card` (`product_id`, `status`);
--> statement-breakpoint
CREATE INDEX `shop_card_order_idx` ON `shop_card` (`order_id`);
--> statement-breakpoint
CREATE TABLE `shop_coupon` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `code` text NOT NULL,
  `type` text NOT NULL,
  `value` integer NOT NULL,
  `min_amount_fen` integer DEFAULT 0 NOT NULL,
  `max_uses` integer,
  `used_count` integer DEFAULT 0 NOT NULL,
  `expires_at` integer,
  `active` integer DEFAULT 1 NOT NULL,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shop_coupon_code_unique` ON `shop_coupon` (`code`);
--> statement-breakpoint
CREATE TABLE `shop_order` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `product_id` integer REFERENCES `shop_product`(`id`) ON DELETE SET NULL,
  `product_name` text NOT NULL,
  `product_type` text DEFAULT 'virtual' NOT NULL,
  `delivery_type` text NOT NULL,
  `unit_price_fen` integer NOT NULL,
  `quantity` integer NOT NULL,
  `amount_fen` integer NOT NULL,
  `discount_fen` integer DEFAULT 0 NOT NULL,
  `shipping_fen` integer DEFAULT 0 NOT NULL,
  `coupon_code` text,
  `status` text DEFAULT 'pending' NOT NULL,
  `contact_email` text,
  `address_json` text,
  `buyer_note` text,
  `delivery_content` text,
  `tracking_company` text,
  `tracking_no` text,
  `provider_ref` text,
  `created_at` integer NOT NULL,
  `paid_at` integer,
  `delivered_at` integer
);
--> statement-breakpoint
CREATE INDEX `shop_order_user_idx` ON `shop_order` (`user_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX `shop_order_status_idx` ON `shop_order` (`status`, `created_at`);
