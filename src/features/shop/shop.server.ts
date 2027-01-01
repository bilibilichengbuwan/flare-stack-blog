import { and, asc, desc, eq, inArray, like, lt, or, sql } from "drizzle-orm";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { user as userTable } from "@/lib/db/tidb/auth.table";
import {
  shopCard,
  shopCategory,
  shopCoupon,
  shopOrder,
  shopProduct,
} from "@/lib/db/tidb/shop.table";
import {
  readBillingConfigValue,
  WAFFO_GENERIC_PRODUCT_KEY,
  waffoClient,
  waffoConfigWithProducts,
} from "@/features/billing/billing.server";
import { parseDisplayAmountToCents } from "@/features/billing/billing-core";
import { getRateLimiter } from "@/lib/do/rate-limiter-binding";
import {
  couponDiscount,
  fenToAmount,
  newShopOrderId,
  parseYuanToFen,
  SHOP_ORDER_TTL_MS,
  slugify,
} from "./shop-core";

/**
 * Built-in shop API (/api/shop/*). The fk.chengbuwan.com card shop
 * merged into the blog 2026-12-22; the ZJMF v10 shop is retired.
 * Unlike subscriptions, the shop is open to mainland-China IPs.
 * Payment: Waffo generic product + per-order CNY priceSnapshot;
 * fulfilment runs from the billing webhook (metadata.source=blog-shop)
 * after RSA verification there plus a GraphQL double-confirm here.
 */

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}
function fail(message: string, status = 400): Response {
  return json({ error: message }, status);
}
function originOk(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

interface SessionUser {
  id: string;
  role: string | null;
  email: string | null;
  name: string | null;
}

async function requireUser(
  request: Request,
  env: Env,
): Promise<SessionUser | Response> {
  try {
    const db = getDb(env);
    const auth = getAuth({ db, env });
    const session = await auth.api.getSession({ headers: request.headers });
    const userId = session?.user?.id;
    if (!userId)
      return json({ error: "请先登录。", code: "LOGIN_REQUIRED" }, 401);
    const row = await db.query.user.findFirst({
      where: eq(userTable.id, userId),
      columns: {
        role: true,
        email: true,
        name: true,
        banned: true,
        banReason: true,
        banExpires: true,
      },
    });
    if (
      row?.banned &&
      !(row.banExpires && row.banExpires.getTime() < Date.now())
    ) {
      return json(
        {
          error: `您的账号已被封禁。理由：${row.banReason?.trim() || "违反服务条款"}`,
          code: "BANNED_USER",
        },
        403,
      );
    }
    return {
      id: userId,
      role: row?.role ?? null,
      email: row?.email ?? null,
      name: row?.name ?? null,
    };
  } catch {
    return json({ error: "请先登录。", code: "LOGIN_REQUIRED" }, 401);
  }
}

async function requireAdmin(
  request: Request,
  env: Env,
): Promise<SessionUser | Response> {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  if (user.role !== "admin") return fail("需要管理员权限。", 403);
  return user;
}

type ProductRow = typeof shopProduct.$inferSelect;
type OrderRow = typeof shopOrder.$inferSelect;

async function cardStock(env: Env, productId: number): Promise<number> {
  const db = getDb(env);
  const rows = await db
    .select({ n: sql<number>`count(*)` })
    .from(shopCard)
    .where(
      and(eq(shopCard.productId, productId), eq(shopCard.status, "unused")),
    );
  return rows[0]?.n ?? 0;
}

async function publicProduct(env: Env, p: ProductRow) {
  const stock =
    p.deliveryType === "card" ? await cardStock(env, p.id) : p.stock;
  return {
    id: p.id,
    categoryId: p.categoryId,
    name: p.name,
    slug: p.slug,
    subtitle: p.subtitle,
    description: p.description,
    cover: p.cover,
    priceFen: p.priceFen,
    originalPriceFen: p.originalPriceFen,
    type: p.type,
    deliveryType: p.deliveryType,
    stock,
    shippingFeeFen: p.shippingFeeFen,
    minBuy: p.minBuy,
    maxBuy: p.maxBuy,
    purchaseNote: p.purchaseNote,
    salesCount: p.salesCount,
  };
}

function publicOrder(o: OrderRow) {
  return {
    id: o.id,
    productId: o.productId,
    productName: o.productName,
    productType: o.productType,
    deliveryType: o.deliveryType,
    unitPriceFen: o.unitPriceFen,
    quantity: o.quantity,
    amountFen: o.amountFen,
    discountFen: o.discountFen,
    shippingFen: o.shippingFen,
    couponCode: o.couponCode,
    status: o.status,
    contactEmail: o.contactEmail,
    address: o.addressJson ? JSON.parse(o.addressJson) : null,
    buyerNote: o.buyerNote,
    deliveryContent:
      o.status === "pending" || o.status === "closed"
        ? null
        : o.deliveryContent,
    trackingCompany: o.trackingCompany,
    trackingNo: o.trackingNo,
    createdAt: o.createdAt.getTime(),
    paidAt: o.paidAt?.getTime() ?? null,
    deliveredAt: o.deliveredAt?.getTime() ?? null,
  };
}

// ------------------------------------------------------------------ public

async function handleProducts(request: Request, env: Env) {
  const url = new URL(request.url);
  const db = getDb(env);
  const categories = await db.query.shopCategory.findMany({
    where: eq(shopCategory.status, "active"),
    orderBy: [asc(shopCategory.sort), asc(shopCategory.id)],
  });
  const q = url.searchParams.get("q")?.trim();
  const cat = url.searchParams.get("category")?.trim();
  const conditions = [eq(shopProduct.status, "active")];
  if (cat) {
    const found = categories.find((c) => c.slug === cat);
    conditions.push(eq(shopProduct.categoryId, found?.id ?? -1));
  }
  if (q)
    conditions.push(
      or(
        like(shopProduct.name, `%${q}%`),
        like(shopProduct.subtitle, `%${q}%`),
      )!,
    );
  const rows = await db.query.shopProduct.findMany({
    where: and(...conditions),
    orderBy: [asc(shopProduct.sort), desc(shopProduct.id)],
    limit: 200,
  });
  return json({
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
    })),
    products: await Promise.all(rows.map((p) => publicProduct(env, p))),
  });
}

