import { and, desc, eq, isNull, lt } from "drizzle-orm";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { user as userTable } from "@/lib/db/tidb/auth.table";
import {
  billingConfig,
  billingLog,
  billingOrder,
  billingWaitlist,
  userPlan,
} from "@/lib/db/tidb/billing.table";
import {
  addMonths,
  adjustedExpiry,
  confirmOrderPaid,
  csvCell,
  effectivePlan,
  newOrderId,
  ORDER_TTL_MS,
  orderExpired,
  parseDisplayAmountToCents,
  normalizeBillingSettings,
  PLAN_RANK,
  type BillingSettings,
  type BillingStore,
  type OrderRow,
  type PaidPlanId,
  type PlanId,
  type PlanQuotas,
  type UserPlanRow,
} from "./billing-core";
import type { AiPlan, AiQuotaWindow } from "@/features/ai/ai-models";
import { requestCountry } from "@/lib/http/request-country";
import { getRateLimiter } from "@/lib/do/rate-limiter-binding";
import { enforceIpRateLimit } from "@/lib/http/rate-limit";
import { isPaidRegion } from "./regions";

export { requestCountry };

/**
 * Subscriptions (/pricing) via Waffo Pancake (Merchant of Record).
 * Annual plans are one-time products priced in USD (Go $0.01 for
 * 1 OAuth app only, Plus $1.49, Pro $2.24), renewed manually with
 * stacking. Checkout offers every payment method Waffo supports
 * for USD one-time orders (WeChat/Alipay, cards, Apple/Google Pay
 * and Brazil/Japan/Korea local methods), shown per buyer region;
 * methods still under store review appear once approved. Until the WAFFO_* secrets are
 * configured, purchase stays "coming soon" and plans are granted
 * manually from the admin panel. Paid subscriptions are not offered
 * to mainland-China IPs (free service only there); checkout is
 * refused server-side and the waitlist is offered instead.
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

interface SessionUser {
  id: string;
  role: string | null;
  email: string | null;
}

/** Signed-in non-banned user, or the refusal Response. Ban read from DB. */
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
        banned: true,
        banReason: true,
        banExpires: true,
      },
    });
    if (
      row?.banned &&
      !(row.banExpires && row.banExpires.getTime() < Date.now())
    ) {
      const reason = row.banReason?.trim() || "违反服务条款";
      return json(
        { error: `您的账号已被封禁。理由：${reason}`, code: "BANNED_USER" },
        403,
      );
    }
    return { id: userId, role: row?.role ?? null, email: row?.email ?? null };
  } catch {
    return json({ error: "请先登录。", code: "LOGIN_REQUIRED" }, 401);
  }
}

/** Optional session for public reads; never refuses. */
async function optionalUserId(
  request: Request,
  env: Env,
): Promise<string | null> {
  try {
    const db = getDb(env);
    const auth = getAuth({ db, env });
    const session = await auth.api.getSession({ headers: request.headers });
    return session?.user?.id ?? null;
  } catch {
    return null;
  }
}

