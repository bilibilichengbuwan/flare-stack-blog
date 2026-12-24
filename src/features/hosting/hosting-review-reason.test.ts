import { describe, expect, it } from "vitest";
import { userReviewReason } from "./hosting-review-reason";

describe("userReviewReason", () => {
  it("explains a cloud unsure pending with category and confidence", () => {
    expect(
      userReviewReason({
        verdict: "pending",
        category: "unsure",
        detail: "云端模型判定 unsure conf=0.5",
        originReason: "内容待人工审核",
      }),
    ).toBe(
      "自动审核模型未能判定（模型类别 unsure，置信度 0.5），已转人工审核，通过后自动上线",
    );
  });

  it("notes the old version stays live on a pending update", () => {
    const reason = userReviewReason({
      verdict: "pending",
      category: "unsure",
      detail: "模型判定 unsure conf=0.35",
      originReason: "内容待人工审核",
      oldVersionLive: true,
    });
    expect(reason).toContain("本次更新未上线，旧版仍在线");
    expect(reason).toContain("置信度 0.35");
  });

  it("explains a model outage pending without inventing a verdict", () => {
    expect(
      userReviewReason({
        verdict: "pending",
        category: "unsure",
        detail:
          "本地模型未判定（审核模型不可用：TimeoutError）；云端复判不可用",
        originReason: "内容待人工审核",
      }),
    ).toContain("模型暂时不可用");
  });

  it("keeps a specific reject reason and appends the model note", () => {
    expect(
      userReviewReason({
        verdict: "reject",
        category: "gambling",
        detail: "云端模型判定 gambling conf=0.91",
        originReason: "含赌博内容",
      }),
    ).toBe("含赌博内容（模型类别 gambling，置信度 0.91）");
  });

  it("returns empty for a pass", () => {
    expect(
      userReviewReason({
        verdict: "pass",
        category: "normal",
        detail: "云端模型判定正常",
        originReason: "",
      }),
    ).toBe("");
  });
});