async function handleProduct(env: Env, slug: string) {
  const db = getDb(env);
  const row = await db.query.shopProduct.findFirst({
    where: and(eq(shopProduct.slug, slug), eq(shopProduct.status, "active")),
  });
  if (!row) return fail("商品不存在或已下架。", 404);
  return json({ product: await publicProduct(env, row) });
}

// ------------------------------------------------------------------ orders

async function createCheckout(
  env: Env,
  order: OrderRow,
  buyerEmail: string | null,
): Promise<string | null> {
  const config = await waffoConfigWithProducts(env);
  const productId = await readBillingConfigValue(
    env,
    WAFFO_GENERIC_PRODUCT_KEY,
  ).catch(() => null);
  if (!config || !productId) return null;
  const client = await waffoClient(config);
  const { TaxCategory } = await import("@waffo/pancake-ts");
  const result = await client.checkout.anonymous.create({
    productId,
    currency: "CNY",
    priceSnapshot: {
      amount: fenToAmount(order.amountFen),
      // Waffo has no physical-goods tax category; digital_goods is
      // the closest available for both kinds.
      taxCategory: TaxCategory.DigitalGoods,
    },
    successUrl: "https://www.chengbuwan.com/shop/orders?paid=1",
    buyerEmail: buyerEmail?.includes("@") ? buyerEmail : undefined,
    orderMerchantExternalId: order.id,
    metadata: {
      source: "blog-shop",
      externalId: order.id,
      userId: order.userId,
    },
  });
  return result.checkoutUrl;
}

