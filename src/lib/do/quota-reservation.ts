/**
 * Pure rolling-window quota accounting with atomic reservations.
 *
 * The RateLimiter Durable Object owns persistence; every decision here is
 * a pure function over (charge events, active reservations) so the rules
 * are unit-testable without workerd. A reservation holds an estimated
 * upper bound for one in-flight request against *every* window at once
 * (it is created "now", so it sits inside all rolling windows) and also
 * acts as the request's concurrency slot for its kind. Settling replaces
 * the hold with the actual charge, refunding the difference; settling
 * above the hold is allowed (the tokens were really consumed) but capped
 * so a bogus upstream usage figure cannot nuke an account.
 */

export interface QuotaWindowSpec {
  name: string;
  limit: number;
  windowMs: number;
}

export interface QuotaEvent {
  at: number;
  cost: number;
}

export interface QuotaReservation {
  id: string;
  kind: string;
  /** Tokens held against every window until settle/release/expiry. */
  amount: number;
  createdAt: number;
  expiresAt: number;
}

export interface QuotaWindowState {
  name: string;
  limit: number;
  used: number;
  remaining: number;
  resetAt: number | null;
}

/** A settle may exceed its hold by at most this much (one extra call). */
export const MAX_SETTLE_OVERSHOOT = 32_768;
/** Absolute per-request charge ceiling, whatever usage claims. */
export const MAX_SETTLE_COST = 500_000;

export function pruneReservations(
  reservations: QuotaReservation[],
  now: number,
): QuotaReservation[] {
  return reservations.filter((r) => r.expiresAt > now && r.amount > 0);
}

export function pruneEvents(
  events: QuotaEvent[],
  windows: QuotaWindowSpec[],
  now: number,
): QuotaEvent[] {
  if (windows.length === 0) return [];
  const maxWindow = Math.max(...windows.map((w) => w.windowMs));
  return events.filter((e) => e.at > now - maxWindow && e.cost > 0);
}

export function quotaWindowStates(
  events: QuotaEvent[],
  reservations: QuotaReservation[],
  windows: QuotaWindowSpec[],
  now: number,
): QuotaWindowState[] {
  const active = pruneReservations(reservations, now);
  const reserved = active.reduce((sum, r) => sum + r.amount, 0);
  return windows.map((w) => {
    const inWindow = events.filter((e) => e.at > now - w.windowMs);
    const used = inWindow.reduce((sum, e) => sum + e.cost, 0) + reserved;
    let resetAt: number | null = null;
    if (used >= w.limit) {
      // Earliest moment some held/used amount frees up: the oldest event
      // ageing out of this window, or a reservation expiring.
      const candidates = [
        ...inWindow.map((e) => e.at + w.windowMs),
        ...active.map((r) => r.expiresAt),
      ].filter((t) => t > now);
      resetAt = candidates.length ? Math.min(...candidates) : null;
    }
    return {
      name: w.name,
      limit: w.limit,
      used,
      remaining: Math.max(0, w.limit - used),
      resetAt,
    };
  });
}

function minRemaining(states: QuotaWindowState[]): number {
  return states.length
    ? Math.min(...states.map((s) => s.remaining))
    : Number.POSITIVE_INFINITY;
}

export type ReserveResult =
  | {
      ok: true;
      reservation: QuotaReservation;
      /** True when only part of the estimate fit and was held. */
      partial: boolean;
      windows: QuotaWindowState[];
    }
  | {
      ok: false;
      reason: "quota" | "concurrency";
      windows: QuotaWindowState[];
    };

/**
 * Decide a new reservation. Full estimate held when it fits every
 * window; when it does not fit but at least `minPartial` remains, hold
 * everything that remains (partial) so a near-quota user can still make
 * one small request — overshoot past the hold is bounded by the
 * concurrency cap, not by an unbounded fan-out. Below `minPartial`
 * (or `minPartial` 0 with any shortfall, e.g. fixed-cost images) the
 * request is refused before any upstream call happens.
 */
