import { describe, expect, it } from "vitest";
import { estimateChatReserve, estimateTokenCount } from "./ai-models";

describe("estimateTokenCount", () => {
  it("counts CJK at roughly one token per character", () => {
    expect(estimateTokenCount("你好世界这是一个测试")).toBe(10);
  });

  it("counts latin text at roughly three characters per token", () => {
    expect(estimateTokenCount("hello world, this is a test")).toBe(9);
  });

  it("never returns zero for non-empty text", () => {
    expect(estimateTokenCount("a")).toBe(1);
    expect(estimateTokenCount("")).toBe(1);
  });
});

describe("estimateChatReserve", () => {
  it("covers estimated input plus the full output cap", () => {
    const reserve = estimateChatReserve("你好".repeat(100), 8192);
    expect(reserve).toBeGreaterThan(8192 + 200);
    expect(reserve).toBeLessThan(8192 + 1_000);
  });

  it("a max-size CJK request still fits the 30k 5h window", () => {
    // 12k input chars (the chat cap) + system prompt, 8192 output cap.
    const reserve = estimateChatReserve("字".repeat(12_300), 8192);
    expect(reserve).toBeLessThan(30_000);
  });
});