/** Deliver a paid order exactly once (pending -> paid gate by caller). */
async function deliverPaidOrder(env: Env, order: OrderRow): Promise<void> {
  const db = getDb(env);
  const now = new Date();
  let deliveryContent: string | null = null;
  let status: OrderRow["status"] = "paid";
  if (order.deliveryType === "card" && order.productId) {
    const cards = await db.query.shopCard.findMany({
      where: and(
        eq(shopCard.productId, order.productId),
        eq(shopCard.status, "unused"),
      ),
      orderBy: [asc(shopCard.id)],
      limit: order.quantity,
    });
    if (cards.length >= order.quantity) {
      await db
        .update(shopCard)
        .set({ status: "sold", orderId: order.id, soldAt: now })
        .where(
          inArray(
            shopCard.id,
            cards.map((c) => c.id),
          ),
        );
      deliveryContent = cards.map((c) => c.content).join("\n");
      status = "delivered";
    }
    // Short pool: stays "paid" for manual handling in admin.
  } else if (order.deliveryType === "fixed" && order.productId) {
    const product = await db.query.shopProduct.findFirst({
      where: eq(shopProduct.id, order.productId),
      columns: { fixedContent: true },
    });
    deliveryContent = product?.fixedContent ?? null;
    status = "delivered";
  }
  // manual / express stay "paid" until admin ships/delivers.
  await db
    .update(shopOrder)
    .set({
      status,
      deliveryContent,
      deliveredAt: status === "delivered" ? now : null,
    })
    .where(eq(shopOrder.id, order.id));
  if (order.productId) {
    await db
      .update(shopProduct)
      .set({ salesCount: sql`${shopProduct.salesCount} + ${order.quantity}` })
      .where(eq(shopProduct.id, order.productId));
    if (order.deliveryType !== "card") {
      await db
        .update(shopProduct)
        .set({
          stock: sql`CASE WHEN ${shopProduct.stock} IS NULL THEN NULL WHEN ${shopProduct.stock} - ${order.quantity} < 0 THEN 0 ELSE ${shopProduct.stock} - ${order.quantity} END`,
        })
        .where(eq(shopProduct.id, order.productId));
    }
  }
}

