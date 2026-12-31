/**
 * User-facing review reason for a publish that did not pass.
 *
 * The moderation detail (model category + confidence) used to live
 * only in the admin log, so a pending/rejected publish showed the
 * owner a generic "内容待人工审核" and they had to ask the admin why
 * (wsx, 2026-12-23/24). Translate the detail into a reason the owner
 * can read in the panel; provider names and thresholds stay internal.
 */

const CATEGORY_ZH: Record<string, string> = {
  porn: "涉黄",
  gambling: "赌博",
  fraud: "诈骗/钓鱼",
  illegal: "违法",
  normal: "正常",
  unsure: "未能判定",
};

const GENERIC_REASONS = new Set([
  "",
  "内容待人工审核",
  "内容审核未通过",
  "人工审核未通过",
]);

export function userReviewReason(args: {
  verdict: string;
  category: string;
  detail: string;
  originReason: string;
  /** An older version is live, so this publish not passing keeps it up. */
  oldVersionLive?: boolean;
}): string {
  const { verdict, category, detail, originReason, oldVersionLive } = args;
  if (verdict === "pass") return "";

  // Detail can carry two verdicts (local unsure conf=0.0, then cloud
  // conf=0.85); the last one decided, so read that confidence.
  const confMatches = [...detail.matchAll(/conf=([0-9.]+)/g)];
  const conf = confMatches.length
    ? confMatches[confMatches.length - 1][1]
    : null;
  const modelNote = conf
    ? `模型类别 ${category || "unsure"}，置信度 ${conf}`
    : null;
  const specific = GENERIC_REASONS.has(originReason.trim())
    ? ""
    : originReason.trim();

  let reason: string;
  if (verdict === "pending") {
    if (/不可用|TimeoutError|超时|queue|忙/.test(detail) && !conf) {
      reason = "自动审核模型暂时不可用，已转人工审核，通过后自动上线";
    } else if (specific) {
      reason = `${specific}，已转人工审核，通过后自动上线`;
    } else if (category && category !== "unsure" && category !== "normal") {
      reason = `自动审核模型疑似判定为「${CATEGORY_ZH[category] ?? category}」${
        conf ? `（置信度 ${conf}）` : ""
      }，已转人工审核，通过后自动上线`;
    } else {
      reason = `自动审核模型未能判定${
        modelNote ? `（${modelNote}）` : ""
      }，已转人工审核，通过后自动上线`;
    }
  } else {
    // reject
    const base =
      specific ||
      (CATEGORY_ZH[category] && category !== "unsure"
        ? `含${CATEGORY_ZH[category]}内容`
        : "内容审核未通过");
    reason =
      modelNote && !base.includes("置信度") ? `${base}（${modelNote}）` : base;
  }

  return oldVersionLive
    ? `本次更新未上线，旧版仍在线。理由：${reason}`
    : reason;
}
