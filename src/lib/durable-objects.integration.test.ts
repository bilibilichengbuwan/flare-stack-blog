import { runDurableObjectAlarm } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleAuthRequest } from "@/lib/http/handle-auth-request";

vi.mock("@/lib/captcha", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/captcha")>()),
  captchaGate: () => ({
    mode: "enforce",
    secret: "test-secret-at-least-16-bytes",
  }),
  verifyCapToken: vi.fn(() => Promise.resolve(true)),
  verifySlideToken: vi.fn(() => Promise.resolve(true)),
}));

describe("Durable Objects Integration", () => {
  describe("RateLimiter", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("should allow request if there are enough tokens", async () => {
      const rateLimiter = exports.RateLimiter.getByName("user-1");

      const result = await rateLimiter.checkLimit({
        capacity: 5,
        interval: "1m",
      });

      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(4);
      expect(result.retryAfterMs).toBe(0);
    });

    it("should reject request if there are not enough tokens", async () => {
      const rateLimiter = exports.RateLimiter.getByName("user-2");

      for (let i = 0; i < 5; i++) {
        await rateLimiter.checkLimit({ capacity: 5, interval: "1m" });
      }

      const result = await rateLimiter.checkLimit({
        capacity: 5,
        interval: "1m",
      });

      expect(result.allowed).toBe(false);
      expect(result.remaining).toBe(0);
    });

    it("should reject request if cost is greater than capacity", async () => {
      const rateLimiter = exports.RateLimiter.getByName("user-3");

      const result = await rateLimiter.checkLimit({
        capacity: 5,
        interval: "1m",
        cost: 6,
      });

      expect(result.allowed).toBe(false);
      expect(result.remaining).toBe(0);
      expect(result.retryAfterMs).toBe(-1);
    });

    it("should refill tokens after time passes", async () => {
      const rateLimiter = exports.RateLimiter.getByName("user-4");

      const config = { capacity: 5, interval: "1m" as const };

      for (let i = 0; i < 5; i++) {
        await rateLimiter.checkLimit(config);
      }

      await vi.advanceTimersByTimeAsync(11900);

      const result = await rateLimiter.checkLimit(config);
      expect(result.allowed).toBe(false);

      await vi.advanceTimersByTimeAsync(200);

      const resultSuccess = await rateLimiter.checkLimit(config);
      expect(resultSuccess.allowed).toBe(true);
    });

    it("should correctly calculate retry after time", async () => {
      const rateLimiter = exports.RateLimiter.getByName("user-5");

      const result = await rateLimiter.checkLimit({
        capacity: 5,
        interval: "1m",
      });

      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(4);
      expect(result.retryAfterMs).toBe(0);

      for (let i = 0; i < 4; i++) {
        await rateLimiter.checkLimit({ capacity: 5, interval: "1m" });
      }

      const rejected = await rateLimiter.checkLimit({
        capacity: 5,
        interval: "1m",
      });

      expect(rejected.allowed).toBe(false);
      expect(rejected.remaining).toBe(0);
      expect(rejected.retryAfterMs).toBe(12 * 1000);
    });

    it("should handle custom cost", async () => {
      const rateLimiter = exports.RateLimiter.getByName("user-6");

      const result = await rateLimiter.checkLimit({
        capacity: 5,
        interval: "1m",
        cost: 2,
      });

      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(3);
      expect(result.retryAfterMs).toBe(0);
    });

    describe("alarm cleanup", () => {
      const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

      it("should clean up inactive DO after 7 days", async () => {
        const rateLimiter = exports.RateLimiter.getByName("cleanup-1");

        await rateLimiter.checkLimit({ capacity: 5, interval: "1m" });

        await vi.advanceTimersByTimeAsync(SEVEN_DAYS_MS + 1000);

        const alarmRan = await runDurableObjectAlarm(rateLimiter);
        expect(alarmRan).toBe(true);

        const result = await rateLimiter.checkLimit({
          capacity: 5,
          interval: "1m",
        });

        expect(result.allowed).toBe(true);
        expect(result.remaining).toBe(4);
      });

      it("should renew alarm if DO is still active", async () => {
        const rateLimiter = exports.RateLimiter.getByName("cleanup-2");

        await rateLimiter.checkLimit({ capacity: 5, interval: "1m" });

        await vi.advanceTimersByTimeAsync(3 * 24 * 60 * 60 * 1000);

        await rateLimiter.checkLimit({ capacity: 5, interval: "1m" });

        await vi.advanceTimersByTimeAsync(5 * 24 * 60 * 60 * 1000);

        const alarmRan = await runDurableObjectAlarm(rateLimiter);
        expect(alarmRan).toBe(true);

        const result = await rateLimiter.checkLimit({
          capacity: 5,
          interval: "1m",
        });

        expect(result.allowed).toBe(true);
        expect(result.remaining).toBe(4);
      });
    });

    describe("quota reservations", () => {
      const windows = [
        { name: "5h", limit: 30_000, windowMs: 5 * 3600_000 },
        { name: "day", limit: 100_000, windowMs: 24 * 3600_000 },
      ];
      const reserve = (
        limiter: ReturnType<typeof exports.RateLimiter.getByName>,
        amount = 9_000,
      ) =>
        limiter.reserveQuota({
          windows,
          amount,
          kind: "chat",
          maxConcurrent: 2,
          ttlMs: 15 * 60_000,
          minPartial: 2_000,
        });

      it("holds quota atomically and settles at the actual cost", async () => {
        const limiter = exports.RateLimiter.getByName("quota-1");
        const first = await reserve(limiter);
        expect(first.ok).toBe(true);
        if (!first.ok) return;
        expect(first.held).toBe(9_000);
        const peeked = await limiter.peekQuotaWindows({ windows });
        expect(peeked[0].remaining).toBe(21_000);

        const settled = await limiter.settleQuota({
          windows,
          reservationId: first.reservationId,
          actual: 1_200,
        });
        expect(settled.charged).toBe(1_200);
        expect(settled.windows[0].remaining).toBe(28_800);
        expect(await limiter.quotaTotal()).toBe(1_200);
      });

      it("caps concurrency and refuses over-quota holds", async () => {
        const limiter = exports.RateLimiter.getByName("quota-2");
        const a = await reserve(limiter);
        const b = await reserve(limiter);
        expect(a.ok && b.ok).toBe(true);
        const third = await reserve(limiter);
        expect(third).toEqual(
          expect.objectContaining({ ok: false, reason: "concurrency" }),
        );
        if (a.ok) {
          await limiter.settleQuota({
            windows,
            reservationId: a.reservationId,
            actual: 29_000,
          });
        }
        // 29k settled + 9k still held: nothing left to reserve.
        const refused = await reserve(limiter);
        expect(refused).toEqual(
          expect.objectContaining({ ok: false, reason: "quota" }),
        );
        if (b.ok) {
          await limiter.settleQuota({
            windows,
            reservationId: b.reservationId,
            actual: 0,
          });
        }
      });

      it("admin reset clears events and holds but keeps the total", async () => {
        const limiter = exports.RateLimiter.getByName("quota-3");
        const held = await reserve(limiter);
        expect(held.ok).toBe(true);
        await limiter.resetQuotaWindows();
        const peeked = await limiter.peekQuotaWindows({ windows });
        expect(peeked[0].remaining).toBe(30_000);
        // A fresh reservation fits again (slot was released too).
        const again = await reserve(limiter);
        expect(again.ok).toBe(true);
      });
    });
  });

  describe("AiStoreRelay", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("fails fast with 503 once the pending cap is reached", async () => {
      const relay = exports.AiStoreRelay.getByName("relay-cap");
      type RelayResult = { status: number };
      const submit = (uid: string) =>
        relay.submit(
          { method: "GET", path: "/chats", uid },
          60_000,
        ) as Promise<RelayResult>;
      const pending = Array.from({ length: 64 }, (_, i) => submit(`u${i}`));
      const overflow = await submit("overflow");
      expect(overflow.status).toBe(503);
      // Drain: poll + respond to each queued request.
      for (let i = 0; i < 64; i++) {
        const req = (await relay.poll()) as { id: string } | null;
        expect(req).not.toBeNull();
        if (req) await relay.respond(req.id, { status: 200, json: {} });
      }
      const results = await Promise.all(pending);
      expect(results.every((r) => r.status === 200)).toBe(true);
    });
  });

  describe("Auth rate limit", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("should block requests when rate limit exceeded", async () => {
      const reqInit = {
        method: "POST",
        headers: {
          "cf-connecting-ip": "bad-ip",
          "X-Captcha-Token": "test-token",
        },
      };

      const url = "http://localhost/api/auth/sign-in/email-otp";

      for (let i = 0; i < 5; i++) {
        const res = await handleAuthRequest(new Request(url, reqInit), env);
        expect(res.status).not.toBe(429);
      }

      const res = await handleAuthRequest(new Request(url, reqInit), env);
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({
        code: "RATE_LIMITED",
        message: "Too Many Requests",
        retryAfterMs: expect.any(Number),
      });
      expect(res.headers.get("Retry-After")).toBeDefined();
    });
  });
});
