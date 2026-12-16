import { describe, expect, it, vi } from "vitest";
import {
  firstGrapheme,
  splitGraphemes,
  truncateGraphemes,
} from "./text-graphemes";

const FAMILY = "👨‍👩‍👧‍👦";
const FLAG = "🇯🇵";
const THUMB = "👍🏽";

describe("splitGraphemes", () => {
  it("keeps emoji sequences whole", () => {
    expect(splitGraphemes(`a${FAMILY}b`)).toEqual(["a", FAMILY, "b"]);
    expect(splitGraphemes(FLAG)).toEqual([FLAG]);
    expect(splitGraphemes(THUMB)).toEqual([THUMB]);
  });

  it("keeps combining marks with their letter", () => {
    expect(splitGraphemes("éx")).toEqual(["é", "x"]);
  });

  it("returns nothing for empty text", () => {
    expect(splitGraphemes("")).toEqual([]);
  });
});

describe("firstGrapheme", () => {
  it("is the whole first character, emoji included", () => {
    expect(firstGrapheme(`${FAMILY} family`)).toBe(FAMILY);
    expect(firstGrapheme("")).toBe("");
  });
});

describe("truncateGraphemes", () => {
  it("leaves text that fits alone", () => {
    expect(truncateGraphemes("短い", 5)).toBe("短い");
  });

  it("cuts on a cluster boundary, never leaving a replacement character", () => {
    const cut = truncateGraphemes(`🌸🌸${FAMILY}🌸🌸`, 3);
    expect(cut).toBe(`🌸🌸${FAMILY}…`);
    expect(cut).not.toContain("�");
  });

  it("counts a ZWJ sequence as the one character it shows as", () => {
    expect(truncateGraphemes(FAMILY.repeat(4), 2)).toBe(`${FAMILY}${FAMILY}…`);
  });
});

describe("without Intl.Segmenter", () => {
  it("falls back to code points, which never split a surrogate pair", async () => {
    const original = Intl.Segmenter;
    Object.defineProperty(Intl, "Segmenter", {
      configurable: true,
      value: undefined,
    });
    vi.resetModules();
    try {
      const fallback = await import("./text-graphemes");
      expect(fallback.splitGraphemes("a😀b")).toEqual(["a", "😀", "b"]);
      expect(fallback.truncateGraphemes("😀😀😀", 2)).toBe("😀😀…");
    } finally {
      Object.defineProperty(Intl, "Segmenter", {
        configurable: true,
        value: original,
      });
      vi.resetModules();
    }
  });
});