/** Same-site check for cookie-authenticated POSTs (form posts included). */
function originOk(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

export async function readBillingSettings(env: Env): Promise<BillingSettings> {
  try {
    const db = getDb(env);
    const row = await db.query.billingConfig.findFirst({
      where: eq(billingConfig.key, "settings"),
    });
    return normalizeBillingSettings(row ? JSON.parse(row.value) : null);
  } catch {
    // Table not migrated yet (or unreadable): defaults keep /ai and
    // /pricing working, paid plans simply stay unpriced.
    return normalizeBillingSettings(null);
  }
}

async function readUserPlan(
  env: Env,
  userId: string,
): Promise<UserPlanRow | null> {
  const db = getDb(env);
  const row = await db.query.userPlan.findFirst({
    where: eq(userPlan.userId, userId),
  });
  if (!row) return null;
  return { plan: row.plan, expiresAt: row.expiresAt.getTime() };
}

function quotaWindows(quotas: PlanQuotas): AiQuotaWindow[] {
  return [
    {
      name: "5h",
      label: { zh: "5 小时", en: "5 hours" },
      limit: quotas.h5,
      windowMs: 5 * 3600_000,
    },
    {
      name: "day",
      label: { zh: "一天", en: "1 day" },
      limit: quotas.day,
      windowMs: 24 * 3600_000,
    },
    {
      name: "week",
      label: { zh: "一周", en: "1 week" },
      limit: quotas.week,
      windowMs: 7 * 24 * 3600_000,
    },
  ];
}

/**
 * The plan and quota windows in force for an account right now, for
 * the /ai quota checks. Expired paid plans fall back to free here, at
 * judgement time; any storage failure also falls back to free
 * defaults rather than breaking chat.
 */
export async function resolveAiQuota(
  env: Env,
  userId: string,
): Promise<{
  plan: AiPlan;
  expiresAt: number | null;
  windows: AiQuotaWindow[];
}> {
  const settings = await readBillingSettings(env);
  let current: { plan: PlanId; expiresAt: number | null; inGrace: boolean } = {
    plan: "free",
    expiresAt: null,
    inGrace: false,
  };
  try {
    current = effectivePlan(await readUserPlan(env, userId), Date.now());
  } catch {
    current = { plan: "free", expiresAt: null, inGrace: false };
  }
  // AI is a free service with one quota for every plan; paid plans
  // deliberately carry no AI token allowance.
  const quotas = settings.free.quotas;
  return {
    plan: current.plan,
    expiresAt: current.expiresAt,
    windows: quotaWindows(quotas),
  };
}

export interface PlanBenefits {
  plan: PlanId;
  expiresAt: number | null;
  /** Hosting caps in bytes; file/database are totals across sites. */
  hosting: { sites: number; fileBytes: number; dbBytes: number };
  /** OAuth apps the user may create; null = unlimited. */
  oauthApps: number | null;
  /** Paid plans get the cloud-model moderation fast lane. */
  fastModeration: boolean;
}

/**
 * The benefits in force for an account right now (hosting limits,
 * OAuth app allowance, moderation lane). Expiry is judged here, so a
 * lapsed plan drops back to free limits without deleting anything;
 * over-limit content simply cannot grow until renewal.
 */
export async function resolvePlanBenefits(
  env: Env,
  userId: string,
): Promise<PlanBenefits> {
  const settings = await readBillingSettings(env);
  let current: { plan: PlanId; expiresAt: number | null; inGrace: boolean } = {
    plan: "free",
    expiresAt: null,
    inGrace: false,
  };
  try {
    current = effectivePlan(await readUserPlan(env, userId), Date.now());
  } catch {
    current = { plan: "free", expiresAt: null, inGrace: false };
  }
  const setting = settings[current.plan];
  return {
    plan: current.plan,
    expiresAt: current.expiresAt,
    hosting: {
      sites: setting.hosting.sites,
      fileBytes: setting.hosting.fileMB * 1024 * 1024,
      dbBytes: setting.hosting.dbMB * 1024 * 1024,
    },
    oauthApps: setting.oauthApps,
    // Go's only benefit is 1 OAuth app; the fast lane is Plus/Pro.
    fastModeration: current.plan === "plus" || current.plan === "pro",
  };
}

function toOrderRow(row: typeof billingOrder.$inferSelect): OrderRow {
  return {
    id: row.id,
    userId: row.userId,
    plan: row.plan,
    months: row.months,
    amountCents: row.amountCents,
    status: row.status,
    providerRef: row.providerRef,
    createdAt: row.createdAt.getTime(),
    paidAt: row.paidAt?.getTime() ?? null,
  };
}

function billingStore(env: Env): BillingStore {
  const db = getDb(env);
  return {
    async getOrder(id) {
      const row = await db.query.billingOrder.findFirst({
        where: eq(billingOrder.id, id),
      });
      return row ? toOrderRow(row) : null;
    },
    async markOrderPaid(id, providerRef, paidAt) {
      // The status predicate is the idempotency gate: concurrent or
      // duplicate notifies race here and only one update lands.
      const updated = await db
        .update(billingOrder)
        .set({ status: "paid", providerRef, paidAt: new Date(paidAt) })
        .where(and(eq(billingOrder.id, id), eq(billingOrder.status, "pending")))
        .returning({ id: billingOrder.id });
      return updated.length > 0;
    },
    async getUserPlan(userId) {
      return readUserPlan(env, userId);
    },
    async setUserPlan(userId, plan, expiresAt) {
      const values = {
        userId,
        plan,
        expiresAt: new Date(expiresAt),
        updatedAt: new Date(),
      };
      await db
        .insert(userPlan)
        .values(values)
        .onConflictDoUpdate({ target: userPlan.userId, set: values });
    },
    async log(entry) {
      await db.insert(billingLog).values({ ...entry, createdAt: new Date() });
    },
  };
}

function publicPlan(
  setting: BillingSettings[PaidPlanId],
  purchasable: boolean,
) {
  return {
    purchasable,
    priceCents: setting.priceCents,
    hosting: setting.hosting,
    oauthApps: setting.oauthApps,
  };
}

async function handlePlans(request: Request, env: Env): Promise<Response> {
  const settings = await readBillingSettings(env);
  const userId = await optionalUserId(request, env);
  let me: { plan: PlanId; expiresAt: number | null; inGrace: boolean } | null =
    null;
  if (userId) {
    try {
      me = effectivePlan(await readUserPlan(env, userId), Date.now());
    } catch {
      me = { plan: "free", expiresAt: null, inGrace: false };
    }
  }
  const config = await waffoConfigWithProducts(env);
  return json({
    paymentOpen: config !== null,
    regionBlocked: !isPaidRegion(requestCountry(request)),
    plans: {
      free: {
        quotas: settings.free.quotas,
        hosting: settings.free.hosting,
        oauthApps: settings.free.oauthApps,
      },
      go: publicPlan(settings.go, Boolean(config?.products.go)),
      plus: publicPlan(settings.plus, Boolean(config?.products.plus)),
      pro: publicPlan(settings.pro, Boolean(config?.products.pro)),
    },
    me,
  });
}

// ------------------------------------------------------- Waffo Pancake

interface WaffoConfig {
  merchantId: string;
  privateKey: string;
  storeId: string;
  products: Partial<Record<PaidPlanId, string>>;
  environment: "test" | "prod";
}

/** The owner's Waffo store (not a secret); env may override. */
const WAFFO_STORE_ID = "STO_6v2FZjeVtdJiEjneniwXWe";

/**
 * Waffo config from Worker secrets; null = payment not open.
 * Product IDs may come from env or from billing_config (created
 * from the admin endpoint below, since the private key only exists
 * as a Worker secret and cannot be read back for a local script).
 */
function waffoConfig(env: Env): WaffoConfig | null {
  const raw = env as unknown as Record<string, unknown>;
  const str = (key: string) =>
    typeof raw[key] === "string" && raw[key] ? (raw[key] as string) : null;
  const merchantId = str("WAFFO_MERCHANT_ID");
  const privateKey = str("WAFFO_PRIVATE_KEY");
  if (!merchantId || !privateKey) return null;
  const products: Partial<Record<PaidPlanId, string>> = {};
  const go = str("WAFFO_PRODUCT_GO");
  const plus = str("WAFFO_PRODUCT_PLUS");
  const pro = str("WAFFO_PRODUCT_PRO");
  if (go) products.go = go;
  if (plus) products.plus = plus;
  if (pro) products.pro = pro;
  return {
    merchantId,
    privateKey,
    storeId: str("WAFFO_STORE_ID") ?? WAFFO_STORE_ID,
    products,
    environment: str("WAFFO_ENVIRONMENT") === "prod" ? "prod" : "test",
  };
}

/** Env config merged with admin-created product IDs from the DB. */
export async function waffoConfigWithProducts(
  env: Env,
): Promise<WaffoConfig | null> {
  const config = waffoConfig(env);
  if (!config) return null;
  try {
    const db = getDb(env);
    const row = await db.query.billingConfig.findFirst({
      where: eq(billingConfig.key, "waffo_products"),
    });
    if (row) {
      const stored = JSON.parse(row.value) as Record<string, unknown>;
      for (const plan of ["go", "plus", "pro"] as const) {
        if (!config.products[plan] && typeof stored[plan] === "string")
          config.products[plan] = stored[plan] as string;
      }
    }
  } catch {
    // DB unreadable: env products still work.
  }
  return config;
}

export async function waffoClient(config: WaffoConfig) {
  const { WaffoPancake } = await import("@waffo/pancake-ts");
  return new WaffoPancake({
    merchantId: config.merchantId,
    privateKey: config.privateKey,
    environment: config.environment,
  });
}

/**
 * Buyer country comes from `requestCountry`
 * (`@/lib/http/request-country`): `request.cf` does not survive the
 * hop into the App entrypoint, so the entry handler stamps the edge
 * country into a header before forwarding.
 */

/**
 * Create a Waffo checkout for an annual one-time product. The amount
 * and product come from server settings; the browser only sends the
 * plan code. Non-whitelisted regions are refused here (not just
 * hidden in the UI) and offered the waitlist instead.
 */
async function handleCheckout(request: Request, env: Env): Promise<Response> {
  if (!originOk(request)) return fail("请求来源不正确。", 403);
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  // Region whitelist, fail closed: only a known PAID_REGIONS country
  // may buy. Mainland China, unsupported/sanctioned regions and
  // unknown geography (null) all land on the waitlist instead.
  if (!isPaidRegion(requestCountry(request))) {
    return json(
      {
        error: "抱歉，您所在的地区暂时不支持订阅",
        code: "REGION_BLOCKED",
      },
      403,
    );
  }
  const config = await waffoConfigWithProducts(env);
  if (!config) return fail("支付还没有开通，稍后再来看看。", 503);
  const body = (await request.json().catch(() => null)) as {
    plan?: unknown;
  } | null;
  const plan = body?.plan;
  if (plan !== "go" && plan !== "plus" && plan !== "pro")
    return fail("套餐不对。");
  const productId = config.products[plan];
  const settings = await readBillingSettings(env);
  const setting = settings[plan];
  if (!setting.enabled || setting.priceCents === null || !productId)
    return fail("这个套餐还没有上架。", 503);
  // Never sell a downgrade: a higher plan in force (incl. grace)
  // already covers everything below it.
  const current = effectivePlan(
    await readUserPlan(env, user.id).catch(() => null),
    Date.now(),
  );
  if (PLAN_RANK[current.plan] > PLAN_RANK[plan])
    return fail("当前套餐已经包含这个档位的权益，不用重复买。", 409);

  // Per-user checkout rate limit (shared DO limiter, not isolate
  // memory): 5 attempts/hour however the orders below resolve.
  const limiter = await getRateLimiter(`billing-checkout:${user.id}`);
  const limit = await limiter.checkLimit({ capacity: 5, interval: "1h" });
  if (!limit.allowed) return fail("操作太频繁，稍后再试。", 429);

  const db = getDb(env);
  const now = Date.now();
  // Lazy cleanup: this user's pending orders past the 2-hour life
  // close here (runBillingOrderMaintenance sweeps the rest daily
  // once wired into the scheduled handler).
  await db
    .update(billingOrder)
    .set({ status: "closed" })
    .where(
      and(
        eq(billingOrder.userId, user.id),
        eq(billingOrder.status, "pending"),
        lt(billingOrder.createdAt, new Date(now - ORDER_TTL_MS)),
      ),
    );
  // Reuse an unexpired pending order for the same plan/amount
  // instead of minting a fresh row per click; the new Waffo session
  // still binds to the same merchant order id, and the grant stays
  // exactly-once via the pending->paid transition.
  const reusable = await db.query.billingOrder.findFirst({
    where: and(
      eq(billingOrder.userId, user.id),
      eq(billingOrder.plan, plan),
      eq(billingOrder.amountCents, setting.priceCents),
      eq(billingOrder.status, "pending"),
    ),
    orderBy: desc(billingOrder.createdAt),
  });
  let orderId: string;
  if (reusable && !orderExpired(toOrderRow(reusable), now)) {
    orderId = reusable.id;
  } else {
    orderId = newOrderId();
    await db.insert(billingOrder).values({
      id: orderId,
      userId: user.id,
      plan,
      months: 12,
      amountCents: setting.priceCents,
      status: "pending",
      createdAt: new Date(now),
    });
  }
  const client = await waffoClient(config);
  const result = await client.checkout.authenticated.create({
    productId,
    currency: "USD",
    buyerIdentity: user.id,
    buyerEmail: user.email ?? undefined,
    orderMerchantExternalId: orderId,
    // Session dies with the order (2h), and the metadata binds the
    // session to plan/product/buyer so the webhook can verify the
    // payment was for exactly this order's product and account.
    expiresInSeconds: ORDER_TTL_MS / 1000,
    metadata: {
      plan,
      productId,
      userId: user.id,
    },
    // No includePaymentMethods whitelist: omitting both filters
    // offers every method the currency supports, so buyers see
    // WeChat/Alipay, cards, Apple/Google Pay and local methods
    // (Pix, PayPay, KakaoPay, ...) as their region allows.
  });
  return json({ checkoutUrl: result.checkoutUrl, orderId });
}

/**
 * Daily sweep for the scheduled handler: close pending orders past
 * the 2-hour life so they never grant and stop showing as payable.
 * (Wiring lives in src/server.ts; checkout/webhook also clean up
 * lazily, so an unwired sweep only affects stale-row visibility.)
 */
export async function runBillingOrderMaintenance(env: Env): Promise<void> {
  const db = getDb(env);
  await db
    .update(billingOrder)
    .set({ status: "closed" })
    .where(
      and(
        eq(billingOrder.status, "pending"),
        lt(billingOrder.createdAt, new Date(Date.now() - ORDER_TTL_MS)),
      ),
    );
}

/**
 * Deduct a paid order's months exactly once (refund / chargeback /
 * dispute). The paid->closed transition is the idempotency gate
 * across all three event families, so a refund followed by a
 * chargeback never deducts twice.
 */
async function deductPaidOrder(
  env: Env,
  order: OrderRow,
  action: string,
): Promise<void> {
  if (order.status !== "paid") return;
  const db = getDb(env);
  const store = billingStore(env);
  const closed = await db
    .update(billingOrder)
    .set({ status: "closed" })
    .where(and(eq(billingOrder.id, order.id), eq(billingOrder.status, "paid")))
    .returning({ id: billingOrder.id });
  if (closed.length === 0) return;
  const current = await store.getUserPlan(order.userId);
  if (current && current.plan === order.plan) {
    const expiresAt = addMonths(current.expiresAt, -order.months);
    await store.setUserPlan(
      order.userId,
      expiresAt > Date.now() ? order.plan : "free",
      expiresAt,
    );
  }
  await store.log({
    userId: order.userId,
    action,
    plan: order.plan,
    detail: `order=${order.id} months=${order.months} deducted`,
  });
}

async function logWebhookRefusal(
  env: Env,
  order: OrderRow,
  reason: string,
): Promise<void> {
  console.log(`billing webhook refused order=${order.id} reason=${reason}`);
  await billingStore(env)
    .log({
      userId: order.userId,
      action: "order-webhook-refused",
      plan: order.plan,
      detail: `order=${order.id} reason=${reason}`,
    })
    .catch(() => {});
}

/**
 * Waffo webhook: RSA signature verification (SDK embedded keys) plus
 * an active GraphQL payment lookup must both confirm before a plan
 * is granted, and the payment must bind to this order on every
 * axis — amount and currency from the GraphQL snapshot (never the
 * order's own amount compared with itself), buyer identity and
 * product/plan metadata from the signed event. Anything missing or
 * mismatched refuses the grant and is logged; only a not-yet-visible
 * GraphQL payment answers 409 so Waffo retries. Expired orders
 * (2h) and banned accounts never grant. Refunds, chargebacks and
 * disputes deduct the granted months back, exactly once.
 */
async function handleWaffoWebhook(
  request: Request,
  env: Env,
): Promise<Response> {
  const config = await waffoConfigWithProducts(env);
  if (!config) return fail("Not found", 404);
  const rawBody = await request.text();
  const signature = request.headers.get("x-waffo-signature");
  const { verifyWebhook, WebhookEventType } = await import("@waffo/pancake-ts");
  let event;
  try {
    event = verifyWebhook(rawBody, signature, {
      environment: config.environment,
    });
  } catch {
    return fail("Invalid signature", 401);
  }
  const data = event.data as {
    orderId?: string;
    orderMerchantExternalId?: string;
    merchantProvidedBuyerIdentity?: string;
    currency?: string;
    amount?: string;
    chargedAmount?: string;
    orderMetadata?: Record<string, string>;
    dispute?: { orderId?: string | null; status?: string };
    chargeback?: { status?: string | null };
  };
  // Built-in shop orders ride the same store/webhook; they carry
  // metadata.source=blog-shop and fulfil in the shop module.
  if (data.orderMetadata?.source === "blog-shop") {
    const { fulfillShopWebhook } = await import("@/features/shop/shop.server");
    return fulfillShopWebhook(env, event.eventType, data);
  }
  const store = billingStore(env);
  const externalId = data.orderMerchantExternalId ?? "";
  let order = externalId ? await store.getOrder(externalId) : null;
  if (!order && data.dispute?.orderId) {
    // Dispute events carry only the Waffo order id; it was stored
    // as providerRef when the plan was granted.
    const db = getDb(env);
    const row = await db.query.billingOrder.findFirst({
      where: eq(billingOrder.providerRef, data.dispute.orderId),
    });
    order = row ? toOrderRow(row) : null;
  }
  if (!order) return json({ received: true, ignored: "unknown-order" });

  if (event.eventType === WebhookEventType.OrderCompleted) {
    if (order.status === "paid") return json({ received: true });
    if (order.status !== "pending") {
      await logWebhookRefusal(env, order, `order-${order.status}`);
      return json({ received: true, ignored: "order-closed" });
    }
    if (orderExpired(order, Date.now())) {
      const db = getDb(env);
      await db
        .update(billingOrder)
        .set({ status: "closed" })
        .where(
          and(
            eq(billingOrder.id, order.id),
            eq(billingOrder.status, "pending"),
          ),
        );
      await logWebhookRefusal(env, order, "order-expired");
      return json({ received: true, ignored: "order-expired" });
    }
    // Banned accounts never grant, however valid the payment is.
    const db = getDb(env);
    const buyer = await db.query.user.findFirst({
      where: eq(userTable.id, order.userId),
      columns: { banned: true, banExpires: true },
    });
    if (
      !buyer ||
      (buyer.banned &&
        !(buyer.banExpires && buyer.banExpires.getTime() < Date.now()))
    ) {
      await logWebhookRefusal(
        env,
        order,
        buyer ? "buyer-banned" : "buyer-gone",
      );
      return json({ received: true, ignored: "buyer-banned" });
    }
    // Buyer + product binding from the signed event: the checkout
    // session was created for this account, plan and product, and
    // the event must echo all three back.
    const metadata = data.orderMetadata ?? {};
    if (
      data.merchantProvidedBuyerIdentity !== order.userId ||
      metadata.userId !== order.userId ||
      metadata.plan !== order.plan ||
      metadata.productId !== config.products[order.plan] ||
      (data.currency ?? "").toUpperCase() !== "USD"
    ) {
      await logWebhookRefusal(env, order, "event-binding-mismatch");
      return json({ received: true, ignored: "binding-mismatch" });
    }
    const eventCents = parseDisplayAmountToCents(
      data.chargedAmount ?? data.amount,
    );
    if (eventCents !== order.amountCents) {
      await logWebhookRefusal(env, order, "event-amount-mismatch");
      return json({ received: true, ignored: "amount-mismatch" });
    }
    // Double-confirm server-to-server; webhook data alone never
    // grants. The GraphQL snapshot is the amount/currency source
    // of truth — fields we cannot read refuse the grant.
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
    if (!payment) {
      // Not visible yet (or GraphQL unreachable): 409 so Waffo
      // retries instead of the grant being lost or guessed.
      await logWebhookRefusal(env, order, "payment-not-confirmed");
      return fail("Payment not confirmed", 409);
    }
    const snapshotCents = parseDisplayAmountToCents(
      payment.snapshotAmountDetails?.total,
    );
    if (
      payment.orderMerchantExternalId !== order.id ||
      (data.orderId && payment.orderId !== data.orderId) ||
      snapshotCents !== order.amountCents ||
      (payment.snapshotAmountDetails?.currency ?? "").toUpperCase() !== "USD"
    ) {
      await logWebhookRefusal(env, order, "graphql-binding-mismatch");
      return json({ received: true, ignored: "binding-mismatch" });
    }
    const result = await confirmOrderPaid(
      store,
      order,
      {
        tradeNo: data.orderId ?? payment.orderId,
        amountCents: snapshotCents,
      },
      Date.now(),
    );
    if (result === "expired" || result === "mismatch") {
      await logWebhookRefusal(env, order, `confirm-${result}`);
      return json({ received: true, ignored: result });
    }
    return json({ received: true });
  }

  if (event.eventType === WebhookEventType.RefundSucceeded) {
    await deductPaidOrder(env, order, "order-refunded");
    return json({ received: true });
  }
  if (
    event.eventType === WebhookEventType.ChargebackFiled ||
    event.eventType === WebhookEventType.ChargebackUpdated
  ) {
    // Money is pulled back by the channel; deduct on filing rather
    // than waiting out the case (a later win is restored manually
    // from the admin panel — the log entry names the order).
    await deductPaidOrder(env, order, "order-chargeback");
    return json({ received: true });
  }
  if (
    event.eventType === WebhookEventType.DisputeCreated ||
    event.eventType === WebhookEventType.DisputeUpdated
  ) {
    await deductPaidOrder(env, order, "order-disputed");
    return json({ received: true });
  }
  return json({ received: true, ignored: event.eventType });
}

// ------------------------------------------------- internal shop proxy
//
// shop.chengbuwan.com (ZJMF) and fk.chengbuwan.com (CFFK) sell through
// the same Waffo store, but the merchant private key exists only as
// this Worker's secret and cannot be read back. Instead of copying
// the key to two more machines, those shops call the two endpoints
// below with a shared internal token (only its SHA-256 hash is kept
// in billing_config): create a checkout on the generic product with
// a per-order priceSnapshot, and double-confirm a payment by
// merchant external id. Webhook signature verification still happens
// on each shop with Waffo's public keys.

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function readBillingConfigValue(
  env: Env,
  key: string,
): Promise<string | null> {
  const db = getDb(env);
  const row = await db.query.billingConfig.findFirst({
    where: eq(billingConfig.key, key),
  });
  return row?.value ?? null;
}

async function writeBillingConfigValue(
  env: Env,
  key: string,
  value: string,
): Promise<void> {
  const db = getDb(env);
  const values = { key, value, updatedAt: new Date() };
  await db
    .insert(billingConfig)
    .values(values)
    .onConflictDoUpdate({ target: billingConfig.key, set: values });
}

async function waffoInternalAuthorized(
  request: Request,
  env: Env,
): Promise<boolean> {
  const token = request.headers.get("x-waffo-internal-token");
  if (!token) return false;
  const stored = await readBillingConfigValue(
    env,
    "waffo_internal_token_hash",
  ).catch(() => null);
  if (!stored) return false;
  return (await sha256Hex(token)) === stored;
}

export const WAFFO_GENERIC_PRODUCT_KEY = "waffo_generic_product";
const WAFFO_SHOP_WEBHOOKS_KEY = "waffo_shop_webhooks";
const WAFFO_SHOP_WEBHOOK_URLS = [
  "https://fk.chengbuwan.com/api/payments/waffo/notify",
  "https://shop.chengbuwan.com/waffo-notify.php",
];

async function handleWaffoInternalCheckout(
  request: Request,
  env: Env,
): Promise<Response> {
  if (!(await waffoInternalAuthorized(request, env)))
    return fail("Unauthorized", 401);
  const config = await waffoConfigWithProducts(env);
  const productId = await readBillingConfigValue(
    env,
    WAFFO_GENERIC_PRODUCT_KEY,
  ).catch(() => null);
  if (!config || !productId) return fail("Waffo 还没有配置。", 503);
  const body = (await request.json().catch(() => null)) as {
    amount?: unknown;
    currency?: unknown;
    externalId?: unknown;
    source?: unknown;
    successUrl?: unknown;
    buyerEmail?: unknown;
  } | null;
  const amount = typeof body?.amount === "string" ? body.amount : "";
  const currency =
    typeof body?.currency === "string" ? body.currency.toUpperCase() : "";
  const externalId =
    typeof body?.externalId === "string" ? body.externalId : "";
  const source = typeof body?.source === "string" ? body.source : "";
  if (
    !/^\d+\.\d{2}$/.test(amount) ||
    Number(amount) <= 0 ||
    Number(amount) > 10000 ||
    (currency !== "USD" && currency !== "CNY") ||
    !/^[A-Za-z0-9_-]{6,64}$/.test(externalId) ||
    (source !== "shop" && source !== "cffk")
  )
    return fail("参数不对。");
  const successUrl =
    typeof body?.successUrl === "string" &&
    /^https:\/\/(shop|fk)\.chengbuwan\.com\//.test(body.successUrl)
      ? body.successUrl
      : undefined;
  const client = await waffoClient(config);
  const { TaxCategory } = await import("@waffo/pancake-ts");
  const result = await client.checkout.anonymous.create({
    productId,
    currency,
    priceSnapshot: { amount, taxCategory: TaxCategory.DigitalGoods },
    successUrl,
    buyerEmail:
      typeof body?.buyerEmail === "string" && body.buyerEmail.includes("@")
        ? body.buyerEmail
        : undefined,
    orderMerchantExternalId: externalId,
    metadata: { source, externalId },
  });
  return json({
    checkoutUrl: result.checkoutUrl,
    sessionId: result.sessionId,
    productId,
  });
}

async function handleWaffoInternalQuery(
  request: Request,
  env: Env,
): Promise<Response> {
  if (!(await waffoInternalAuthorized(request, env)))
    return fail("Unauthorized", 401);
  const config = await waffoConfigWithProducts(env);
  if (!config) return fail("Waffo 还没有配置。", 503);
  const body = (await request.json().catch(() => null)) as {
    externalId?: unknown;
  } | null;
  const externalId =
    typeof body?.externalId === "string" ? body.externalId : "";
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(externalId)) return fail("参数不对。");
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
      variables: { ref: externalId },
    })
    .catch(() => null);
  const payment =
    queried?.data?.payments?.find((row) => row.status === "succeeded") ?? null;
  return json({ payment });
}

