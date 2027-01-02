import { DurableObject } from "cloudflare:workers";
import type { Duration } from "@/lib/duration";
import { ms } from "@/lib/duration";
import {
  planExtend,
  planReserve,
  planSettle,
  pruneEvents,
  pruneReservations,
  quotaWindowStates,
  type QuotaEvent,
  type QuotaReservation,
  type QuotaWindowSpec,
} from "./quota-reservation";

interface BucketState {
  tokens: number;
  lastRefill: number;
}

export type RateLimitOptions = {
  capacity: number;
  interval: Duration;
  cost?: number;
};

/**
 * One Durable Object per bucket name. Two unrelated jobs share it:
 * token-bucket rate limits (checkLimit) and rolling-window token quota
 * with atomic reserve/settle for AI calls (ai-quota:<userId> buckets).
 *
 * All state is loaded in the constructor under blockConcurrencyWhile and
 * kept authoritative in memory; every mutation is applied synchronously
 * before the first await, so concurrent RPCs cannot interleave between
 * "check" and "hold" — that is what makes reservations atomic.
 * Persistence follows the mutation and is awaited before replying.
 */
export class RateLimiter extends DurableObject {
  private state: BucketState = { tokens: 0, lastRefill: 0 };
  private quotaEvents: QuotaEvent[] = [];
  private reservations: QuotaReservation[] = [];
  private quotaTotalValue = 0;
  private lastActivity = 0;
  private CLEANUP_INTERVAL = ms("7d");

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const [bucket, events, reservations, total, activity] = await Promise.all(
        [
          ctx.storage.get<BucketState>("bucket"),
          ctx.storage.get<QuotaEvent[]>("quota-events"),
          ctx.storage.get<QuotaReservation[]>("quota-reservations"),
          ctx.storage.get<number>("quota-total"),
          ctx.storage.get<number>("last-activity"),
        ],
      );
      if (bucket) this.state = bucket;
      if (Array.isArray(events)) this.quotaEvents = events;
      if (Array.isArray(reservations)) this.reservations = reservations;
      if (typeof total === "number") this.quotaTotalValue = total;
      if (typeof activity === "number") this.lastActivity = activity;
    });
  }

  private touch(now: number) {
    this.lastActivity = now;
  }

  /** Persist quota state + schedule cleanup; call after mutating. */
  private async persistQuota(now: number) {
    await this.ctx.storage.put({
      "quota-events": this.quotaEvents,
      "quota-reservations": this.reservations,
      "quota-total": this.quotaTotalValue,
      "last-activity": this.lastActivity,
    });
    await this.ctx.storage.setAlarm(now + this.CLEANUP_INTERVAL);
  }

  checkLimit({ capacity, interval, cost = 1 }: RateLimitOptions): {
    allowed: boolean;
    remaining: number;
    retryAfterMs: number;
  } {
    if (cost > capacity) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: -1,
      };
    }

    const now = Date.now();
    const intervalMs = ms(interval);
    const rate = capacity / intervalMs;

    // 初始化
    if (this.state.lastRefill === 0) {
      this.state.lastRefill = now;
      this.state.tokens = capacity;
    }

    // 计算新令牌数（不立即更新状态）
    const timeSinceLastRefill = now - this.state.lastRefill;
    const tokensToAdd = timeSinceLastRefill * rate;
    const currentTokens = Math.min(capacity, this.state.tokens + tokensToAdd);

    // 检查是否有足够令牌
    if (currentTokens < cost) {
      return {
        allowed: false,
        remaining: Math.floor(currentTokens),
        retryAfterMs: Math.ceil((cost - currentTokens) / rate),
      };
    }

    // 允许请求，更新状态
    this.state.tokens = currentTokens - cost;
    this.state.lastRefill = now;
    this.touch(now);
    this.ctx.waitUntil(
      Promise.all([
        this.ctx.storage.put("bucket", this.state),
        this.ctx.storage.put("last-activity", this.lastActivity),
        this.ctx.storage.setAlarm(now + this.CLEANUP_INTERVAL),
      ]),
    );

    return {
      allowed: true,
      remaining: Math.floor(this.state.tokens),
      retryAfterMs: 0,
    };
  }

  /**
   * Rolling-window quota (e.g. AI tokens: 30k/5h, 100k/day, 300k/week).
   * Charge events are kept for the longest window and pruned after.
   * Active reservations count as used in every window, so peeking (user
   * quota display, admin usage view) already nets out in-flight holds.
   */
  async peekQuotaWindows({ windows }: { windows: QuotaWindowSpec[] }) {
    const now = Date.now();
    this.quotaEvents = pruneEvents(this.quotaEvents, windows, now);
    this.reservations = pruneReservations(this.reservations, now);
    return quotaWindowStates(this.quotaEvents, this.reservations, windows, now);
  }

  /**
   * Atomically hold `amount` against every window and take a
   * concurrency slot for `kind`, before any upstream call. See
   * planReserve for the partial-hold rule.
   */
  async reserveQuota(input: {
    windows: QuotaWindowSpec[];
    amount: number;
    kind: string;
    maxConcurrent: number;
    ttlMs: number;
    minPartial: number;
  }) {
    const now = Date.now();
    this.quotaEvents = pruneEvents(this.quotaEvents, input.windows, now);
    const result = planReserve({
      events: this.quotaEvents,
      reservations: this.reservations,
      windows: input.windows,
      amount: input.amount,
      kind: input.kind,
      maxConcurrent: input.maxConcurrent,
      ttlMs: input.ttlMs,
      minPartial: input.minPartial,
      id: crypto.randomUUID(),
      now,
    });
    // Mutation above is synchronous; persistence can safely await now.
    this.reservations = pruneReservations(this.reservations, now);
    if (result.ok) {
      this.reservations = [...this.reservations, result.reservation];
      this.touch(now);
      await this.persistQuota(now);
      return {
        ok: true as const,
        reservationId: result.reservation.id,
        held: result.reservation.amount,
        partial: result.partial,
        windows: result.windows,
      };
    }
    return {
      ok: false as const,
      reason: result.reason,
      windows: result.windows,
    };
  }

  /** Grow a hold before an extra upstream call; refreshes its expiry. */
  async extendQuotaReservation(input: {
    windows: QuotaWindowSpec[];
    reservationId: string;
    extra: number;
    ttlMs: number;
  }) {
    const now = Date.now();
    this.quotaEvents = pruneEvents(this.quotaEvents, input.windows, now);
    const result = planExtend({
      events: this.quotaEvents,
      reservations: this.reservations,
      windows: input.windows,
      reservationId: input.reservationId,
      extra: input.extra,
      ttlMs: input.ttlMs,
      now,
    });
    if (result.ok) {
      this.reservations = result.reservations;
      this.touch(now);
      await this.persistQuota(now);
    } else {
      this.reservations = pruneReservations(this.reservations, now);
    }
    return result.ok
      ? {
          ok: true as const,
          held: result.held,
          partial: result.partial,
          windows: result.windows,
        }
      : { ok: false as const, held: result.held, windows: result.windows };
  }

  /**
   * Settle a reservation at the actual cost (refund the difference), or
   * release it with actual=0. Failure paths settle at their minimum
   * charge the same way. Also releases the concurrency slot.
   */
  async settleQuota(input: {
    windows: QuotaWindowSpec[];
    reservationId: string;
    actual: number;
  }) {
    const now = Date.now();
    const result = planSettle({
      events: this.quotaEvents,
      reservations: this.reservations,
      windows: input.windows,
      reservationId: input.reservationId,
      actual: input.actual,
      now,
    });
    this.quotaEvents = result.events;
    this.reservations = result.reservations;
    this.quotaTotalValue += result.charged;
    this.touch(now);
    await this.persistQuota(now);
    return { charged: result.charged, windows: result.windows };
  }

  /**
   * Legacy direct charge without a reservation. Kept for compatibility;
   * capped at the smallest window limit so one call can never blow past
   * a whole window. New AI paths reserve/settle instead.
   */
  async chargeQuotaWindows({
    windows,
    cost,
  }: {
    windows: QuotaWindowSpec[];
    cost: number;
  }) {
    const now = Date.now();
    const cap = windows.length ? Math.min(...windows.map((w) => w.limit)) : 0;
    const charged = Math.max(0, Math.min(Math.ceil(cost), cap));
    this.quotaEvents = pruneEvents(this.quotaEvents, windows, now);
    if (charged > 0) this.quotaEvents.push({ at: now, cost: charged });
    this.reservations = pruneReservations(this.reservations, now);
    this.quotaTotalValue += charged;
    this.touch(now);
    await this.persistQuota(now);
    return quotaWindowStates(this.quotaEvents, this.reservations, windows, now);
  }

  /**
   * Admin quota reset: clear charge events and any in-flight holds so
   * every window reads zero again. The all-time total is statistics,
   * kept. A request still in flight settles afterwards at its actual
   * cost (its reservation is simply gone).
   */
  async resetQuotaWindows(): Promise<void> {
    this.quotaEvents = [];
    this.reservations = [];
    this.touch(Date.now());
    await this.persistQuota(Date.now());
  }

  private riskHits: number[] = [];

  /**
   * 风控滑动窗口计数：记一次失败/滥用信号，返回窗口内次数。
   * 只在信号发生时调用（登录失败、验证失败、撞限流、刷评论），
   * 普通请求不碰。数组封顶 200，防单个主体把存储撑大。
   */
  async hitWindow({ windowMs }: { windowMs: number }): Promise<number> {
    const now = Date.now();
    if (this.riskHits.length === 0) {
      const stored = await this.ctx.storage.get<number[]>("risk-hits");
      if (Array.isArray(stored)) this.riskHits = stored;
    }
    this.riskHits = this.riskHits
      .filter((at) => now - at < windowMs)
      .slice(-199);
    this.riskHits.push(now);
    this.touch(now);
    await Promise.all([
      this.ctx.storage.put("risk-hits", this.riskHits),
      this.ctx.storage.put("last-activity", this.lastActivity),
      this.ctx.storage.setAlarm(now + this.CLEANUP_INTERVAL),
    ]);
    return this.riskHits.length;
  }

  /** 封禁触发后清掉窗口，避免解封后旧信号立刻再触发。 */
  async clearWindow(): Promise<void> {
    this.riskHits = [];
    await this.ctx.storage.delete("risk-hits");
  }

  /** All-time charged total for this bucket (admin usage view). */
  async quotaTotal(): Promise<number> {
    return this.quotaTotalValue;
  }

  // 清理不活跃的数据
  async alarm() {
    const now = Date.now();
    const lastSeen = Math.max(this.state.lastRefill, this.lastActivity);
    if (now - lastSeen > this.CLEANUP_INTERVAL) {
      // The all-time quota total outlives the cleanup; everything else goes.
      const total = this.quotaTotalValue;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.state = { tokens: 0, lastRefill: 0 };
      this.quotaEvents = [];
      this.reservations = [];
      this.lastActivity = 0;
      if (total) await this.ctx.storage.put("quota-total", total);
    } else {
      await this.ctx.storage.setAlarm(now + this.CLEANUP_INTERVAL);
    }
  }
}
