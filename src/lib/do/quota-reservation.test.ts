import { describe, expect, it } from "vitest";
import {
  planExtend,
  planReserve,
  planSettle,
  quotaWindowStates,
  type QuotaReservation,
  type QuotaWindowSpec,
} from "./quota-reservation";

const WINDOWS: QuotaWindowSpec[] = [
  { name: "5h", limit: 30_000, windowMs: 5 * 3600_000 },
  { name: "day", limit: 100_000, windowMs: 24 * 3600_000 },
  { name: "week", limit: 300_000, windowMs: 7 * 24 * 3600_000 },
];
const NOW = 1_700_000_000_000;

function reserve(overrides: Partial<Parameters<typeof planReserve>[0]> = {}) {
  return planReserve({
    events: [],
    reservations: [],
    windows: WINDOWS,
    amount: 9_000,
    kind: "chat",
    maxConcurrent: 2,
    ttlMs: 15 * 60_000,
    minPartial: 2_000,
    id: "r1",
    now: NOW,
    ...overrides,
  });
}

describe("planReserve", () => {
  it("holds the full estimate against every window", () => {
    const result = reserve();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.partial).toBe(false);
    expect(result.reservation.amount).toBe(9_000);
    expect(result.windows.map((w) => w.remaining)).toEqual([
      21_000, 91_000, 291_000,
    ]);
  });

  it("concurrent reservations cannot collectively exceed the window", () => {
    // Six parallel 9k holds against a 30k window: only the first
    // three fit fully, the rest are refused or partial — never all six.
    let reservations: QuotaReservation[] = [];
    let held = 0;
    for (let i = 0; i < 6; i++) {
      const result = reserve({
        reservations,
        id: `r${i}`,
        maxConcurrent: 99,
      });
      if (result.ok) {
        reservations = [...reservations, result.reservation];
        held += result.reservation.amount;
      }
    }
    expect(held).toBeLessThanOrEqual(30_000);
  });

  it("enforces the per-kind concurrency cap", () => {
    const first = reserve({ id: "a" });
    const second = reserve({
      id: "b",
      reservations: first.ok ? [first.reservation] : [],
    });
    expect(second.ok).toBe(true);
    const third = reserve({
      id: "c",
      reservations: [
        ...(first.ok ? [first.reservation] : []),
        ...(second.ok ? [second.reservation] : []),
      ],
    });
    expect(third).toEqual(
      expect.objectContaining({ ok: false, reason: "concurrency" }),
    );
    // A different kind has its own slot.
    const image = reserve({
      id: "img",
      kind: "image",
      maxConcurrent: 1,
      amount: 5_000,
      reservations: [
        ...(first.ok ? [first.reservation] : []),
        ...(second.ok ? [second.reservation] : []),
      ],
    });
    expect(image.ok).toBe(true);
  });

  it("partially holds what remains near the quota floor", () => {
    const result = reserve({
      events: [{ at: NOW - 1000, cost: 25_000 }],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.partial).toBe(true);
    expect(result.reservation.amount).toBe(5_000);
  });

  it("refuses below the partial floor and for fixed-cost shortfalls", () => {
    const low = reserve({ events: [{ at: NOW - 1000, cost: 29_000 }] });
    expect(low).toEqual(
      expect.objectContaining({ ok: false, reason: "quota" }),
    );
    // Image-style: minPartial 0 means any shortfall refuses.
    const image = reserve({
      amount: 5_800,
      kind: "image",
      maxConcurrent: 1,
      minPartial: 0,
      events: [{ at: NOW - 1000, cost: 25_000 }],
    });
    expect(image).toEqual(
      expect.objectContaining({ ok: false, reason: "quota" }),
    );
  });

  it("expired reservations free their hold and slot", () => {
    const stale: QuotaReservation = {
      id: "old",
      kind: "chat",
      amount: 29_000,
      createdAt: NOW - 20 * 60_000,
      expiresAt: NOW - 1,
    };
    const result = reserve({ reservations: [stale], maxConcurrent: 1 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.reservation.amount).toBe(9_000);
  });
});

describe("planExtend", () => {
  it("grows the hold for continuations and refreshes expiry", () => {
    const first = reserve();
    if (!first.ok) throw new Error("reserve failed");
    const extended = planExtend({
      events: [],
      reservations: [first.reservation],
      windows: WINDOWS,
      reservationId: "r1",
      extra: 12_000,
      ttlMs: 15 * 60_000,
      now: NOW + 60_000,
    });
    expect(extended.ok).toBe(true);
    if (!extended.ok) return;
    expect(extended.held).toBe(21_000);
    expect(extended.partial).toBe(false);
    expect(extended.reservations[0].expiresAt).toBe(NOW + 16 * 60_000);
  });

  it("grows partially up to the window and refuses when full", () => {
    const first = reserve({ amount: 29_000 });
    if (!first.ok) throw new Error("reserve failed");
    const partial = planExtend({
      events: [],
      reservations: [first.reservation],
      windows: WINDOWS,
      reservationId: "r1",
      extra: 12_000,
      ttlMs: 60_000,
      now: NOW,
    });
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(partial.held).toBe(30_000);
    expect(partial.partial).toBe(true);
    const full = planExtend({
      events: [],
      reservations: partial.reservations,
      windows: WINDOWS,
      reservationId: "r1",
      extra: 1_000,
      ttlMs: 60_000,
      now: NOW,
    });
    expect(full.ok).toBe(false);
  });
});

describe("planSettle", () => {
  it("refunds the unused hold and records only the actual", () => {
    const first = reserve();
    if (!first.ok) throw new Error("reserve failed");
    const settled = planSettle({
      events: [],
      reservations: [first.reservation],
      windows: WINDOWS,
      reservationId: "r1",
      actual: 1_200,
      now: NOW + 30_000,
    });
    expect(settled.charged).toBe(1_200);
    expect(settled.reservations).toEqual([]);
    expect(settled.windows[0]).toEqual(
      expect.objectContaining({ used: 1_200, remaining: 28_800 }),
    );
  });

  it("settling zero releases without an event (no upstream call)", () => {
    const first = reserve();
    if (!first.ok) throw new Error("reserve failed");
    const settled = planSettle({
      events: [],
      reservations: [first.reservation],
      windows: WINDOWS,
      reservationId: "r1",
      actual: 0,
      now: NOW,
    });
    expect(settled.charged).toBe(0);
    expect(settled.events).toEqual([]);
    expect(settled.windows[0].remaining).toBe(30_000);
  });

  it("caps a bogus usage figure at hold plus bounded overshoot", () => {
    const first = reserve();
    if (!first.ok) throw new Error("reserve failed");
    const settled = planSettle({
      events: [],
      reservations: [first.reservation],
      windows: WINDOWS,
      reservationId: "r1",
      actual: 10_000_000,
      now: NOW,
    });
    expect(settled.charged).toBe(9_000 + 32_768);
  });

  it("still charges when the reservation already expired or was reset", () => {
    const settled = planSettle({
      events: [],
      reservations: [],
      windows: WINDOWS,
      reservationId: "gone",
      actual: 800,
      now: NOW,
    });
    expect(settled.charged).toBe(800);
    expect(settled.windows[0].used).toBe(800);
  });
});

describe("quotaWindowStates", () => {
  it("counts events only inside each rolling window", () => {
    const states = quotaWindowStates(
      [
        { at: NOW - 6 * 3600_000, cost: 10_000 },
        { at: NOW - 1000, cost: 2_000 },
      ],
      [],
      WINDOWS,
      NOW,
    );
    expect(states.map((w) => w.used)).toEqual([2_000, 12_000, 12_000]);
  });
});