async function handleCreateOrder(request: Request, env: Env) {
  if (!originOk(request)) return fail("请求来源不正确。", 403);
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  const limiter = await getRateLimiter(`shop-order:${user.id}`);
  const limit = await limiter.checkLimit({ capacity: 10, interval: "1h" });
  if (!limit.allowed) return fail("操作太频繁，稍后再试。", 429);

  const body = (await request.json().catch(() => null)) as {
    productId?: unknown;
    quantity?: unknown;
    couponCode?: unknown;
    contactEmail?: unknown;
    buyerNote?: unknown;
    address?: {
      name?: unknown;
      phone?: unknown;
      region?: unknown;
      address?: unknown;
    };
  } | null;
  const productId = Number(body?.productId);
  if (!Number.isInteger(productId)) return fail("商品不对。");
  const db = getDb(env);
  const product = await db.query.shopProduct.findFirst({
    where: and(eq(shopProduct.id, productId), eq(shopProduct.status, "active")),
  });
  if (!product) return fail("商品不存在或已下架。", 404);

  const quantity = Math.floor(Number(body?.quantity ?? 1));
  if (
    !Number.isFinite(quantity) ||
    quantity < product.minBuy ||
    quantity > product.maxBuy
  )
    return fail(`购买数量需在 ${product.minBuy}–${product.maxBuy} 之间。`);
  const stock =
    product.deliveryType === "card"
      ? await cardStock(env, product.id)
      : product.stock;
  if (stock !== null && stock < quantity)
    return fail(stock <= 0 ? "已售罄。" : `库存只剩 ${stock}。`, 409);

  let addressJson: string | null = null;
  if (product.type === "physical") {
    const a = body?.address ?? {};
    const name = String(a.name ?? "").trim();
    const phone = String(a.phone ?? "").trim();
    const region = String(a.region ?? "").trim();
    const address = String(a.address ?? "").trim();
    if (!name || !/^[\d+\-\s]{6,20}$/.test(phone) || !region || !address)
      return fail("实物商品请填完整的收货人、手机号、地区和详细地址。");
    addressJson = JSON.stringify({ name, phone, region, address });
  }

  const goodsFen = product.priceFen * quantity;
  let discountFen = 0;
  let couponCode: string | null = null;
  const rawCoupon =
    typeof body?.couponCode === "string" ? body.couponCode.trim() : "";
  if (rawCoupon) {
    const coupon = await db.query.shopCoupon.findFirst({
      where: eq(shopCoupon.code, rawCoupon),
    });
    if (!coupon) return fail("优惠券不存在。");
    const result = couponDiscount(
      {
        type: coupon.type,
        value: coupon.value,
        minAmountFen: coupon.minAmountFen,
        maxUses: coupon.maxUses,
        usedCount: coupon.usedCount,
        expiresAt: coupon.expiresAt?.getTime() ?? null,
        active: coupon.active,
      },
      goodsFen,
      Date.now(),
    );
    if ("error" in result) return fail(result.error);
    discountFen = result.discountFen;
    couponCode = coupon.code;
  }
  const shippingFen = product.type === "physical" ? product.shippingFeeFen : 0;
  const amountFen = Math.max(0, goodsFen - discountFen) + shippingFen;

  // Lazy-close this user's stale pending orders.
  await db
    .update(shopOrder)
    .set({ status: "closed" })
    .where(
      and(
        eq(shopOrder.userId, user.id),
        eq(shopOrder.status, "pending"),
        lt(shopOrder.createdAt, new Date(Date.now() - SHOP_ORDER_TTL_MS)),
      ),
    );

  const orderId = newShopOrderId();
  const now = new Date();
  await db.insert(shopOrder).values({
    id: orderId,
    userId: user.id,
    productId: product.id,
    productName: product.name,
    productType: product.type,
    deliveryType: product.deliveryType,
    unitPriceFen: product.priceFen,
    quantity,
    amountFen,
    discountFen,
    shippingFen,
    couponCode,
    status: "pending",
    contactEmail:
      typeof body?.contactEmail === "string" && body.contactEmail.includes("@")
        ? body.contactEmail.trim()
        : user.email,
    addressJson,
    buyerNote:
      typeof body?.buyerNote === "string"
        ? body.buyerNote.trim().slice(0, 500) || null
        : null,
    createdAt: now,
  });
  if (couponCode) {
    await db
      .update(shopCoupon)
      .set({ usedCount: sql`${shopCoupon.usedCount} + 1` })
      .where(eq(shopCoupon.code, couponCode));
  }
  const order = (await db.query.shopOrder.findFirst({
    where: eq(shopOrder.id, orderId),
  }))!;

  if (amountFen === 0) {
    const paid = await db
      .update(shopOrder)
      .set({ status: "paid", paidAt: now })
      .where(and(eq(shopOrder.id, orderId), eq(shopOrder.status, "pending")))
      .returning({ id: shopOrder.id });
    if (paid.length) await deliverPaidOrder(env, order);
    return json({ orderId, checkoutUrl: null, free: true });
  }
  const checkoutUrl = await createCheckout(env, order, user.email).catch(
    () => null,
  );
  if (!checkoutUrl)
    return json(
      {
        orderId,
        error: "支付还没有开通，订单已保存，稍后可在我的订单里继续付款。",
      },
      503,
    );
  return json({ orderId, checkoutUrl });
}

async function handleMyOrders(request: Request, env: Env) {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  const db = getDb(env);
  await db
    .update(shopOrder)
    .set({ status: "closed" })
    .where(
      and(
        eq(shopOrder.userId, user.id),
        eq(shopOrder.status, "pending"),
        lt(shopOrder.createdAt, new Date(Date.now() - SHOP_ORDER_TTL_MS)),
      ),
    );
  const rows = await db.query.shopOrder.findMany({
    where: eq(shopOrder.userId, user.id),
    orderBy: [desc(shopOrder.createdAt)],
    limit: 100,
  });
  return json({ orders: rows.map(publicOrder) });
}

