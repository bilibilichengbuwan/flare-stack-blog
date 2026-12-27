/**
 * Public AI tiers for the /ai page, shared by the page and the API.
 * Real model names and channels stay server-side in ai-models.server.ts;
 * nothing here may name a provider or a model.
 */

export type AiModelKind = "chat" | "image";
export type AiModelStatus = "available" | "pending";

export interface AiModel {
  /** Neutral tier id sent by the client; the server maps it privately. */
  id: string;
  kind: AiModelKind;
  status: AiModelStatus;
  /** Image models only: true when the model itself honours width/height. */
  nativeSize?: boolean;
  /** Provider may log prompts and use them for training. */
  trainWarning?: boolean;
  tier: string;
  tierLabel: { zh: string; en: string };
}

const tier = (
  id: string,
  kind: AiModelKind,
  zh: string,
  en: string,
  extra: Partial<AiModel> = {},
): AiModel => ({
  id: `tier-${id}`,
  tier: id,
  tierLabel: { zh, en },
  kind,
  status: "available",
  ...extra,
});

export const AI_MODELS: AiModel[] = [
  tier("standard", "chat", "标准", "Standard"),
  tier("omni", "chat", "多模态", "Omni"),
  tier("vision", "chat", "视觉", "Vision"),
  tier("code", "chat", "代码", "Code"),
  tier("fast", "chat", "快速", "Fast", { trainWarning: true }),
  tier("ultra", "chat", "强力", "Ultra", { trainWarning: true }),
  tier("long", "chat", "长文", "Long context", { trainWarning: true }),
  tier("reasoning", "chat", "推理", "Reasoning", { trainWarning: true }),
  tier("balanced", "chat", "均衡", "Balanced"),
  tier("lite", "chat", "轻量", "Lite"),
  tier("image", "image", "生图", "Image", { nativeSize: true }),
];

export const DEFAULT_CHAT_MODEL_ID = "tier-standard";
export const DEFAULT_IMAGE_MODEL_ID = "tier-image";

export function aiModelById(id: unknown): AiModel | undefined {
  if (typeof id !== "string") return undefined;
  return (
    AI_MODELS.find((model) => model.id === id) ??
    AI_MODELS.find((model) => id.endsWith(model.tier))
  );
}

export type AiImageSizeId = "portrait" | "square" | "landscape";

export const AI_IMAGE_SIZES: Array<{
  id: AiImageSizeId;
  width: number;
  height: number;
  label: { zh: string; en: string };
}> = [
  {
    id: "portrait",
    width: 832,
    height: 1216,
    label: { zh: "竖图 832×1216", en: "Portrait 832×1216" },
  },
  {
    id: "square",
    width: 1024,
    height: 1024,
    label: { zh: "方图 1024×1024", en: "Square 1024×1024" },
  },
  {
    id: "landscape",
    width: 1216,
    height: 832,
    label: { zh: "横图 1216×832", en: "Landscape 1216×832" },
  },
];

export function aiImageSize(id: unknown) {
  return (
    AI_IMAGE_SIZES.find((size) => size.id === id) ??
    AI_IMAGE_SIZES[1] /* square */
  );
}

export function aiTierLabel(tier: string, lang: "zh" | "en"): string {
  return AI_MODELS.find((m) => m.tier === tier)?.tierLabel[lang] ?? tier;
}

/**
 * Free-tier token quota: three rolling windows counted together
 * (5h / day / week); any window exhausted means 429. Images charge a
 * fixed amount into the same quota.
 */
export type AiPlan = "free" | "go" | "plus" | "pro";

export interface AiQuotaWindow {
  name: string;
  label: { zh: string; en: string };
  limit: number;
  windowMs: number;
}

/**
 * Plan labels and the free default windows. Live limits for every plan
 * are admin-configured subscription settings (features/billing);
 * these free windows are the fallback when nothing is configured.
 */
export const AI_PLANS: Record<
  AiPlan,
  { label: { zh: string; en: string }; windows: AiQuotaWindow[] | null }
> = {
  free: {
    label: { zh: "免费版", en: "Free" },
    windows: [
      {
        name: "5h",
        label: { zh: "5 小时", en: "5 hours" },
        limit: 30_000,
        windowMs: 5 * 3600_000,
      },
      {
        name: "day",
        label: { zh: "一天", en: "1 day" },
        limit: 100_000,
        windowMs: 24 * 3600_000,
      },
      {
        name: "week",
        label: { zh: "一周", en: "1 week" },
        limit: 300_000,
        windowMs: 7 * 24 * 3600_000,
      },
    ],
  },
  go: { label: { zh: "Go", en: "Go" }, windows: null },
  plus: { label: { zh: "Plus", en: "Plus" }, windows: null },
  pro: { label: { zh: "Pro", en: "Pro" }, windows: null },
};

export const AI_QUOTA_WINDOWS = AI_PLANS.free.windows!;
export const AI_DAILY_TOKEN_QUOTA = 100_000;
export const AI_IMAGE_TOKEN_COST = 5_000;

/**
 * Conservative token estimate for text when a channel returns no usage,
 * and for sizing quota reservations before a call. CJK characters cost
 * roughly one token each; other text roughly three characters per
 * token. The old flat chars/2 undercounted Chinese replies by ~2x.
 */
export function estimateTokenCount(text: string): number {
  let cjk = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (
      (code >= 0x3400 && code <= 0x9fff) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0xac00 && code <= 0xd7af)
    ) {
      cjk++;
    }
  }
  const rest = text.length - cjk;
  return Math.max(1, cjk + Math.ceil(rest / 3));
}

/**
 * Reservation size for one chat call: estimated input (with margin for
 * tokenizer differences) plus the full output cap. Continuations and
 * failover attempts extend the reservation before they run.
 */
export function estimateChatReserve(
  inputText: string,
  maxTokens: number,
): number {
  return Math.ceil(estimateTokenCount(inputText) * 1.2) + maxTokens + 256;
}
