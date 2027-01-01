import { mysqlTable, index, varchar } from "drizzle-orm/mysql-core";
import {
  timestampMs,
  boolCol,
  bigintCol,
  varchar191,
  longText,
} from "./columns";
import { user } from "./auth.table";

/**
 * Built-in shop (/shop, admin /admin/shop): the former fk.chengbuwan.com
 * card shop merged into the blog (2026-12-22). Virtual goods deliver by
 * card pool, fixed content, or manual fulfilment; physical goods ship
 * with a tracking number. Prices are CNY fen; payment is Waffo Pancake
 * on the generic product with a per-order price snapshot, open to
 * mainland-China IPs (unlike subscriptions).
 */

export const shopCategory = mysqlTable(
  "shop_category",
  {
    id: bigintCol("id").primaryKey().autoincrement(),
    name: longText("name").notNull(),
    slug: varchar191("slug").notNull().unique(),
    sort: bigintCol("sort").notNull().default(0),
    status: varchar("status", { length: 191, enum: ["active", "hidden"] })
      .notNull()
      .default("active"),
    createdAt: timestampMs("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("shop_category_sort_idx").on(table.status, table.sort)],
);

export const shopProduct = mysqlTable(
  "shop_product",
  {
    id: bigintCol("id").primaryKey().autoincrement(),
    categoryId: bigintCol("category_id").references(() => shopCategory.id, {
      onDelete: "set null",
    }),
    name: longText("name").notNull(),
    slug: varchar191("slug").notNull().unique(),
    subtitle: longText("subtitle"),
    /** Plain text / simple HTML written by the admin. */
    description: longText("description"),
    cover: longText("cover"),
    priceFen: bigintCol("price_fen").notNull(),
    originalPriceFen: bigintCol("original_price_fen"),
    type: varchar("type", { length: 191, enum: ["virtual", "physical"] })
      .notNull()
      .default("virtual"),
    /** virtual: card pool / fixed content / manual; physical: express. */
    deliveryType: varchar("delivery_type", {
      length: 191,
      enum: ["card", "fixed", "manual", "express"],
    })
      .notNull()
      .default("fixed"),
    fixedContent: longText("fixed_content"),
    /** null = unlimited (fixed content). Card stock is the pool size. */
    stock: bigintCol("stock"),
    shippingFeeFen: bigintCol("shipping_fee_fen").notNull().default(0),
    minBuy: bigintCol("min_buy").notNull().default(1),
    maxBuy: bigintCol("max_buy").notNull().default(99),
    purchaseNote: longText("purchase_note"),
    status: varchar("status", {
      length: 191,
      enum: ["draft", "active", "inactive"],
    })
      .notNull()
      .default("draft"),
    sort: bigintCol("sort").notNull().default(0),
    salesCount: bigintCol("sales_count").notNull().default(0),
    createdAt: timestampMs("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: timestampMs("updated_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("shop_product_status_sort_idx").on(table.status, table.sort),
    index("shop_product_category_idx").on(table.categoryId),
  ],
);

/** Card-secret pool for deliveryType=card products. */
export const shopCard = mysqlTable(
  "shop_card",
  {
    id: bigintCol("id").primaryKey().autoincrement(),
    productId: bigintCol("product_id")
      .notNull()
      .references(() => shopProduct.id, { onDelete: "cascade" }),
    content: varchar191("content").notNull(),
    status: varchar("status", {
      length: 191,
      enum: ["unused", "sold", "disabled"],
    })
      .notNull()
      .default("unused"),
    orderId: varchar191("order_id"),
    soldAt: timestampMs("sold_at"),
    createdAt: timestampMs("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("shop_card_product_status_idx").on(table.productId, table.status),
    index("shop_card_order_idx").on(table.orderId),
  ],
);

export const shopCoupon = mysqlTable("shop_coupon", {
  id: bigintCol("id").primaryKey().autoincrement(),
  code: varchar191("code").notNull().unique(),
  /** percent: value = percent off (10 = 10% off); fixed: value = fen off. */
  type: varchar("type", { length: 191, enum: ["percent", "fixed"] }).notNull(),
  value: bigintCol("value").notNull(),
  minAmountFen: bigintCol("min_amount_fen").notNull().default(0),
  maxUses: bigintCol("max_uses"),
  usedCount: bigintCol("used_count").notNull().default(0),
  expiresAt: timestampMs("expires_at"),
  active: boolCol("active").notNull().default(true),
  createdAt: timestampMs("created_at")
    .notNull()
    .$defaultFn(() => new Date()),
});

export const shopOrder = mysqlTable(
  "shop_order",
  {
    /** Merchant order number, also the Waffo external id. */
    id: varchar191("id").primaryKey(),
    userId: varchar191("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    productId: bigintCol("product_id").references(() => shopProduct.id, {
      onDelete: "set null",
    }),
    productName: varchar191("product_name").notNull(),
    productType: varchar("product_type", {
      length: 191,
      enum: ["virtual", "physical"],
    })
      .notNull()
      .default("virtual"),
    deliveryType: varchar("delivery_type", {
      length: 191,
      enum: ["card", "fixed", "manual", "express"],
    }).notNull(),
    unitPriceFen: bigintCol("unit_price_fen").notNull(),
    quantity: bigintCol("quantity").notNull(),
    /** Goods total after coupon, plus shipping: what Waffo charges. */
    amountFen: bigintCol("amount_fen").notNull(),
    discountFen: bigintCol("discount_fen").notNull().default(0),
    shippingFen: bigintCol("shipping_fen").notNull().default(0),
    couponCode: varchar191("coupon_code"),
    status: varchar("status", {
      length: 191,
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
    contactEmail: longText("contact_email"),
    /** Physical goods: {name, phone, region, address} JSON snapshot. */
    addressJson: longText("address_json"),
    buyerNote: longText("buyer_note"),
    /** Virtual delivery payload shown to the buyer after payment. */
    deliveryContent: longText("delivery_content"),
    trackingCompany: longText("tracking_company"),
    trackingNo: longText("tracking_no"),
    providerRef: longText("provider_ref"),
    createdAt: timestampMs("created_at")
      .notNull()
      .$defaultFn(() => new Date()),
    paidAt: timestampMs("paid_at"),
    deliveredAt: timestampMs("delivered_at"),
  },
  (table) => [
    index("shop_order_user_idx").on(table.userId, table.createdAt),
    index("shop_order_status_idx").on(table.status, table.createdAt),
  ],
);
