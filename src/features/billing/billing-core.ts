/**
 * Subscription core: plan settings and expiry math. No payment
 * channel is integrated; plans are granted manually from the admin
 * panel until one is. Storage sits behind BillingStore for tests.
 */

export type PlanId = "free" | "go" | "plus" | "pro";
export type PaidPlanId = "go" | "plus" | "pro";

/** Tier order; a lower-tier purchase never downgrades a higher plan. */
export const PLAN_RANK: Record<PlanId, number> = {
  free: 0,
  go: 1,
  plus: 2,
  pro: 3,
};

export interface PlanQuotas {
  /** Token limit per rolling 5 hours. */
  h5: number;
  /** Token limit per rolling day. */
  day: number;
  /** Token limit per rolling week. */
  week: number;
}

/** Hosting allowance; file/database caps are totals across all sites. */
export interface HostingLimits {
  sites: number;
  fileMB: number;
  dbMB: number;
}

export interface PaidPlanSetting {
  /** On sale. Off (or unpriced) shows as coming soon, never a price. */
  enabled: boolean;
  /** Annual price in USD cents; null = not priced yet. */
  priceCents: number | null;
  hosting: HostingLimits;
  /** OAuth apps the user may create; null = unlimited. */
  oauthApps: number | null;
}

export interface BillingSettings {
  free: { quotas: PlanQuotas; hosting: HostingLimits; oauthApps: number };
  go: PaidPlanSetting;
  plus: PaidPlanSetting;
  pro: PaidPlanSetting;
}

const FREE_QUOTAS: PlanQuotas = { h5: 30_000, day: 100_000, week: 300_000 };

/**
 * Owner-set defaults (2026-12-20): Plus $1.49/year, Pro $2.24/year (converted from ¥10/¥15 at 1 USD ≈ 6.70 CNY at the owner's direction; USD only), both
 * on sale. Hosting: 5 sites, 20MB files total, 10MB database total
 * (free: 2 / 5MB / 5MB). OAuth apps: Plus 2, Pro unlimited, free 0.
 * Go (2026-12-21, owner's words: "就一个oauth权利"; repriced
 * same day to about ¥0.08): $0.01/year, exactly one benefit — 1 OAuth app. Hosting stays at
 * the free limits and there is no fast review lane.
 * Paid plans carry no AI token quota at all: AI is a free service
 * with the same quota on every plan (owner decision 2026-12-20), so
 * there is deliberately no paid AI quota field anywhere.
 * All of it remains admin-editable; these are only the starting values.
 */
export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  free: {
    quotas: FREE_QUOTAS,
    hosting: { sites: 2, fileMB: 5, dbMB: 5 },
    oauthApps: 0,
  },
  go: {
    enabled: true,
    priceCents: 1,
    hosting: { sites: 2, fileMB: 5, dbMB: 5 },
    oauthApps: 1,
  },
  plus: {
    enabled: true,
    priceCents: 149,
    hosting: { sites: 5, fileMB: 20, dbMB: 10 },
    oauthApps: 2,
  },
  pro: {
    enabled: true,
    priceCents: 224,
    hosting: { sites: 5, fileMB: 20, dbMB: 10 },
    oauthApps: null,
  },
};

const MAX_QUOTA = 100_000_000;
const MAX_PRICE_CENTS = 1_000_000; // $10,000/year sanity ceiling

function quotaValue(value: unknown, fallback: number): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= MAX_QUOTA
    ? value
    : fallback;
}

function quotasOrNull(value: unknown): PlanQuotas | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const quotas = {
    h5: quotaValue(raw.h5, 0),
    day: quotaValue(raw.day, 0),
    week: quotaValue(raw.week, 0),
  };
  return quotas.h5 && quotas.day && quotas.week ? quotas : null;
}

function hostingLimits(value: unknown, fallback: HostingLimits): HostingLimits {
  if (!value || typeof value !== "object") return { ...fallback };
  const raw = value as Record<string, unknown>;
  const pick = (v: unknown, fb: number, max: number) =>
    typeof v === "number" && Number.isInteger(v) && v > 0 && v <= max ? v : fb;
  return {
    sites: pick(raw.sites, fallback.sites, 100),
    fileMB: pick(raw.fileMB, fallback.fileMB, 10_240),
    dbMB: pick(raw.dbMB, fallback.dbMB, 10_240),
  };
}

