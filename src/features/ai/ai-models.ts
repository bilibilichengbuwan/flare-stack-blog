/**
 * Public AI models for the /ai page and the OpenAI-compatible API,
 * shared by the page and the API. Owner direction 2026-12-27: show the
 * concrete model name, not a neutral tier label （快速/强力/均衡 retired).
 * Channel/provider routing stays server-side in ai-models.server.ts;
 * upstream keys never reach the browser. Internal tier ids are kept so
 * saved chats and failover order keep working.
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
  /** Limited-time free: calls charge no quota (owner's own model). */
  free?: boolean;
  tier: string;
  /** Concrete model name shown in the picker (same in zh/en). */
  tierLabel: { zh: string; en: string };
  /** Model id accepted by the OpenAI-compatible /v1 API. */
  apiModel: string;
}

const tier = (
  id: string,
  kind: AiModelKind,
  name: string,
  apiModel: string,
  extra: Partial<AiModel> = {},
): AiModel => ({
  id: `tier-${id}`,
  tier: id,
  tierLabel: { zh: name, en: name },
  apiModel,
  kind,
  status: "available",
  ...extra,
});

export const AI_MODELS: AiModel[] = [
  tier("standard", "chat", "Qwen4-35B-A3B", "qwen4-35b-a3b"),
  tier(
    "omni",
    "chat",
    "Nemotron 3 Nano Omni 30B-A3B",
    "nemotron-3-nano-omni-30b-a3b",
  ),
  tier(
    "vision",
    "chat",
    "Nemotron 3.5 Super VL 120B-A12B",
    "nemotron-3.5-super-vl-120b-a12b",
  ),
  // Same upstream model as standard; package mode (zip download) is
  // what this entry adds, so the name says so instead of hiding it.
  tier("code", "chat", "Qwen4-35B-A3B · 代码打包", "qwen4-35b-a3b-code"),
  tier("fast", "chat", "Kilo Auto Free", "kilo-auto-free", {
    trainWarning: true,
  }),
  tier("ultra", "chat", "Nemotron 3 Ultra 550B", "nemotron-3-ultra-550b", {
    trainWarning: true,
  }),
  tier("long", "chat", "Solar Mini 4.5", "solar-mini-4.5", {
    trainWarning: true,
  }),
  tier("reasoning", "chat", "Intellect-4", "intellect-4", {
    trainWarning: true,
  }),
  tier("deepseek", "chat", "DeepSeek V4.1 Flash", "deepseek-v4.1-flash"),
  tier("balanced", "chat", "Gemini 2.5 Flash", "gemini-2.5-flash"),
  tier("lite", "chat", "Gemini 2.5 Flash-Lite", "gemini-2.5-flash-lite"),
  // Owner's own fine-tune (Qwen3-0.6B LoRA, code/UI/realism data),
  // self-hosted on the Europe server; small and slow by design.
  // Limited-time free (2026-12-27): no quota charge, picker says so.
  tier("cbw", "chat", "cbw-1-0.6b", "cbw-1-0.6b", { free: true }),
  // Yusea-v1-Flash: owner's 1.5B code/UI fine-tune (new models carry
  // the Yusea name; cbw stays for the older ones). Self-hosted GGUF
  // Q3, limited-time free like cbw-1-0.6b (owner direction 2026-12-27).
  tier("yusea-flash", "chat", "Yusea-v1-Flash", "yusea-v1-flash", {
    free: true,
  }),
  tier("image", "image", "FLUX.2 Klein 9B", "flux-2-klein-9b", {
    nativeSize: true,
  }),
];

export const DEFAULT_CHAT_MODEL_ID = "tier-standard";
export const DEFAULT_IMAGE_MODEL_ID = "tier-image";

export function aiModelById(id: unknown): AiModel | undefined {
  if (typeof id !== "string") return undefined;
  return (
    AI_MODELS.find((model) => model.id === id) ??
    AI_MODELS.find((model) => model.apiModel === id) ??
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
