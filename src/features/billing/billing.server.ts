import { and, desc, eq } from "drizzle-orm";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { user as userTable } from "@/lib/db/schema/auth.table";
import {
  billingConfig,
  billingLog,
  billingOrder,
  userPlan,
} from "@/lib/db/schema/billing.table";
import {
  adjustedExpiry,
  effectivePlan,
  normalizeBillingSettings,
  type BillingSettings,
  type BillingStore,
  type OrderRow,
  type PaidPlanId,
  type PlanId,
  type PlanQuotas,
  type UserPlanRow,
} from "./billing-core";
import type { AiPlan, AiQuotaWindow } from "@/features/ai/ai-models";

/**
 * Subscriptions (/pricing). No payment channel is integrated yet:
 * the pricing page shows plans and regions with purchase disabled,
 * and plans are granted manually from the admin panel. Benefits
 * (hosting limits, OAuth allowance, moderation lane) resolve from
 * the stored plan with a 7-day grace period after expiry.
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
      columns: { role: true, banned: true, banReason: true, banExpires: true },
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
    return { id: userId, role: row?.role ?? null };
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
    fastModeration: current.plan !== "free",
  };
}

function toOrderRow(row: typeof billingOrder.$inferSelect): OrderRow {
  return {
    id: row.id,
    userId: row.userId,
    plan: row.plan,
    months: row.months,
    amountFen: row.amountFen,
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

function publicPlan(setting: BillingSettings[PaidPlanId]) {
  return {
    // No payment channel yet: prices are displayed, purchase is not open.
    purchasable: false,
    priceFen: setting.priceFen,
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
  return json({
    paymentOpen: false,
    plans: {
      free: {
        quotas: settings.free.quotas,
        hosting: settings.free.hosting,
        oauthApps: settings.free.oauthApps,
      },
      plus: publicPlan(settings.plus),
      pro: publicPlan(settings.pro),
    },
    me,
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
      paymentOpen: false,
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
        amountFen: billingOrder.amountFen,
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
    if (plan !== "plus" && plan !== "pro") return fail("套餐不对。");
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
    if (action.startsWith("admin/")) return handleAdmin(request, env, action);
    return fail("Not found", 404);
  } catch (error) {
    console.log(
      `billing ${action} failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return fail("服务暂时不可用，稍后再试。", 503);
  }
}