function oauthAppsValue(
  value: unknown,
  fallback: number | null,
): number | null {
  if (value === null) return null;
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 10_000
    ? value
    : fallback;
}

function paidSetting(
  value: unknown,
  fallback: PaidPlanSetting,
): PaidPlanSetting {
  if (!value || typeof value !== "object") return structuredClone(fallback);
  const raw = value as Record<string, unknown>;
  const priceCents =
    typeof raw.priceCents === "number" &&
    Number.isInteger(raw.priceCents) &&
    raw.priceCents > 0 &&
    raw.priceCents <= MAX_PRICE_CENTS
      ? raw.priceCents
      : null;
  return {
    enabled: raw.enabled === true,
    priceCents,
    hosting: hostingLimits(raw.hosting, fallback.hosting),
    oauthApps: oauthAppsValue(raw.oauthApps, fallback.oauthApps),
  };
}

/** Settings from storage, repaired field by field; never throws. */
export function normalizeBillingSettings(value: unknown): BillingSettings {
  if (!value || typeof value !== "object")
    return structuredClone(DEFAULT_BILLING_SETTINGS);
  const raw = value as Record<string, unknown>;
  const freeRaw =
    raw.free && typeof raw.free === "object"
      ? (raw.free as Record<string, unknown>)
      : {};
  return {
    free: {
      quotas:
        quotasOrNull(freeRaw.quotas) ?? DEFAULT_BILLING_SETTINGS.free.quotas,
      hosting: hostingLimits(
        freeRaw.hosting,
        DEFAULT_BILLING_SETTINGS.free.hosting,
      ),
      oauthApps:
        oauthAppsValue(freeRaw.oauthApps, 0) ??
        DEFAULT_BILLING_SETTINGS.free.oauthApps,
    },
    go: paidSetting(raw.go, DEFAULT_BILLING_SETTINGS.go),
    plus: paidSetting(raw.plus, DEFAULT_BILLING_SETTINGS.plus),
    pro: paidSetting(raw.pro, DEFAULT_BILLING_SETTINGS.pro),
  };
}

/** A plan can be bought only when on sale and priced. */
export function planPurchasable(setting: PaidPlanSetting): boolean {
  return setting.enabled && setting.priceCents !== null;
}

export interface UserPlanRow {
  plan: PlanId;
  /** Epoch ms; the paid plan holds while this is in the future. */
  expiresAt: number;
}

/** Days after expiry during which paid benefits still hold. */
export const GRACE_DAYS = 7;

/**
 * The plan in force right now. A paid plan holds through its expiry
 * plus a 7-day grace period, then falls back to free (over-limit
 * sites/data are kept but cannot grow; see /pricing expiry rules).
 */
export function effectivePlan(
  row: UserPlanRow | null,
  now: number,
): { plan: PlanId; expiresAt: number | null; inGrace: boolean } {
  if (row && row.plan !== "free") {
    if (row.expiresAt > now)
      return { plan: row.plan, expiresAt: row.expiresAt, inGrace: false };
    if (row.expiresAt + GRACE_DAYS * 24 * 3600_000 > now)
      return { plan: row.plan, expiresAt: row.expiresAt, inGrace: true };
  }
  return { plan: "free", expiresAt: null, inGrace: false };
}

/** Calendar months added to a timestamp (UTC, day clamped). */
export function addMonths(fromMs: number, months: number): number {
  const date = new Date(fromMs);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.getTime();
}

/**
 * New expiry after granting `months` of a paid plan. Renewals stack on
 * the current expiry (never shorten what was already paid for), even
 * when switching between Plus and Pro.
 */
export function grantedExpiry(
  current: UserPlanRow | null,
  months: number,
  now: number,
): number {
  const base =
    current && current.plan !== "free" && current.expiresAt > now
      ? current.expiresAt
      : now;
  return addMonths(base, months);
}

/** Admin day adjustment: positive extends (stacking), negative deducts. */
export function adjustedExpiry(
  current: UserPlanRow | null,
  days: number,
  now: number,
): number {
  const base =
    days > 0
      ? current && current.plan !== "free" && current.expiresAt > now
        ? current.expiresAt
        : now
      : (current?.expiresAt ?? now);
  return base + days * 24 * 3600_000;
}

