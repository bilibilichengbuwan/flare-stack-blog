import { describe, expect, it } from "vitest";
import { TOOLS, toolBySlug } from "./tools-data";

describe("tools registry", () => {
  it("has 16 tools with unique slugs", () => {
    expect(TOOLS).toHaveLength(16);
    expect(new Set(TOOLS.map((t) => t.slug)).size).toBe(16);
  });

  it("every tool has zh and en copy", () => {
    for (const tool of TOOLS) {
      expect(tool.zh.name.length).toBeGreaterThan(0);
      expect(tool.zh.line.length).toBeGreaterThan(0);
      expect(tool.en.name.length).toBeGreaterThan(0);
      expect(tool.en.line.length).toBeGreaterThan(0);
    }
  });

  it("looks up by slug", () => {
    expect(toolBySlug("qr")?.zh.name).toContain("二维码");
    expect(toolBySlug("nope")).toBeUndefined();
  });
});
