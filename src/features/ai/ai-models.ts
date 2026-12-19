/**
 * The free models the /ai page offers, shared by the page and the API so the
 * picker, the plaza and the server whitelist never drift apart.
 *
 * Channels are NVIDIA, Google and Kilo only (owner's call; Cloudflare
 * Workers AI was removed). Kilo free models run today keyless. NVIDIA and
 * Google entries are pending their API keys: not selectable, never pretend
 * to answer. When a key lands, flip `status` and the server picks it up.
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
}

export const AI_MODELS: AiModel[] = [
  {
    id: "nvidia-qwen4-35b",
    kind: "chat",
    name: "Qwen4 35B（NVIDIA）",
    provider: "nvidia",
    model: "qwen/qwen4-35b-a3b",
    status: "pending",
    blurb: {
      zh: "NVIDIA NIM 免费端点，欲蓝浏览器在用；本站待接入。",
      en: "NVIDIA NIM free endpoint, used by the browser app; pending here.",
    },
  },
  {
    id: "kilo-auto-free",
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
    kind: "chat",
    name: "Gemini Flash（Google）",
    provider: "google",
    model: "gemini-2.5-flash",
    status: "pending",
    blurb: {
      zh: "Google AI Studio 免费层，速度快、中文好；待站长配 API key 后启用。",
      en: "Google AI Studio free tier, fast with strong Chinese; pending the site owner's API key.",
    },
  },
  {
    id: "google-gemini-flash-lite",
    kind: "chat",
    name: "Gemini Flash-Lite（Google）",
    provider: "google",
    model: "gemini-2.5-flash-lite",
    status: "pending",
    blurb: {
      zh: "Google AI Studio 免费层轻量版，额度更宽；待站长配 API key 后启用。",
      en: "Lighter Google AI Studio free-tier model with wider quota; pending API key.",
    },
  },
  {
    id: "nvidia-flux-schnell",
    kind: "image",
    name: "FLUX.1 Schnell（NVIDIA）",
    provider: "nvidia",
    model: "black-forest-labs/flux.1-schnell",
    status: "pending",
    nativeSize: true,
    blurb: {
      zh: "NVIDIA NIM 生图端点，原生尺寸；本站待接入。",
      en: "NVIDIA NIM image endpoint with native sizes; pending here.",
    },
  },
];

export const DEFAULT_CHAT_MODEL_ID = "kilo-auto-free";
export const DEFAULT_IMAGE_MODEL_ID = "nvidia-flux-schnell";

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