export type OrderStatus = "pending" | "paid" | "closed";

export interface OrderRow {
  id: string;
  userId: string;
  plan: PaidPlanId;
  months: number;
  amountCents: number;
  status: OrderStatus;
  providerRef: string | null;
  createdAt: number;
  paidAt: number | null;
}

export interface BillingStore {
  getOrder(id: string): Promise<OrderRow | null>;
  /**
   * pending -> paid, exactly once. Returns true only for the caller
   * that won the transition; that caller grants the plan.
   */
  markOrderPaid(
    id: string,
    providerRef: string,
    paidAt: number,
  ): Promise<boolean>;
  getUserPlan(userId: string): Promise<UserPlanRow | null>;
  setUserPlan(userId: string, plan: PlanId, expiresAt: number): Promise<void>;
  log(entry: {
    userId: string;
    action: string;
    plan: string;
    detail: string;
  }): Promise<void>;
}

export type ConfirmResult =
  | "granted"
  | "already"
  | "mismatch"
  | "not-found"
  | "expired";

/** A pending order is payable for 2 hours; after that it never grants. */
export const ORDER_TTL_MS = 2 * 3600_000;

export function orderExpired(
  order: Pick<OrderRow, "createdAt">,
  now: number,
): boolean {
  return now - order.createdAt > ORDER_TTL_MS;
}

/**
 * Provider display amount ("1.49", 1.49) to integer cents; null when
 * unparseable. Display strings only — a bare integer string is read
 * as whole currency units, never as minor units, so a provider field
 * that changes units fails closed instead of matching by accident.
 */
export function parseDisplayAmountToCents(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    const cents = Math.round(value * 100);
    return Math.abs(value * 100 - cents) < 1e-6 ? cents : null;
  }
  if (typeof value !== "string") return null;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "0").padEnd(2, "0"));
}

/**
 * One CSV cell: always quoted (embedded quotes doubled), and a
 * leading formula character (= + - @ tab CR) is neutralised with a
 * leading apostrophe so spreadsheet apps never execute the cell.
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

/**
 * Grant a paid order once. The amount is checked against the order
 * (which was priced server-side at checkout), never against anything
 * the browser sent. An order past its 2-hour life never grants, even
 * if the provider still collected the money (refund is manual).
 */
export async function confirmOrderPaid(
  store: BillingStore,
  order: OrderRow,
  trade: { tradeNo: string; amountCents: number },
  now: number,
): Promise<ConfirmResult> {
  if (trade.amountCents !== order.amountCents) return "mismatch";
  if (order.status === "pending" && orderExpired(order, now)) return "expired";
  if (order.status === "paid") return "already";
  if (order.status !== "pending") return "mismatch";
  const won = await store.markOrderPaid(order.id, trade.tradeNo, now);
  if (!won) return "already";
  const current = await store.getUserPlan(order.userId);
  // A lower-tier order paid while a higher plan is in force (e.g. a
  // Pro account buying Go to test payment) must not downgrade the
  // account or stack cheap months onto the higher plan's expiry.
  // The order stays paid; the log names it for a manual refund.
  if (
    current &&
    current.expiresAt > now &&
    PLAN_RANK[current.plan] > PLAN_RANK[order.plan]
  ) {
    await store.log({
      userId: order.userId,
      action: "order-paid-lower-tier",
      plan: order.plan,
      detail: `order=${order.id} months=${order.months} amountCents=${order.amountCents} keptPlan=${current.plan}`,
    });
    return "granted";
  }
  const expiresAt = grantedExpiry(current, order.months, now);
  await store.setUserPlan(order.userId, order.plan, expiresAt);
  await store.log({
    userId: order.userId,
    action: "order-paid",
    plan: order.plan,
    detail: `order=${order.id} months=${order.months} amountCents=${order.amountCents} expiresAt=${new Date(expiresAt).toISOString()}`,
  });
  return "granted";
}

/** Order number: unique, <= 64 chars. */
export function newOrderId(now = Date.now()): string {
  const random = new Uint8Array(8);
  crypto.getRandomValues(random);
  const suffix = [...random]
    .map((byte) => "0123456789abcdefghijklmnopqrstuvwxyz"[byte % 36])
    .join("");
  return `B${now.toString(36)}${suffix}`;
}