// ------------------------------------------------------------- waitlist

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/**
 * Join the subscription waitlist (idempotent on email). Rate limit
 * is the shared Durable Object limiter (10/hour/IP, IPv6 /64-aware)
 * — an isolate-local Map reset per isolate and never held.
 * NOTE: addresses are not double-opt-in verified; the admin notify
 * action is the only sender and requires explicit confirmation.
 */
async function handleWaitlist(request: Request, env: Env): Promise<Response> {
  if (!originOk(request)) return fail("请求来源不正确。", 403);
  const limited = await enforceIpRateLimit(request, {
    capacity: 10,
    interval: "1h",
    key: "billing-waitlist",
  });
  if (limited) return fail("操作太频繁，稍后再试。", 429);

  const body = (await request.json().catch(() => null)) as {
    email?: unknown;
  } | null;
  let email =
    typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  let userId: string | null = null;
  const sessionUserId = await optionalUserId(request, env);
  if (sessionUserId) {
    const db = getDb(env);
    const row = await db.query.user.findFirst({
      where: eq(userTable.id, sessionUserId),
      columns: { email: true },
    });
    if (row?.email) {
      email = row.email.toLowerCase();
      userId = sessionUserId;
    }
  }
  if (!EMAIL_RE.test(email) || email.length > 254)
    return fail("邮箱格式不对。");
  const db = getDb(env);
  await db
    .insert(billingWaitlist)
    .values({
      email,
      userId,
      region: requestCountry(request),
      createdAt: new Date(),
    })
    .onConflictDoNothing({ target: billingWaitlist.email });
  return json({
    ok: true,
    message: "如果开放了您所在的地区会通过邮箱通知您",
  });
}

