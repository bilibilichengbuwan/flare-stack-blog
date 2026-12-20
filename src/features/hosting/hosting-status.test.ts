import { describe, expect, it } from "vitest";
import { probeOrigin, speedTier } from "./hosting-status.server";

describe("hosting status probe", () => {
  it("reports online with a speed tier when health answers ok", async () => {
    let t = 1_000;
    const fetchFn = async () => {
      t += 300;
      return Response.json({ ok: true, php: "8.4.0", sites: 3 });
    };
    const status = await probeOrigin(
      "https://example.invalid",
      "token",
      fetchFn as typeof fetch,
      () => t,
    );
    expect(status.online).toBe(true);
    expect(status.speed).toBe("fast");
    // Only the three public fields, nothing internal.
    expect(Object.keys(status).sort()).toEqual([
      "checkedAt",
      "online",
      "speed",
    ]);
  });

  it("reports offline when the origin is unreachable", async () => {
    const fetchFn = async () => {
      throw new Error("connect ECONNREFUSED 10.0.0.1:1234");
    };
    const status = await probeOrigin(
      "https://example.invalid",
      "token",
      fetchFn as typeof fetch,
    );
    expect(status).toMatchObject({ online: false, speed: null });
    expect(JSON.stringify(status)).not.toContain("10.0.0.1");
  });

  it("reports offline on a non-ok health answer", async () => {
    const fetchFn = async () => Response.json({ ok: false }, { status: 503 });
    const status = await probeOrigin(
      "https://example.invalid",
      "token",
      fetchFn as typeof fetch,
    );
    expect(status.online).toBe(false);
  });

  it("reports offline when no tunnel is registered", async () => {
    const status = await probeOrigin(null, undefined);
    expect(status.online).toBe(false);
  });

  it("buckets latency into coarse tiers", () => {
    expect(speedTier(100)).toBe("fast");
    expect(speedTier(1_500)).toBe("normal");
    expect(speedTier(4_000)).toBe("slow");
  });
});
