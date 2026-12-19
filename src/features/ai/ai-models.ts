/**
 * The free models the /ai page offers, shared by the page and the API so the
 * picker, the plaza and the server whitelist never drift apart.
 *
 * `available` models run today on Cloudflare Workers AI. The NVIDIA entries
 * are listed honestly as pending: the key lives in another Worker's secret,
 * so until it is wired up here they are not selectable and never pretend to
 * answer. When the key lands, flip `status` and the server picks them up.
 */

export type AiModelKind = "chat" | "image";
export type AiModelStatus = "available" | "pending";

export interface AiModel {
  /** Stable id sent by the client; the server maps it to a provider model. */
  id: string;
  kind: AiModelKind;
  name: string;
  provider: "cloudflare" | "nvidia" | "kilo" | "google";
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
    id: "llama-3.3-70b",
    kind: "chat",
    name: "Llama 3.3 70B",
    provider: "cloudflare",
    model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    status: "available",
    blurb: {
      zh: "默认对话模型，综合能力最强，回答稍慢一点。",
      en: "Default chat model; the strongest all-rounder, a bit slower.",
    },
  },
  {
    id: "llama-3.1-8b",
    kind: "chat",
    name: "Llama 3.1 8B",
    provider: "cloudflare",
    model: "@cf/meta/llama-3.1-8b-instruct-fp8-fast",
    status: "available",
    blurb: {
      zh: "小模型，回复快，适合日常问答和润色提示词。",
      en: "Small and fast; good for everyday questions and prompt polish.",
    },
  },
  {
    id: "qwen2.5-coder-32b",
    kind: "chat",
    name: "Qwen2.5 Coder 32B",
    provider: "cloudflare",
    model: "@cf/qwen/qwen2.5-coder-32b-instruct",
    status: "available",
    blurb: {
      zh: "通义千问代码模型，写代码、看报错、中文表达都稳。",
      en: "Qwen coder model; solid at code, errors and Chinese.",
    },
  },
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
    id: "flux-1-schnell",
    kind: "image",
    name: "FLUX.1 Schnell",
    provider: "cloudflare",
    model: "@cf/black-forest-labs/flux-1-schnell",
    status: "available",
    blurb: {
      zh: "默认生图模型，出图快、质量稳；只出方图，竖/横图生成后按比例裁切。",
      en: "Default image model, fast and steady; square only, portrait/landscape are cropped to ratio.",
    },
  },
  {
    id: "leonardo-phoenix",
    kind: "image",
    name: "Leonardo Phoenix 1.0",
    provider: "cloudflare",
    model: "@cf/leonardo/phoenix-1.0",
    status: "available",
    nativeSize: true,
    blurb: {
      zh: "原生支持竖/方/横三种尺寸，画面细腻，出图慢一些。",
      en: "Native portrait/square/landscape sizes, detailed, slower.",
    },
  },
  {
    id: "leonardo-lucid",
    kind: "image",
    name: "Leonardo Lucid Origin",
    provider: "cloudflare",
    model: "@cf/leonardo/lucid-origin",
    status: "available",
    nativeSize: true,
    blurb: {
      zh: "原生支持三种尺寸，偏写实和光影氛围。",
      en: "Native three sizes; leans photoreal with strong light and mood.",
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

export const DEFAULT_CHAT_MODEL_ID = "llama-3.3-70b";
export const DEFAULT_IMAGE_MODEL_ID = "flux-1-schnell";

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
