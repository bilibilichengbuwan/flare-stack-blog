/**
 * Server-only tier -> provider/model mapping. Never import from client
 * code: real model names and channels must not reach the browser.
 * Channels are NVIDIA, Google and Kilo only.
 */
export interface AiTierRoute {
  provider: "nvidia" | "google" | "kilo" | "hf";
  model: string;
}

export const AI_TIER_ROUTES: Record<string, AiTierRoute> = {
  "tier-standard": { provider: "nvidia", model: "qwen/qwen4-35b-a3b" },
  // Owner self-developed model on a public ZeroGPU Space; slow cold
  // start and a small daily GPU quota, so it is opt-in only and never
  // joins the default failover chain.
  "tier-cbw": { provider: "hf", model: "chengbuwan/cbw-1-vl-8b" },
  "tier-omni": {
    provider: "nvidia",
    model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
  },
  "tier-vision": {
    provider: "nvidia",
    model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
  },
  // Code tier ran poolside/laguna-xs-2.1 until 2026-12-20: measured
  // twice timing out at the 120s cap before failover answered (165s+
  // total, user saw a stuck "thinking"). Qwen answered the same
  // package-mode prompt in ~29s, so code rides it until Laguna recovers.
  "tier-code": { provider: "nvidia", model: "qwen/qwen4-35b-a3b" },
  "tier-fast": { provider: "kilo", model: "kilo-auto/free" },
  "tier-long": { provider: "kilo", model: "upstage/solar-mini-4-5-free" },
  "tier-reasoning": {
    provider: "kilo",
    model: "prime-intellect/intellect-4:free",
  },
  "tier-balanced": { provider: "google", model: "gemini-2.5-flash" },
  "tier-lite": { provider: "google", model: "gemini-2.5-flash-lite" },
  "tier-image": {
    provider: "nvidia",
    model: "black-forest-labs/flux.2-klein-4b",
  },
};

/** Image fallback inside the allowed channels (Google image model). */
export const AI_IMAGE_FALLBACK = {
  provider: "google" as const,
  model: "gemini-2.5-flash-image",
};

/** Public ZeroGPU Space serving tier-cbw (Gradio `chat` endpoint). */
export const CBW_SPACE_URL = "https://chengbuwan-cbw-1-vl-8b.hf.space";