export function planReserve(input: {
  events: QuotaEvent[];
  reservations: QuotaReservation[];
  windows: QuotaWindowSpec[];
  amount: number;
  kind: string;
  maxConcurrent: number;
  ttlMs: number;
  minPartial: number;
  id: string;
  now: number;
}): ReserveResult {
  const active = pruneReservations(input.reservations, input.now);
  const states = quotaWindowStates(
    input.events,
    active,
    input.windows,
    input.now,
  );
  const inFlight = active.filter((r) => r.kind === input.kind).length;
  if (inFlight >= Math.max(1, input.maxConcurrent)) {
    return { ok: false, reason: "concurrency", windows: states };
  }
  const amount = Math.max(1, Math.ceil(input.amount));
  const remaining = minRemaining(states);
  let held = amount;
  let partial = false;
  if (amount > remaining) {
    if (input.minPartial <= 0 || remaining < input.minPartial) {
      return { ok: false, reason: "quota", windows: states };
    }
    held = Math.floor(remaining);
    partial = true;
  }
  const reservation: QuotaReservation = {
    id: input.id,
    kind: input.kind,
    amount: held,
    createdAt: input.now,
    expiresAt: input.now + Math.max(1_000, input.ttlMs),
  };
  return {
    ok: true,
    reservation,
    partial,
    windows: quotaWindowStates(
      input.events,
      [...active, reservation],
      input.windows,
      input.now,
    ),
  };
}

export type ExtendResult =
  | {
      ok: true;
      held: number;
      partial: boolean;
      reservations: QuotaReservation[];
      windows: QuotaWindowState[];
    }
  | { ok: false; held: number; windows: QuotaWindowState[] };

/**
 * Grow an existing hold before an extra upstream call (continuation or
 * failover attempt) and refresh its expiry. Grows by as much as fits;
 * `partial` reports that the full extra estimate did not fit. Refused
 * only when nothing at all can be added (or the reservation is gone).
 */
export function planExtend(input: {
  events: QuotaEvent[];
  reservations: QuotaReservation[];
  windows: QuotaWindowSpec[];
  reservationId: string;
  extra: number;
  ttlMs: number;
  now: number;
}): ExtendResult {
  const active = pruneReservations(input.reservations, input.now);
  const states = quotaWindowStates(
    input.events,
    active,
    input.windows,
    input.now,
  );
  const target = active.find((r) => r.id === input.reservationId);
  if (!target) return { ok: false, held: 0, windows: states };
  const extra = Math.max(0, Math.ceil(input.extra));
  const remaining = minRemaining(states);
  const added = Math.min(extra, Math.max(0, Math.floor(remaining)));
  if (extra > 0 && added === 0) {
    return { ok: false, held: target.amount, windows: states };
  }
  const reservations = active.map((r) =>
    r.id === target.id
      ? {
          ...r,
          amount: r.amount + added,
          expiresAt: input.now + Math.max(1_000, input.ttlMs),
        }
      : r,
  );
  return {
    ok: true,
    held: target.amount + added,
    partial: added < extra,
    reservations,
    windows: quotaWindowStates(
      input.events,
      reservations,
      input.windows,
      input.now,
    ),
  };
}

export interface SettleResult {
  events: QuotaEvent[];
  reservations: QuotaReservation[];
  /** Amount actually recorded (capped); 0 records no event. */
  charged: number;
  windows: QuotaWindowState[];
}

/**
 * Replace a hold with the actual charge. An unknown/expired reservation
 * still settles (the upstream work happened), capped the same way.
 */
export function planSettle(input: {
  events: QuotaEvent[];
  reservations: QuotaReservation[];
  windows: QuotaWindowSpec[];
  reservationId: string;
  actual: number;
  now: number;
}): SettleResult {
  const active = pruneReservations(input.reservations, input.now);
  const held = active.find((r) => r.id === input.reservationId)?.amount ?? 0;
  const cap = Math.min(MAX_SETTLE_COST, held + MAX_SETTLE_OVERSHOOT);
  const charged = Math.max(0, Math.min(Math.ceil(input.actual), cap));
  const events = pruneEvents(input.events, input.windows, input.now);
  if (charged > 0) events.push({ at: input.now, cost: charged });
  const reservations = active.filter((r) => r.id !== input.reservationId);
  return {
    events,
    reservations,
    charged,
    windows: quotaWindowStates(events, reservations, input.windows, input.now),
  };
}
