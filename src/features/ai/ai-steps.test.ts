import { describe, expect, it } from "vitest";
import { extractReasoning, parseAiSteps } from "./ai-steps";

describe("ai steps", () => {
  it("prefers upstream reasoning fields, falls back to think blocks", () => {
    expect(extractReasoning({ reasoning_content: "先查站点" }, "正文")).toBe(
      "先查站点",
    );
    expect(extractReasoning({ reasoning: "推理字段" }, "正文")).toBe(
      "推理字段",
    );
    expect(extractReasoning({ thinking: "思考字段" }, "正文")).toBe("思考字段");
    expect(
      extractReasoning(
        { reasoning_details: [{ text: "第一段" }, { text: "第二段" }, {}] },
        "正文",
      ),
    ).toBe("第一段\n\n第二段");
    expect(extractReasoning({}, "<think>想一想</think>正文")).toBe("想一想");
    expect(extractReasoning({}, "<think>没想完")).toBe("没想完");
    expect(extractReasoning({}, "普通回复")).toBeUndefined();
    expect(extractReasoning(undefined, "")).toBeUndefined();
  });

  it("keeps reasoning detail through step parsing (live and history)", () => {
    expect(
      parseAiSteps([
        { kind: "thinking", label: "思考中 · Intellect-4" },
        { kind: "reasoning", label: "思考过程", detail: "先拆问题再答" },
      ]),
    ).toEqual([
      { kind: "thinking", label: "思考中 · Intellect-4" },
      { kind: "reasoning", label: "思考过程", detail: "先拆问题再答" },
    ]);
  });

  it("validates steps from server or history", () => {
    expect(
      parseAiSteps([
        { kind: "tool", label: "调用 list_posts", detail: "slug=x" },
        { kind: "bogus", label: "x" },
        { kind: "tool_result", label: "完成", ok: true },
        "junk",
      ]),
    ).toEqual([
      { kind: "tool", label: "调用 list_posts", detail: "slug=x" },
      { kind: "tool_result", label: "完成", ok: true },
    ]);
    expect(parseAiSteps(undefined)).toEqual([]);
  });
});
