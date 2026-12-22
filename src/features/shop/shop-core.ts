/** Pure shop math/validation, shared by server and tests. Prices: CNY fen. */

export const SHOP_ORDER_TTL_MS = 2 * 60 * 60 * 1000;

export function yuan(fen: number): string {
  return `¥${(fen / 100).toFixed(2)}`;
}

/** "12.30" for Waffo priceSnapshot. */
export function fenToAmount(fen: number): string {
  return (fen / 100).toFixed(2);
}

export function parseYuanToFen(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0)
    return Math.round(raw * 100);
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  return Math.round(Number(text) * 100);
}

export function slugify(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || `item-${Date.now().toString(36)}`;
}

export interface CouponLike {
  type: "percent" | "fixed";
  value: number;
  minAmountFen: number;
  maxUses: number | null;
  usedCount: number;
  expiresAt: number | null;
  active: boolean;
}

export function couponDiscount(
  coupon: CouponLike,
  goodsFen: number,
  now: number,
): { discountFen: number } | { error: string } {
  if (!coupon.active) return { error: "优惠券已停用。" };
  if (coupon.expiresAt !== null && coupon.expiresAt < now)
    return { error: "优惠券已过期。" };
  if (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses)
    return { error: "优惠券已被领完。" };
  if (goodsFen < coupon.minAmountFen)
    return { error: `满 ${yuan(coupon.minAmountFen)} 才能用这张券。` };
  const raw =
    coupon.type === "percent"
      ? Math.floor((goodsFen * Math.min(coupon.value, 100)) / 100)
      : coupon.value;
  return { discountFen: Math.max(0, Math.min(raw, goodsFen)) };
}

export function newShopOrderId(now = Date.now()): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `S${now.toString(36).toUpperCase()}${rand}`;
}

export const ORDER_STATUS_LABEL: Record<string, string> = {
  pending: "待付款",
  paid: "已付款",
  delivered: "已发货",
  shipped: "已发货",
  completed: "已完成",
  closed: "已关闭",
  refunded: "已退款",
};
