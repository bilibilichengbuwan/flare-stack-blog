import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth.table";

/**
 * Built-in shop (/shop, admin /admin/shop): the former fk.chengbuwan.com
 * card shop merged into the blog (2026-12-22). Virtual goods deliver by
 * card pool, fixed content, or manual fulfilment; physical goods ship
 * with a tracking number. Prices are CNY fen; payment is Waffo Pancake
 * on the generic product with a per-order price snapshot, open to
 * mainland-China IPs (unlike subscriptions).
 */

export const shopCategory = sqliteTable(
  "shop_category",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    sort: integer("sort").notNull().default(0),
    status: text("status", { enum: ["active", "hidden"] })
      .notNull()
      .default("active"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("shop_category_sort_idx").on(table.status, table.sort)],
);

export const shopProduct = sqliteTable(
  "shop_product",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    categoryId: integer("category_id").references(() => shopCategory.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    subtitle: text("subtitle"),
    /** Plain text / simple HTML written by the admin. */
    description: text("description"),
    cover: text("cover"),
    priceFen: integer("price_fen").notNull(),
    originalPriceFen: integer("original_price_fen"),
    type: text("type", { enum: ["virtual", "physical"] })
      .notNull()
      .default("virtual"),
    /** virtual: card pool / fixed content / manual; physical: express. */
    deliveryType: text("delivery_type", {
      enum: ["card", "fixed", "manual", "express"],
    })
      .notNull()
      .default("fixed"),
    fixedContent: text("fixed_content"),
    /** null = unlimited (fixed content). Card stock is the pool size. */
    stock: integer("stock"),
    shippingFeeFen: integer("shipping_fee_fen").notNull().default(0),
    minBuy: integer("min_buy").notNull().default(1),
    maxBuy: integer("max_buy").notNull().default(99),
    purchaseNote: text("purchase_note"),
    status: text("status", { enum: ["draft", "active", "inactive"] })
      .notNull()
      .default("draft"),
    sort: integer("sort").notNull().default(0),
    salesCount: integer("sales_count").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("shop_product_status_sort_idx").on(table.status, table.sort),
    index("shop_product_category_idx").on(table.categoryId),
  ],
);

/** Card-secret pool for deliveryType=card products. */
export const shopCard = sqliteTable(
  "shop_card",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    productId: integer("product_id")
      .notNull()
      .references(() => shopProduct.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    status: text("status", { enum: ["unused", "sold", "disabled"] })
      .notNull()
      .default("unused"),
    orderId: text("order_id"),
    soldAt: integer("sold_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("shop_card_product_status_idx").on(table.productId, table.status),
    index("shop_card_order_idx").on(table.orderId),
  ],
);

export const shopCoupon = sqliteTable("shop_coupon", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull().unique(),
  /** percent: value = percent off (10 = 10% off); fixed: value = fen off. */
  type: text("type", { enum: ["percent", "fixed"] }).notNull(),
  value: integer("value").notNull(),
  minAmountFen: integer("min_amount_fen").notNull().default(0),
  maxUses: integer("max_uses"),
  usedCount: integer("used_count").notNull().default(0),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const shopOrder = sqliteTable(
  "shop_order",
  {
    /** Merchant order number, also the Waffo external id. */
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    productId: integer("product_id").references(() => shopProduct.id, {
      onDelete: "set null",
    }),
    productName: text("product_name").notNull(),
    productType: text("product_type", { enum: ["virtual", "physical"] })
      .notNull()
      .default("virtual"),
    deliveryType: text("delivery_type", {
      enum: ["card", "fixed", "manual", "express"],
    }).notNull(),
    unitPriceFen: integer("unit_price_fen").notNull(),
    quantity: integer("quantity").notNull(),
    /** Goods total after coupon, plus shipping: what Waffo charges. */
    amountFen: integer("amount_fen").notNull(),
    discountFen: integer("discount_fen").notNull().default(0),
    shippingFen: integer("shipping_fen").notNull().default(0),
    couponCode: text("coupon_code"),
    status: text("status", {
      enum: [
        "pending",
        "paid",
        "delivered",
        "shipped",
        "completed",
        "closed",
        "refunded",
      ],
    })
      .notNull()
      .default("pending"),
    contactEmail: text("contact_email"),
    /** Physical goods: {name, phone, region, address} JSON snapshot. */
    addressJson: text("address_json"),
    buyerNote: text("buyer_note"),
    /** Virtual delivery payload shown to the buyer after payment. */
    deliveryContent: text("delivery_content"),
    trackingCompany: text("tracking_company"),
    trackingNo: text("tracking_no"),
    providerRef: text("provider_ref"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    paidAt: integer("paid_at", { mode: "timestamp_ms" }),
    deliveredAt: integer("delivered_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("shop_order_user_idx").on(table.userId, table.createdAt),
    index("shop_order_status_idx").on(table.status, table.createdAt),
  ],
);
