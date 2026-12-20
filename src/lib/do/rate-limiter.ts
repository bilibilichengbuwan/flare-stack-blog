import { DurableObject } from "cloudflare:workers";
import type { Duration } from "@/lib/duration";
import { ms } from "@/lib/duration";

interface BucketState {
  tokens: number;
  lastRefill: number;
}

export type RateLimitOptions = {
  capacity: number;
  interval: Duration;
  cost?: number;
};

export class RateLimiter extends DurableObject {
  private state: BucketState;
  private CLEANUP_INTERVAL = ms("7d");

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.state = {
      tokens: 0,
      lastRefill: 0,
    };

    void ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get<BucketState>("bucket");
      if (stored) {
        this.state = stored;
      }
    });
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
    this.ctx.waitUntil(
      Promise.all([
        this.ctx.storage.put("bucket", this.state),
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
   */
  private quotaEvents: Array<{ at: number; cost: number }> | null = null;

  private async loadQuotaEvents() {
    if (!this.quotaEvents) {
      this.quotaEvents =
        (await this.ctx.storage.get<Array<{ at: number; cost: number }>>(
          "quota-events",
        )) ?? [];
    }
    return this.quotaEvents;
  }

  private windowState(
    events: Array<{ at: number; cost: number }>,
    windows: Array<{ name: string; limit: number; windowMs: number }>,
    now: number,
  ) {
    return windows.map((w) => {
      const inWindow = events.filter((e) => e.at > now - w.windowMs);
      const used = inWindow.reduce((sum, e) => sum + e.cost, 0);
      const oldest = inWindow.length
        ? Math.min(...inWindow.map((e) => e.at))
        : null;
      return {
        name: w.name,
        limit: w.limit,
        used,
        remaining: Math.max(0, w.limit - used),
        // When enough usage ages out to free space again (approx: oldest
        // event leaving the window).
        resetAt: used >= w.limit && oldest ? oldest + w.windowMs : null,
      };
    });
  }

  async peekQuotaWindows({
    windows,
  }: {
    windows: Array<{ name: string; limit: number; windowMs: number }>;
  }) {
    const events = await this.loadQuotaEvents();
    return this.windowState(events, windows, Date.now());
  }

  async chargeQuotaWindows({
    windows,
    cost,
  }: {
    windows: Array<{ name: string; limit: number; windowMs: number }>;
    cost: number;
  }) {
    const now = Date.now();
    const events = await this.loadQuotaEvents();
    const maxWindow = Math.max(...windows.map((w) => w.windowMs));
    this.quotaEvents = events.filter((e) => e.at > now - maxWindow);
    const charged = Math.max(0, Math.ceil(cost));
    this.quotaEvents.push({ at: now, cost: charged });
    const total =
      ((await this.ctx.storage.get<number>("quota-total")) ?? 0) + charged;
    this.ctx.waitUntil(
      Promise.all([
        this.ctx.storage.put("quota-events", this.quotaEvents),
        this.ctx.storage.put("quota-total", total),
        this.ctx.storage.setAlarm(now + this.CLEANUP_INTERVAL),
      ]),
    );
    return this.windowState(this.quotaEvents, windows, now);
  }

  /**
   * Admin quota reset: clear the rolling-window charge events so every
   * window reads zero again. The all-time total is statistics, kept.
   */
  async resetQuotaWindows(): Promise<void> {
    this.quotaEvents = [];
    await this.ctx.storage.put("quota-events", this.quotaEvents);
  }

  /** All-time charged total for this bucket (admin usage view). */
  async quotaTotal(): Promise<number> {
    return (await this.ctx.storage.get<number>("quota-total")) ?? 0;
  }

  // 清理不活跃的数据
  async alarm() {
    const now = Date.now();
    if (now - this.state.lastRefill > this.CLEANUP_INTERVAL) {
      // The all-time quota total outlives the cleanup; everything else goes.
      const total = await this.ctx.storage.get<number>("quota-total");
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      if (total) await this.ctx.storage.put("quota-total", total);
    } else {
      await this.ctx.storage.setAlarm(now + this.CLEANUP_INTERVAL);
    }
  }
}
