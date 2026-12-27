import { describe, expect, it } from "vitest";
import {
  baselineFor,
  boundKmFor,
  estimateLocation,
  haversineKm,
  LOCATE_NODES,
} from "./locate";

/** Synthetic round trips for a user at (lat, lon): bent routes + baseline. */
function synthetic(lat: number, lon: number, jitterSeed = 7) {
  let seed = jitterSeed;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  return LOCATE_NODES.map((node) => {
    const km = haversineKm(lat, lon, node.lat, node.lon);
    // bound = km / 0.72, ms = bound / 100 + baseline, plus up to 12% noise
    const ms = (km / 0.72 / 100 + 8) * (1 + rand() * 0.12);
    return { node, ms };
  });
}

describe("latency triangulation", () => {
  it("has a global node set with unique endpoints", () => {
    expect(LOCATE_NODES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(LOCATE_NODES.map((x) => x.url)).size).toBe(
      LOCATE_NODES.length,
    );
    for (const node of LOCATE_NODES) {
      expect(node.url.startsWith("https://")).toBe(true);
      expect(Math.abs(node.lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(node.lon)).toBeLessThanOrEqual(180);
    }
  });

  it("converts latency to a light-speed distance bound", () => {
    expect(boundKmFor(110, 10)).toBe(10_000);
    expect(boundKmFor(5, 10)).toBe(50);
    expect(baselineFor(10)).toBe(6);
    expect(baselineFor(100)).toBe(20);
  });

  it("locates a Fuzhou user near Fuzhou", () => {
    const est = estimateLocation(synthetic(26.08, 119.28));
    expect(est).not.toBeNull();
    if (!est) return;
    expect(haversineKm(est.lat, est.lon, 26.08, 119.28)).toBeLessThan(700);
    expect(est.radiusKm).toBeGreaterThan(0);
    expect(est.measurements).toHaveLength(LOCATE_NODES.length);
  });

  it("locates a US proxy exit in North America, not at the user", () => {
    // Exit in Virginia while the human sits in Fujian: the estimate
    // must follow the exit, thousands of km from Fuzhou.
    const est = estimateLocation(synthetic(39.04, -77.49, 13));
    expect(est).not.toBeNull();
    if (!est) return;
    expect(haversineKm(est.lat, est.lon, 39.04, -77.49)).toBeLessThan(900);
    expect(haversineKm(est.lat, est.lon, 26.08, 119.28)).toBeGreaterThan(8000);
  });

  it("returns null with too few measurements", () => {
    expect(estimateLocation(synthetic(0, 0).slice(0, 3))).toBeNull();
    expect(estimateLocation([])).toBeNull();
  });
});
