/**
 * Server-only tier -> provider/model mapping. Never import from client
 * code: real model names and channels must not reach the browser.
 * Channels are NVIDIA, Google, Kilo, BlockRun and Cloudflare Workers AI only.
 */
export interface AiTierRoute {
  provider: "nvidia" | "google" | "kilo" | "blockrun" | "cloudflare" | "cbw";
  model: string;
}

export const AI_TIER_ROUTES: Record<string, AiTierRoute> = {
  "tier-standard": { provider: "nvidia", model: "qwen/qwen4-35b-a3b" },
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
  // BlockRun keyless free tier (no account/card, verified 2026-12-27
  // from RitOnchain/awesome-free-ai-apis): asks for the 550B, a smaller
  // free model may answer when saturated. trainWarning on the tier.
  "tier-ultra": {
    provider: "blockrun",
    model: "nvidia/nemotron-3-ultra-550b",
  },
  "tier-long": { provider: "kilo", model: "upstage/solar-mini-4-5-free" },
  "tier-reasoning": {
    provider: "kilo",
    model: "prime-intellect/intellect-4:free",
  },
  "tier-balanced": { provider: "google", model: "gemini-2.5-flash" },
  "tier-lite": { provider: "google", model: "gemini-2.5-flash-lite" },
  // Self-hosted on Altare (llama-server, GGUF Q4) via the hosting
  // origin's authenticated admin channel; no public model port.
  "tier-cbw": { provider: "cbw", model: "cbw-1-0.6b" },
  "tier-image": {
    provider: "cloudflare",
    model: "@cf/black-forest-labs/flux-2-klein-9b",
  },
};

/** Image fallback inside the allowed channels (Google image model). */
export const AI_IMAGE_FALLBACK = {
  provider: "google" as const,
  model: "gemini-2.5-flash-image",
};
