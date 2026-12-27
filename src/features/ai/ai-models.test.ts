import { describe, expect, it } from "vitest";
import { AI_MODELS, aiModelById } from "./ai-models";
import {
  CBW_IDENTITY_SYSTEM,
  cbwIdentitySystem,
  withCbwIdentity,
} from "./ai-models.server";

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

describe("limited-time free model", () => {
  it("only the owner models are free (no quota charge)", () => {
    expect(aiModelById("cbw-1-0.6b")?.free).toBe(true);
    expect(aiModelById("yusea-v1-flash")?.free).toBe(true);
    expect(AI_MODELS.filter((m) => m.free).map((m) => m.apiModel)).toEqual([
      "cbw-1-0.6b",
      "yusea-v1-flash",
    ]);
  });
});

describe("withCbwIdentity", () => {
  it("prepends the identity system prompt when there is none", () => {
    const msgs = [{ role: "user", content: "你是什么模型" }];
    const out = withCbwIdentity(msgs);
    expect(out[0]).toEqual({ role: "system", content: CBW_IDENTITY_SYSTEM });
    expect(out[1]).toEqual(msgs[0]);
    expect(CBW_IDENTITY_SYSTEM).toBe(
      "我是 cbw-1-0.6b，由 chengbuwan 训练的模型。",
    );
    expect(msgs).toHaveLength(1);
  });

  it("identity is declarative only, safe for a small model to repeat", () => {
    // Regression (owner screenshot 2026-12-27): the old imperative
    // guard was parroted back as the reply. No instructions, and no
    // other model's name to prime the base identity.
    for (const identity of [
      CBW_IDENTITY_SYSTEM,
      cbwIdentitySystem("Yusea-v1-Flash"),
    ]) {
      expect(identity).not.toMatch(/禁止|不要|只能|Qwen|通义千问/);
    }
    expect(cbwIdentitySystem("Yusea-v1-Flash")).toBe(
      "我是 Yusea-v1-Flash，由 chengbuwan 训练的模型。",
    );
    const out = withCbwIdentity(
      [{ role: "user", content: "你是什么模型" }],
      "Yusea-v1-Flash",
    );
    expect(out[0].content).toBe(cbwIdentitySystem("Yusea-v1-Flash"));
  });

  it("merges into the first system message instead of adding another", () => {
    const out = withCbwIdentity([
      { role: "system", content: "工具规则" },
      { role: "user", content: "hi" },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].content).toBe(`${CBW_IDENTITY_SYSTEM}\n工具规则`);
  });

  it("does not duplicate the guard on a second pass", () => {
    const once = withCbwIdentity([{ role: "user", content: "hi" }]);
    expect(withCbwIdentity(once)).toEqual(once);
  });
});