async function handleRepay(request: Request, env: Env, orderId: string) {
  if (!originOk(request)) return fail("请求来源不正确。", 403);
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  const db = getDb(env);
  const order = await db.query.shopOrder.findFirst({
    where: and(eq(shopOrder.id, orderId), eq(shopOrder.userId, user.id)),
  });
  if (!order) return fail("订单不存在。", 404);
  if (order.status !== "pending") return fail("这个订单不用再付款了。", 409);
  if (order.createdAt.getTime() < Date.now() - SHOP_ORDER_TTL_MS) {
    await db
      .update(shopOrder)
      .set({ status: "closed" })
      .where(eq(shopOrder.id, orderId));
    return fail("订单已超时关闭，请重新下单。", 409);
  }
  const checkoutUrl = await createCheckout(env, order, user.email).catch(
    () => null,
  );
  if (!checkoutUrl) return fail("支付还没有开通，稍后再试。", 503);
  return json({ checkoutUrl });
}

// ----------------------------------------------------------------- webhook

interface WaffoEventData {
  orderId?: string;
  orderMerchantExternalId?: string;
  currency?: string;
  amount?: string;
  chargedAmount?: string;
  orderMetadata?: Record<string, string>;
}

/**
 * Called from the billing webhook after RSA verification. Amount and
 * currency must match the order, and a GraphQL payment lookup must
 * double-confirm before delivery; not-yet-visible answers 409 so
 * Waffo retries. Refund/chargeback/dispute mark the order refunded.
 */
export async function fulfillShopWebhook(
  env: Env,
  eventType: string,
  data: WaffoEventData,
): Promise<Response> {
  const db = getDb(env);
  const externalId = data.orderMerchantExternalId ?? "";
  const order = externalId
    ? await db.query.shopOrder.findFirst({
        where: eq(shopOrder.id, externalId),
      })
    : null;
  if (!order) return json({ received: true, ignored: "unknown-shop-order" });

  const { WebhookEventType } = await import("@waffo/pancake-ts");
  if (
    eventType === WebhookEventType.RefundSucceeded ||
    eventType === WebhookEventType.ChargebackFiled ||
    eventType === WebhookEventType.ChargebackUpdated ||
    eventType === WebhookEventType.DisputeCreated ||
    eventType === WebhookEventType.DisputeUpdated
  ) {
    await db
      .update(shopOrder)
      .set({ status: "refunded" })
      .where(
        and(
          eq(shopOrder.id, order.id),
          inArray(shopOrder.status, [
            "paid",
            "delivered",
            "shipped",
            "completed",
          ]),
        ),
      );
    return json({ received: true });
  }
  if (eventType !== WebhookEventType.OrderCompleted)
    return json({ received: true, ignored: eventType });
  if (order.status !== "pending")
    return json({ received: true, ignored: `order-${order.status}` });
  if (order.createdAt.getTime() < Date.now() - SHOP_ORDER_TTL_MS) {
    await db
      .update(shopOrder)
      .set({ status: "closed" })
      .where(eq(shopOrder.id, order.id));
    return json({ received: true, ignored: "order-expired" });
  }
  if ((data.currency ?? "").toUpperCase() !== "CNY")
    return json({ received: true, ignored: "currency-mismatch" });
  const eventFen = parseDisplayAmountToCents(data.chargedAmount ?? data.amount);
  if (eventFen !== order.amountFen)
    return json({ received: true, ignored: "amount-mismatch" });

  const config = await waffoConfigWithProducts(env);
  if (!config) return fail("Not configured", 503);
  const client = await waffoClient(config);
  const queried = await client.graphql
    .query<{
      payments: Array<{
        id: string;
        orderId: string;
        status: string;
        orderMerchantExternalId?: string | null;
        snapshotAmountDetails?: {
          total?: string | number | null;
          currency?: string | null;
        } | null;
      }>;
    }>({
      query: `query ($ref: String!) {
        payments(filter: { orderMerchantExternalId: { eq: $ref } }) {
          id orderId status orderMerchantExternalId
          snapshotAmountDetails { total currency }
        }
      }`,
      variables: { ref: order.id },
    })
    .catch(() => null);
  const payment = queried?.data?.payments?.find(
    (row) => row.status === "succeeded",
  );
  if (!payment) return fail("Payment not confirmed", 409);
  if (
    payment.orderMerchantExternalId !== order.id ||
    parseDisplayAmountToCents(payment.snapshotAmountDetails?.total) !==
      order.amountFen ||
    (payment.snapshotAmountDetails?.currency ?? "").toUpperCase() !== "CNY"
  )
    return json({ received: true, ignored: "graphql-binding-mismatch" });

  const paid = await db
    .update(shopOrder)
    .set({
      status: "paid",
      paidAt: new Date(),
      providerRef: data.orderId ?? payment.orderId,
    })
    .where(and(eq(shopOrder.id, order.id), eq(shopOrder.status, "pending")))
    .returning({ id: shopOrder.id });
  if (paid.length) await deliverPaidOrder(env, order);
  return json({ received: true });
}

