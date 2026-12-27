import { describe, expect, it } from "vitest";
import { AI_MODELS, aiModelById } from "./ai-models";

describe("AI_MODELS public names", () => {
  it("shows concrete model names, not tier labels", () => {
    for (const model of AI_MODELS) {
      expect(model.tierLabel.zh).not.toMatch(
        /^(快速|强力|均衡|标准|轻量|长文|推理|视觉|多模态|生图)$/,
      );
      expect(model.tierLabel.zh.length).toBeGreaterThan(3);
    }
  });

  it("apiModel ids are unique and resolvable for /v1", () => {
    const ids = AI_MODELS.map((m) => m.apiModel);
    expect(new Set(ids).size).toBe(ids.length);
    expect(aiModelById("qwen4-35b-a3b")?.tier).toBe("standard");
    expect(aiModelById("gemini-2.5-flash")?.tier).toBe("balanced");
    expect(aiModelById("tier-ultra")?.apiModel).toBe("nemotron-3-ultra-550b");
  });
});
