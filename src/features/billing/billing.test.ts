import { describe, expect, it } from "vitest";
import {
  adjustedExpiry,
  confirmOrderPaid,
  csvCell,
  DEFAULT_BILLING_SETTINGS,
  effectivePlan,
  grantedExpiry,
  normalizeBillingSettings,
  ORDER_TTL_MS,
  orderExpired,
  parseDisplayAmountToCents,
  type BillingStore,
  type OrderRow,
} from "./billing-core";
import { EXCLUDED_REGION_CODES, isPaidRegion, PAID_REGIONS } from "./regions";

describe("billing settings", () => {
  it("defaults to the owner-set prices and benefits", () => {
    const settings = normalizeBillingSettings(null);
    expect(settings.go.priceCents).toBe(10);
    expect(settings.go.oauthApps).toBe(1);
    expect(settings.go.hosting).toEqual({ sites: 2, fileMB: 5, dbMB: 5 });
    expect(settings.plus.priceCents).toBe(149);
    expect(settings.pro.priceCents).toBe(224);
    expect(settings.plus.hosting).toEqual({ sites: 5, fileMB: 20, dbMB: 10 });
    expect(settings.plus.oauthApps).toBe(2);
    expect(settings.pro.oauthApps).toBeNull();
    expect(settings.free.oauthApps).toBe(0);
    expect(DEFAULT_BILLING_SETTINGS.free.quotas.h5).toBe(30_000);
  });
});

describe("expiry", () => {
  const now = Date.UTC(2026, 11, 20);
  it("holds through the 7-day grace period, then falls back to free", () => {
    const row = { plan: "plus" as const, expiresAt: now - 3 * 24 * 3600_000 };
    expect(effectivePlan(row, now)).toMatchObject({
      plan: "plus",
      inGrace: true,
    });
    const stale = { plan: "plus" as const, expiresAt: now - 8 * 24 * 3600_000 };
    expect(effectivePlan(stale, now).plan).toBe("free");
  });
  it("renewals stack after the current expiry", () => {
    const row = { plan: "plus" as const, expiresAt: now + 30 * 24 * 3600_000 };
    expect(grantedExpiry(row, 12, now)).toBeGreaterThan(row.expiresAt);
    expect(adjustedExpiry(row, -60, now)).toBeLessThan(now);
  });
});

describe("service regions", () => {
  it("serves 200+ regions, excluding mainland China and sanctioned ones", () => {
    expect(PAID_REGIONS.length).toBeGreaterThan(200);
    for (const code of ["CN", ...EXCLUDED_REGION_CODES, "AQ"])
      expect(PAID_REGIONS).not.toContain(code);
    expect(PAID_REGIONS).toContain("HK");
    expect(PAID_REGIONS).toContain("US");
  });
});

describe("order expiry and amount parsing", () => {
  const now = Date.UTC(2026, 11, 20);
  it("expires pending orders after 2 hours", () => {
    expect(orderExpired({ createdAt: now - ORDER_TTL_MS + 1 }, now)).toBe(
      false,
    );
    expect(orderExpired({ createdAt: now - ORDER_TTL_MS - 1 }, now)).toBe(true);
  });
  it("parses display amounts to cents, failing closed otherwise", () => {
    expect(parseDisplayAmountToCents("1.49")).toBe(149);
    expect(parseDisplayAmountToCents("2.2")).toBe(220);
    expect(parseDisplayAmountToCents(2.24)).toBe(224);
    expect(parseDisplayAmountToCents("149")).toBe(14900); // whole units, not minor
    for (const bad of ["", "1.499", "-1.00", "1,49", null, undefined, {}])
      expect(parseDisplayAmountToCents(bad)).toBeNull();
  });
  it("confirmOrderPaid refuses expired and mismatched orders", async () => {
    const order: OrderRow = {
      id: "B1",
      userId: "u1",
      plan: "plus",
      months: 12,
      amountCents: 149,
      status: "pending",
      providerRef: null,
      createdAt: now - ORDER_TTL_MS - 1,
      paidAt: null,
    };
    let granted = false;
    const store: BillingStore = {
      getOrder: async () => order,
      markOrderPaid: async () => {
        granted = true;
        return true;
      },
      getUserPlan: async () => null,
      setUserPlan: async () => {
        granted = true;
      },
      log: async () => {},
    };
    await expect(
      confirmOrderPaid(
        store,
        order,
        { tradeNo: "ORD_1", amountCents: 149 },
        now,
      ),
    ).resolves.toBe("expired");
    await expect(
      confirmOrderPaid(
        store,
        { ...order, createdAt: now },
        { tradeNo: "ORD_1", amountCents: 100 },
        now,
      ),
    ).resolves.toBe("mismatch");
    expect(granted).toBe(false);
  });
  it("a paid Go order never downgrades an active Pro plan", async () => {
    const order: OrderRow = {
      id: "B2",
      userId: "u1",
      plan: "go",
      months: 12,
      amountCents: 10,
      status: "pending",
      providerRef: null,
      createdAt: now,
      paidAt: null,
    };
    let setPlan: string | null = null;
    const store: BillingStore = {
      getOrder: async () => order,
      markOrderPaid: async () => true,
      getUserPlan: async () => ({
        plan: "pro",
        expiresAt: now + 300 * 24 * 3600_000,
      }),
      setUserPlan: async (_userId, plan) => {
        setPlan = plan;
      },
      log: async () => {},
    };
    await expect(
      confirmOrderPaid(
        store,
        order,
        { tradeNo: "ORD_2", amountCents: 10 },
        now,
      ),
    ).resolves.toBe("granted");
    expect(setPlan).toBeNull();
  });
});

describe("csvCell", () => {
  it("quotes, doubles quotes and neutralises formulas", () => {
    expect(csvCell("a@example.com")).toBe('"a@example.com"');
    expect(csvCell('x"y')).toBe('"x""y"');
    expect(csvCell("=2+5")).toBe(`"'=2+5"`);
    expect(csvCell("@SUM(A1)")).toBe(`"'@SUM(A1)"`);
    expect(csvCell("-cmd")).toBe(`"'-cmd"`);
    expect(csvCell("a,b\nc")).toBe('"a,b\nc"');
  });
});

describe("isPaidRegion whitelist", () => {
  it("fails closed on CN, unsupported and unknown geography", () => {
    expect(isPaidRegion("US")).toBe(true);
    expect(isPaidRegion("HK")).toBe(true);
    for (const code of ["CN", "RU", "IR", "KP", "AQ", null, undefined, ""])
      expect(isPaidRegion(code)).toBe(false);
  });
});