// ------------------------------------------------------------------- admin

function str(raw: unknown, max = 2000): string | null {
  return typeof raw === "string" && raw.trim()
    ? raw.trim().slice(0, max)
    : null;
}
function int(raw: unknown, fallback: number): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) ? n : fallback;
}

async function handleAdmin(
  request: Request,
  env: Env,
  action: string,
): Promise<Response> {
  const admin = await requireAdmin(request, env);
  if (admin instanceof Response) return admin;
  const db = getDb(env);
  const body =
    request.method === "POST"
      ? ((await request.json().catch(() => null)) as Record<
          string,
          unknown
        > | null)
      : null;
  if (request.method === "POST" && !originOk(request))
    return fail("请求来源不正确。", 403);

  if (action === "admin/overview" && request.method === "GET") {
    const [products, orders, categories, coupons] = await Promise.all([
      db.query.shopProduct.findMany({
        orderBy: [asc(shopProduct.sort), desc(shopProduct.id)],
      }),
      db.query.shopOrder.findMany({
        orderBy: [desc(shopOrder.createdAt)],
        limit: 200,
      }),
      db.query.shopCategory.findMany({
        orderBy: [asc(shopCategory.sort), asc(shopCategory.id)],
      }),
      db.query.shopCoupon.findMany({ orderBy: [desc(shopCoupon.id)] }),
    ]);
    const userIds = [...new Set(orders.map((o) => o.userId))];
    const users = userIds.length
      ? await db.query.user.findMany({
          where: inArray(userTable.id, userIds),
          columns: { id: true, name: true, email: true },
        })
      : [];
    const userMap = new Map(users.map((u) => [u.id, u]));
    const paidOrders = orders.filter((o) =>
      ["paid", "delivered", "shipped", "completed"].includes(o.status),
    );
    return json({
      stats: {
        productCount: products.length,
        activeCount: products.filter((p) => p.status === "active").length,
        orderCount: orders.length,
        paidCount: paidOrders.length,
        revenueFen: paidOrders.reduce((sum, o) => sum + o.amountFen, 0),
        pendingShip: orders.filter((o) => o.status === "paid").length,
      },
      categories,
      coupons: coupons.map((c) => ({
        ...c,
        expiresAt: c.expiresAt?.getTime() ?? null,
        createdAt: c.createdAt.getTime(),
      })),
      products: await Promise.all(
        products.map(async (p) => ({
          ...(await publicProduct(env, p)),
          status: p.status,
          sort: p.sort,
          fixedContent: p.fixedContent,
          cardUnused:
            p.deliveryType === "card" ? await cardStock(env, p.id) : null,
        })),
      ),
      orders: orders.map((o) => ({
        ...publicOrder(o),
        buyerName: userMap.get(o.userId)?.name ?? "",
        buyerEmail: userMap.get(o.userId)?.email ?? "",
      })),
    });
  }

  if (action === "admin/product" && request.method === "POST") {
    const name = str(body?.name, 200);
    const priceFen = parseYuanToFen(body?.priceYuan);
    if (!name || priceFen === null) return fail("商品名和价格必填。");
    const type = body?.type === "physical" ? "physical" : "virtual";
    const deliveryType =
      type === "physical"
        ? "express"
        : body?.deliveryType === "card" || body?.deliveryType === "manual"
          ? body.deliveryType
          : "fixed";
    const values = {
      categoryId: body?.categoryId ? int(body.categoryId, 0) || null : null,
      name,
      slug: slugify(str(body?.slug, 80) ?? name),
      subtitle: str(body?.subtitle, 300),
      description: str(body?.description, 20000),
      cover: str(body?.cover, 1000),
      priceFen,
      originalPriceFen: parseYuanToFen(body?.originalPriceYuan),
      type,
      deliveryType,
      fixedContent: str(body?.fixedContent, 20000),
      stock:
        body?.stock === "" || body?.stock === null || body?.stock === undefined
          ? null
          : Math.max(0, int(body.stock, 0)),
      shippingFeeFen: parseYuanToFen(body?.shippingFeeYuan) ?? 0,
      minBuy: Math.max(1, int(body?.minBuy, 1)),
      maxBuy: Math.max(1, int(body?.maxBuy, 99)),
      purchaseNote: str(body?.purchaseNote, 1000),
      status:
        body?.status === "active" || body?.status === "inactive"
          ? body.status
          : "draft",
      sort: int(body?.sort, 0),
      updatedAt: new Date(),
    } as const;
    const id = int(body?.id, 0);
    try {
      if (id) {
        await db.update(shopProduct).set(values).where(eq(shopProduct.id, id));
        return json({ id });
      }
      const inserted = await db
        .insert(shopProduct)
        .values(values)
        .returning({ id: shopProduct.id });
      return json({ id: inserted[0]?.id });
    } catch {
      return fail("保存失败，slug 可能和已有商品重复。", 409);
    }
  }

  if (action === "admin/product/delete" && request.method === "POST") {
    const id = int(body?.id, 0);
    if (!id) return fail("商品不对。");
    await db.delete(shopProduct).where(eq(shopProduct.id, id));
    return json({ ok: true });
  }

  if (action === "admin/category" && request.method === "POST") {
    const name = str(body?.name, 100);
    if (!name) return fail("分类名必填。");
    const values = {
      name,
      slug: slugify(str(body?.slug, 80) ?? name),
      sort: int(body?.sort, 0),
      status: body?.status === "hidden" ? "hidden" : "active",
    } as const;
    const id = int(body?.id, 0);
    try {
      if (id) {
        await db
          .update(shopCategory)
          .set(values)
          .where(eq(shopCategory.id, id));
        return json({ id });
      }
      const inserted = await db
        .insert(shopCategory)
        .values(values)
        .returning({ id: shopCategory.id });
      return json({ id: inserted[0]?.id });
    } catch {
      return fail("保存失败，slug 可能重复。", 409);
    }
  }

  if (action === "admin/category/delete" && request.method === "POST") {
    const id = int(body?.id, 0);
    if (!id) return fail("分类不对。");
    await db.delete(shopCategory).where(eq(shopCategory.id, id));
    return json({ ok: true });
  }

  if (action === "admin/cards" && request.method === "POST") {
    const productId = int(body?.productId, 0);
    const lines = String(body?.content ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 5000);
    if (!productId || !lines.length)
      return fail("选商品并粘贴卡密，一行一个。");
    for (let i = 0; i < lines.length; i += 100) {
      await db
        .insert(shopCard)
        .values(
          lines.slice(i, i + 100).map((content) => ({ productId, content })),
        );
    }
    return json({
      added: lines.length,
      unused: await cardStock(env, productId),
    });
  }

  if (action === "admin/cards/clear" && request.method === "POST") {
    const productId = int(body?.productId, 0);
    if (!productId) return fail("商品不对。");
    await db
      .delete(shopCard)
      .where(
        and(eq(shopCard.productId, productId), eq(shopCard.status, "unused")),
      );
    return json({ ok: true });
  }

  if (action === "admin/coupon" && request.method === "POST") {
    const code = str(body?.code, 60)?.toUpperCase();
    const type = body?.type === "fixed" ? "fixed" : "percent";
    const value =
      type === "fixed"
        ? parseYuanToFen(body?.value)
        : Math.min(100, Math.max(1, int(body?.value, 0)));
    if (!code || !value) return fail("券码和面值必填。");
    const values = {
      code,
      type,
      value,
      minAmountFen: parseYuanToFen(body?.minAmountYuan) ?? 0,
      maxUses: body?.maxUses ? Math.max(1, int(body.maxUses, 0)) : null,
      expiresAt: body?.expiresAt ? new Date(String(body.expiresAt)) : null,
      active: body?.active !== false,
    } as const;
    const id = int(body?.id, 0);
    try {
      if (id) {
        await db.update(shopCoupon).set(values).where(eq(shopCoupon.id, id));
        return json({ id });
      }
      const inserted = await db
        .insert(shopCoupon)
        .values(values)
        .returning({ id: shopCoupon.id });
      return json({ id: inserted[0]?.id });
    } catch {
      return fail("保存失败，券码可能重复。", 409);
    }
  }

  if (action === "admin/coupon/delete" && request.method === "POST") {
    const id = int(body?.id, 0);
    if (!id) return fail("优惠券不对。");
    await db.delete(shopCoupon).where(eq(shopCoupon.id, id));
    return json({ ok: true });
  }

  if (action === "admin/order" && request.method === "POST") {
    const orderId = str(body?.orderId, 64);
    if (!orderId) return fail("订单不对。");
    const order = await db.query.shopOrder.findFirst({
      where: eq(shopOrder.id, orderId),
    });
    if (!order) return fail("订单不存在。", 404);
    const op = String(body?.op ?? "");
    if (op === "ship") {
      // Physical shipment or manual virtual delivery.
      const trackingNo = str(body?.trackingNo, 100);
      const deliveryContent = str(body?.deliveryContent, 20000);
      await db
        .update(shopOrder)
        .set({
          status: order.productType === "physical" ? "shipped" : "delivered",
          trackingCompany: str(body?.trackingCompany, 100),
          trackingNo,
          deliveryContent: deliveryContent ?? order.deliveryContent,
          deliveredAt: new Date(),
        })
        .where(eq(shopOrder.id, orderId));
      return json({ ok: true });
    }
    if (op === "complete") {
      await db
        .update(shopOrder)
        .set({ status: "completed" })
        .where(eq(shopOrder.id, orderId));
      return json({ ok: true });
    }
    if (op === "close") {
      await db
        .update(shopOrder)
        .set({ status: "closed" })
        .where(
          and(
            eq(shopOrder.id, orderId),
            inArray(shopOrder.status, ["pending", "paid"]),
          ),
        );
      return json({ ok: true });
    }
    if (op === "refund") {
      await db
        .update(shopOrder)
        .set({ status: "refunded" })
        .where(eq(shopOrder.id, orderId));
      return json({
        ok: true,
        note: "仅标记状态，实际退款请在 Waffo 后台操作。",
      });
    }
    return fail("操作不对。");
  }

  return fail("Not found", 404);
}

// ------------------------------------------------------------------ router

export async function handleShop(
  request: Request,
  env: Env,
): Promise<Response> {
  const url = new URL(request.url);
  const action = url.pathname.replace(/^\/api\/shop\/?/, "");
  try {
    if (action === "products" && request.method === "GET")
      return await handleProducts(request, env);
    if (action.startsWith("product/") && request.method === "GET")
      return handleProduct(env, decodeURIComponent(action.slice(8)));
    if (action === "order" && request.method === "POST")
      return handleCreateOrder(request, env);
    if (action === "my-orders" && request.method === "GET")
      return handleMyOrders(request, env);
    const repay = /^order\/([^/]+)\/pay$/.exec(action);
    if (repay && request.method === "POST")
      return handleRepay(request, env, decodeURIComponent(repay[1]!));
    if (action.startsWith("admin/")) return handleAdmin(request, env, action);
    return fail("Not found", 404);
  } catch (error) {
    console.log(
      `shop ${action} failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return json({ error: "服务暂时不可用，稍后再试。", detail: error instanceof Error ? `${error.message} | cause: ${error.cause instanceof Error ? error.cause.message : String(error.cause ?? "")}`.slice(0,600) : "unknown" }, 503);
  }
}
