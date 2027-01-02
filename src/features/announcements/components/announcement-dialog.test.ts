import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(
  new URL("./announcements.css", import.meta.url),
  "utf8",
);
const tsx = readFileSync(
  new URL("./announcement-bar.tsx", import.meta.url),
  "utf8",
);

describe("announcement dialog", () => {
  it("renders a centered overlay dialog above the floating navbar", () => {
    expect(tsx).toContain('className="ann-overlay"');
    expect(tsx).toContain('role="dialog"');
    expect(css).toContain("position: fixed");
    expect(css).toContain("z-index: 200");
  });

  it("closes on backdrop click, Escape and button, remembering dismissal", () => {
    expect(tsx).toContain("e.target === e.currentTarget");
    expect(tsx).toContain('e.key === "Escape"');
    expect(tsx).toContain("dismissed[String(item.id)] = item.updatedAt");
  });
});
