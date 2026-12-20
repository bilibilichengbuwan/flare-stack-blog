import { describe, expect, it } from "vitest";
import {
  adjustedExpiry,
  DEFAULT_BILLING_SETTINGS,
  effectivePlan,
  grantedExpiry,
  normalizeBillingSettings,
} from "./billing-core";
import { EXCLUDED_REGION_CODES, PAID_REGIONS } from "./regions";

describe("billing settings", () => {
  it("defaults to the owner-set prices and benefits", () => {
    const settings = normalizeBillingSettings(null);
    expect(settings.plus.priceCents).toBe(140);
    expect(settings.pro.priceCents).toBe(210);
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
