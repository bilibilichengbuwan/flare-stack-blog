/**
 * The free models the /ai page offers, shared by the page and the API so the
 * picker, the plaza and the server whitelist never drift apart.
 *
 * Channels are NVIDIA, Google and Kilo only (owner's call; Cloudflare
 * Workers AI was removed). Kilo free models run keyless; NVIDIA runs on
 * the Worker's NVIDIA_API_KEY secret, Google on GOOGLE_AI_API_KEY.
 */

export type AiModelKind = "chat" | "image";
export type AiModelStatus = "available" | "pending";

export interface AiModel {
  /** Stable id sent by the client; the server maps it to a provider model. */
  id: string;
  kind: AiModelKind;
  name: string;
  provider: "nvidia" | "kilo" | "google";
  /** Provider-side model name, shown under replies and in the plaza. */
  model: string;
  status: AiModelStatus;
  blurb: { zh: string; en: string };
  /** Image models only: true when the model itself honours width/height. */
  nativeSize?: boolean;
  /** Provider may log prompts and use them for training (Kilo free tier). */
  trainWarning?: boolean;
  /** Neutral public tier slug/label; real model + channel stay server-side. */
  tier: string;
  tierLabel: { zh: string; en: string };
}

export const AI_MODELS: AiModel[] = [
  {
    id: "nvidia-qwen4-35b",
    tier: "standard",
    tierLabel: { zh: "标准", en: "Standard" },
    kind: "chat",
    name: "Qwen4 35B（NVIDIA）",
    provider: "nvidia",
    model: "qwen/qwen4-35b-a3b",
    status: "available",
    blurb: {
      zh: "NVIDIA NIM 免费端点，欲蓝浏览器在用；已接入。",
      en: "NVIDIA NIM free endpoint, used by the browser app; wired up here.",
    },
  },
  {
    id: "nvidia-nemotron-omni",
    tier: "omni",
    tierLabel: { zh: "多模态", en: "Omni" },
    kind: "chat",
    name: "Nemotron 3 Nano Omni（NVIDIA）",
    provider: "nvidia",
    model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    status: "available",
    blurb: { zh: "NVIDIA NIM 免费端点。", en: "NVIDIA NIM free endpoint." },
  },
  {
    id: "nvidia-nemotron-super-vl",
    tier: "vision",
    tierLabel: { zh: "视觉", en: "Vision" },
    kind: "chat",
    name: "Nemotron 3.5 Super VL（NVIDIA）",
    provider: "nvidia",
    model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    status: "available",
    blurb: { zh: "NVIDIA NIM 免费端点。", en: "NVIDIA NIM free endpoint." },
  },
  {
    id: "nvidia-laguna",
    tier: "code",
    tierLabel: { zh: "代码", en: "Code" },
    kind: "chat",
    name: "Laguna XS 2.1（NVIDIA）",
    provider: "nvidia",
    model: "poolside/laguna-xs-2.1",
    status: "available",
    blurb: { zh: "NVIDIA NIM 免费端点。", en: "NVIDIA NIM free endpoint." },
  },
  {
    id: "kilo-auto-free",
    tier: "fast",
    tierLabel: { zh: "快速", en: "Fast" },
    kind: "chat",
    name: "Kilo Auto Free",
    provider: "kilo",
    model: "kilo-auto/free",
    status: "available",
    trainWarning: true,
    blurb: {
      zh: "Kilo Gateway 免 key 免费路由，自动挑可用免费模型；提示词可能被上游记录并用于训练，别发隐私。",
      en: "Kilo Gateway keyless free routing; prompts may be logged and used for training — no private data.",
    },
  },
  {
    id: "kilo-solar-mini",
    tier: "long",
    tierLabel: { zh: "长文", en: "Long context" },
    kind: "chat",
    name: "Solar Mini 4.5（Kilo 免费）",
    provider: "kilo",
    model: "upstage/solar-mini-4-5-free",
    status: "available",
    trainWarning: true,
    blurb: {
      zh: "Upstage 紧凑 MoE，524K 上下文，Kilo 免 key 免费；提示词可能用于训练。",
      en: "Upstage compact MoE, 524K context, free via Kilo; prompts may be used for training.",
    },
  },
  {
    id: "kilo-intellect-4",
    tier: "reasoning",
    tierLabel: { zh: "推理", en: "Reasoning" },
    kind: "chat",
    name: "INTELLECT-4（Kilo 免费）",
    provider: "kilo",
    model: "prime-intellect/intellect-4:free",
    status: "available",
    trainWarning: true,
    blurb: {
      zh: "Prime Intellect 284B MoE，偏推理和代码，Kilo 免 key 免费；提示词可能用于训练。",
      en: "Prime Intellect 284B MoE for reasoning/code, free via Kilo; prompts may be used for training.",
    },
  },
  {
    id: "google-gemini-flash",
    tier: "balanced",
    tierLabel: { zh: "均衡", en: "Balanced" },
    kind: "chat",
    name: "Gemini Flash（Google）",
    provider: "google",
    model: "gemini-flash-latest",
    status: "available",
    blurb: {
      zh: "Google AI Studio 免费层，速度快、中文好；已接入。",
      en: "Google AI Studio free tier, fast with strong Chinese; wired up.",
    },
  },
  {
    id: "google-gemini-flash-lite",
    tier: "lite",
    tierLabel: { zh: "轻量", en: "Lite" },
    kind: "chat",
    name: "Gemini Flash-Lite（Google）",
    provider: "google",
    model: "gemini-3.5-flash-lite",
    status: "available",
    blurb: {
      zh: "Google AI Studio 免费层轻量版，额度更宽；已接入。",
      en: "Lighter Google AI Studio free-tier model with wider quota; wired up.",
    },
  },
  {
    id: "nvidia-flux2-klein",
    tier: "image",
    tierLabel: { zh: "生图", en: "Image" },
    kind: "image",
    name: "FLUX.2 Klein 4B（NVIDIA）",
    provider: "nvidia",
    model: "black-forest-labs/flux.2-klein-4b",
    status: "available",
    nativeSize: true,
    blurb: {
      zh: "NVIDIA NIM 生图端点；上游内容过滤目前全拦（返回黑图），已暂停，恢复后重新开放。",
      en: "NVIDIA NIM image endpoint; upstream content filter currently blocks everything (black images), paused until it recovers.",
    },
  },
];

export const DEFAULT_CHAT_MODEL_ID = "nvidia-qwen4-35b";
export const DEFAULT_IMAGE_MODEL_ID = "nvidia-flux2-klein";

export function aiModelById(id: unknown): AiModel | undefined {
  return typeof id === "string"
    ? AI_MODELS.find((model) => model.id === id)
    : undefined;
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
export type AiPlan = "free" | "plus" | "pro";

export interface AiQuotaWindow {
  name: string;
  label: { zh: string; en: string };
  limit: number;
  windowMs: number;
}

/**
 * Plan quota table. Only free is open; plus/pro are reserved for later
 * (no purchase, no prices yet) — fill their windows when they launch.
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
  plus: { label: { zh: "Plus", en: "Plus" }, windows: null },
  pro: { label: { zh: "Pro", en: "Pro" }, windows: null },
};

export const AI_QUOTA_WINDOWS = AI_PLANS.free.windows!;
export const AI_DAILY_TOKEN_QUOTA = 100_000;
export const AI_IMAGE_TOKEN_COST = 5_000;