// ------------------------------------------------------------------ admin

async function requireAdmin(
  request: Request,
  env: Env,
): Promise<SessionUser | Response> {
  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  if (user.role !== "admin") return fail("需要管理员权限。", 403);
  return user;
}

async function handleAdmin(
  request: Request,
  env: Env,
  action: string,
): Promise<Response> {
  const admin = await requireAdmin(request, env);
  if (admin instanceof Response) return admin;
  const db = getDb(env);

  if (action === "admin/config" && request.method === "GET") {
    return json({
      settings: await readBillingSettings(env),
      paymentOpen: waffoConfig(env) !== null,
    });
  }
  if (action === "admin/config" && request.method === "POST") {
    if (!originOk(request)) return fail("请求来源不正确。", 403);
    const body = (await request.json().catch(() => null)) as {
      settings?: unknown;
    } | null;
    const settings = normalizeBillingSettings(body?.settings);
    const values = {
      key: "settings",
      value: JSON.stringify(settings),
      updatedAt: new Date(),
    };
    await db
      .insert(billingConfig)
      .values(values)
      .onConflictDoUpdate({ target: billingConfig.key, set: values });
    return json({ settings });
  }
  if (action === "admin/orders" && request.method === "GET") {
    const rows = await db
      .select({
        id: billingOrder.id,
        plan: billingOrder.plan,
        months: billingOrder.months,
        amountCents: billingOrder.amountCents,
        status: billingOrder.status,
        providerRef: billingOrder.providerRef,
        createdAt: billingOrder.createdAt,
        paidAt: billingOrder.paidAt,
        ownerName: userTable.name,
        ownerEmail: userTable.email,
      })
      .from(billingOrder)
      .innerJoin(userTable, eq(billingOrder.userId, userTable.id))
      .orderBy(desc(billingOrder.createdAt))
      .limit(100);
    return json({
      items: rows.map((row) => ({
        ...row,
        createdAt: row.createdAt.getTime(),
        paidAt: row.paidAt?.getTime() ?? null,
      })),
    });
  }
  if (action === "admin/user-plan" && request.method === "GET") {
    const email = new URL(request.url).searchParams.get("email")?.trim() ?? "";
    const target = email
      ? await db.query.user.findFirst({
          where: eq(userTable.email, email),
          columns: { id: true, name: true, email: true },
        })
      : null;
    if (!target) return fail("没找到这个邮箱的账号。", 404);
    const row = await readUserPlan(env, target.id);
    return json({
      user: target,
      stored: row,
      effective: effectivePlan(row, Date.now()),
    });
  }
  if (action === "admin/grant" && request.method === "POST") {
    if (!originOk(request)) return fail("请求来源不正确。", 403);
    const body = (await request.json().catch(() => null)) as {
      email?: unknown;
      plan?: unknown;
      days?: unknown;
    } | null;
    const email = typeof body?.email === "string" ? body.email.trim() : "";
    const plan = body?.plan;
    const days = body?.days;
    if (plan !== "go" && plan !== "plus" && plan !== "pro")
      return fail("套餐不对。");
    if (
      typeof days !== "number" ||
      !Number.isInteger(days) ||
      days === 0 ||
      Math.abs(days) > 3650
    )
      return fail("天数不对（非零整数，正数开通/续期，负数扣回）。");
    const target = email
      ? await db.query.user.findFirst({
          where: eq(userTable.email, email),
          columns: { id: true, name: true, email: true },
        })
      : null;
    if (!target) return fail("没找到这个邮箱的账号。", 404);
    const store = billingStore(env);
    const current = await store.getUserPlan(target.id);
    const now = Date.now();
    const expiresAt = adjustedExpiry(current, days, now);
    // Deducting past now lands the account back on free immediately.
    const storedPlan: PlanId = expiresAt > now ? plan : "free";
    await store.setUserPlan(target.id, storedPlan, expiresAt);
    await store.log({
      userId: target.id,
      action: days > 0 ? "admin-grant" : "admin-deduct",
      plan,
      detail: `days=${days} by=${admin.id} expiresAt=${new Date(expiresAt).toISOString()}`,
    });
    return json({
      user: target,
      effective: effectivePlan({ plan: storedPlan, expiresAt }, now),
    });
  }

  if (action === "admin/waffo-product" && request.method === "GET") {
    // Read back the Waffo-side product (price check) without
    // minting a checkout session.
    const plan = new URL(request.url).searchParams.get("plan");
    if (plan !== "go" && plan !== "plus" && plan !== "pro")
      return fail("套餐不对。");
    const config = await waffoConfigWithProducts(env);
    const productId = config?.products[plan];
    if (!config || !productId) return fail("这个套餐还没有产品。", 503);
    const client = await waffoClient(config);
    const queried = await client.graphql.query<{
      onetimeProduct: {
        id: string;
        name: string;
        prices: Array<{
          currency: string;
          priceInfo: { amount: string };
        }>;
      } | null;
    }>({
      query: `query ($id: String!) {
        onetimeProduct(id: $id) {
          id name prices { currency priceInfo { amount } }
        }
      }`,
      variables: { id: productId },
    });
    return json({ plan, product: queried.data?.onetimeProduct ?? null });
  }
  if (action === "admin/waffo-product" && request.method === "POST") {
    // Create the Waffo one-time product for a plan from inside the
    // Worker (the private key exists only as a Worker secret) and
    // remember its ID in billing_config. Idempotent: an existing
    // product is price-synced to the current setting, never
    // duplicated.
    if (!originOk(request)) return fail("请求来源不正确。", 403);
    const body = (await request.json().catch(() => null)) as {
      plan?: unknown;
    } | null;
    const plan = body?.plan;
    if (plan !== "go" && plan !== "plus" && plan !== "pro")
      return fail("套餐不对。");
    const config = await waffoConfigWithProducts(env);
    if (!config) return fail("Waffo 还没有配置。", 503);
    const settings = await readBillingSettings(env);
    const setting = settings[plan];
    if (setting.priceCents === null) return fail("这个套餐还没定价。", 503);
    if (config.products[plan]) {
      // Reprice in place (new product version) so a settings price
      // change reaches Waffo without minting a new product.
      const client = await waffoClient(config);
      const { TaxCategory } = await import("@waffo/pancake-ts");
      await client.onetimeProducts.update({
        id: config.products[plan],
        prices: {
          USD: {
            amount: (setting.priceCents / 100).toFixed(2),
            taxCategory: TaxCategory.SaaS,
          },
        },
      });
      return json({
        plan,
        productId: config.products[plan],
        created: false,
        priceSynced: true,
      });
    }
    const names: Record<PaidPlanId, string> = {
      go: "Go",
      plus: "Plus",
      pro: "Pro",
    };
    const descriptions: Record<PaidPlanId, string> = {
      go: "12 months: create 1 OAuth app. Hosting stays on Free limits.",
      plus: "12 months: expanded hosting, fast publish review, 2 OAuth apps.",
      pro: "12 months: expanded hosting, fast publish review, unlimited OAuth apps.",
    };
    const client = await waffoClient(config);
    const { TaxCategory } = await import("@waffo/pancake-ts");
    const { product } = await client.onetimeProducts.create({
      storeId: config.storeId,
      name: names[plan],
      description: descriptions[plan],
      prices: {
        USD: {
          amount: (setting.priceCents / 100).toFixed(2),
          taxCategory: TaxCategory.SaaS,
        },
      },
      successUrl: "https://www.chengbuwan.com/pricing",
      metadata: { plan },
    });
    const row = await db.query.billingConfig.findFirst({
      where: eq(billingConfig.key, "waffo_products"),
    });
    const stored = row ? (JSON.parse(row.value) as Record<string, string>) : {};
    stored[plan] = product.id;
    const values = {
      key: "waffo_products",
      value: JSON.stringify(stored),
      updatedAt: new Date(),
    };
    await db
      .insert(billingConfig)
      .values(values)
      .onConflictDoUpdate({ target: billingConfig.key, set: values });
    return json({ plan, productId: product.id, created: true });
  }
  if (action === "admin/waffo-shop-setup" && request.method === "POST") {
    // One-time setup for shop/fk: generic product (USD+CNY prices,
    // per-order priceSnapshot carries the real amount), the two shop
    // webhooks, and the internal-token hash. Idempotent via
    // billing_config markers; the token itself never reaches here.
    if (!originOk(request)) return fail("请求来源不正确。", 403);
    const body = (await request.json().catch(() => null)) as {
      tokenHash?: unknown;
    } | null;
    const config = await waffoConfigWithProducts(env);
    if (!config) return fail("Waffo 还没有配置。", 503);
    if (
      typeof body?.tokenHash === "string" &&
      /^[0-9a-f]{64}$/.test(body.tokenHash)
    )
      await writeBillingConfigValue(
        env,
        "waffo_internal_token_hash",
        body.tokenHash,
      );
    const client = await waffoClient(config);
    let productId = await readBillingConfigValue(
      env,
      WAFFO_GENERIC_PRODUCT_KEY,
    );
    let productCreated = false;
    if (!productId) {
      const { TaxCategory } = await import("@waffo/pancake-ts");
      const { product } = await client.onetimeProducts.create({
        storeId: config.storeId,
        name: "chengbuwan shop order",
        description:
          "Generic product for shop.chengbuwan.com and fk.chengbuwan.com orders; the amount is set per order.",
        prices: {
          USD: { amount: "1.00", taxCategory: TaxCategory.DigitalGoods },
          CNY: { amount: "1.00", taxCategory: TaxCategory.DigitalGoods },
        },
        successUrl: "https://shop.chengbuwan.com/",
        metadata: { source: "generic-shop" },
      });
      productId = product.id;
      productCreated = true;
      await writeBillingConfigValue(env, WAFFO_GENERIC_PRODUCT_KEY, productId);
    }
    const storedWebhooks = JSON.parse(
      (await readBillingConfigValue(env, WAFFO_SHOP_WEBHOOKS_KEY)) ?? "{}",
    ) as Record<string, string>;
    const webhooks: Record<string, string> = { ...storedWebhooks };
    for (const url of WAFFO_SHOP_WEBHOOK_URLS) {
      if (webhooks[url]) continue;
      const { webhook } = await client.webhooks.add({
        storeId: config.storeId,
        channel: "http",
        url,
        events: ["order.completed", "refund.succeeded"],
        testMode: false,
      });
      webhooks[url] = webhook.id;
    }
    await writeBillingConfigValue(
      env,
      WAFFO_SHOP_WEBHOOKS_KEY,
      JSON.stringify(webhooks),
    );
    return json({
      productId,
      productCreated,
      merchantId: config.merchantId,
      storeId: config.storeId,
      webhooks,
    });
  }
  if (action === "admin/waitlist" && request.method === "GET") {
    const rows = await db.query.billingWaitlist.findMany({
      orderBy: desc(billingWaitlist.createdAt),
      limit: 500,
    });
    return json({
      count: rows.length,
      items: rows.map((row) => ({
        email: row.email,
        region: row.region,
        createdAt: row.createdAt.getTime(),
        notifiedAt: row.notifiedAt?.getTime() ?? null,
      })),
    });
  }
  if (action === "admin/waitlist/export" && request.method === "GET") {
    const rows = await db.query.billingWaitlist.findMany({
      orderBy: billingWaitlist.createdAt,
    });
    const csv =
      "email,region,created_at,notified_at\n" +
      rows
        .map((row) =>
          [
            row.email,
            row.region ?? "",
            row.createdAt.toISOString(),
            row.notifiedAt?.toISOString() ?? "",
          ]
            .map(csvCell)
            .join(","),
        )
        .join("\n");
    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="waitlist.csv"',
        "cache-control": "no-store",
      },
    });
  }
  if (action === "admin/waitlist/notify" && request.method === "POST") {
    if (!originOk(request)) return fail("请求来源不正确。", 403);
    const body = (await request.json().catch(() => null)) as {
      confirm?: unknown;
    } | null;
    // Explicit confirmation required; this never fires on its own.
    if (body?.confirm !== true)
      return fail("需要 confirm=true 才发送通知邮件。");
    const pending = await db.query.billingWaitlist.findMany({
      where: isNull(billingWaitlist.notifiedAt),
    });
    const { sendEmail } =
      await import("@/features/email/service/email.service");
    let sent = 0;
    for (const row of pending) {
      const result = await sendEmail(
        {
          db,
          env,
          executionCtx: {
            waitUntil: () => {},
            passThroughOnException: () => {},
          } as unknown as ExecutionContext,
        } as never,
        {
          to: row.email,
          subject: "订阅已在您所在的地区开放",
          html: "<p>你好，你加入等候列表的 Plus / Pro 订阅已在你所在的地区开放，可前往 https://www.chengbuwan.com/pricing 查看。</p>",
        },
      );
      if (result && typeof result === "object" && "ok" in result && result.ok) {
        await db
          .update(billingWaitlist)
          .set({ notifiedAt: new Date() })
          .where(eq(billingWaitlist.id, row.id));
        sent += 1;
      }
    }
    return json({ sent, total: pending.length });
  }
  return fail("Not found", 404);
}

export async function handleBilling(
  request: Request,
  env: Env,
): Promise<Response> {
  const url = new URL(request.url);
  const action = url.pathname.replace(/^\/api\/billing\/?/, "");
  try {
    if (action === "plans" && request.method === "GET")
      return handlePlans(request, env);
    if (action === "checkout" && request.method === "POST")
      return handleCheckout(request, env);
    if (action === "waffo/webhook" && request.method === "POST")
      return handleWaffoWebhook(request, env);
    if (action === "waffo-internal/checkout" && request.method === "POST")
      return handleWaffoInternalCheckout(request, env);
    if (action === "waffo-internal/query" && request.method === "POST")
      return handleWaffoInternalQuery(request, env);
    if (action === "waitlist" && request.method === "POST")
      return handleWaitlist(request, env);
    if (action.startsWith("admin/")) return handleAdmin(request, env, action);
    return fail("Not found", 404);
  } catch (error) {
    console.log(
      `billing ${action} failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return fail("服务暂时不可用，稍后再试。", 503);
  }
}
