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
  // NVIDIA NIM free endpoint (owner request 2026-12-31).
  "tier-deepseek": {
    provider: "nvidia",
    model: "deepseek-ai/deepseek-v4.1-flash",
  },
  "tier-balanced": { provider: "google", model: "gemini-2.5-flash" },
  "tier-lite": { provider: "google", model: "gemini-2.5-flash-lite" },
  // Self-hosted on Altare (llama-server, GGUF Q4) via the hosting
  // origin's authenticated admin channel; no public model port.
  "tier-cbw": { provider: "cbw", model: "cbw-1-0.6b" },
  // Same self-hosted channel, second llama-server (GGUF Q3).
  "tier-yusea-flash": { provider: "cbw", model: "Yusea-v1-Flash" },
  "tier-image": {
    provider: "cloudflare",
    model: "@cf/black-forest-labs/flux-2-klein-9b",
  },
};

/**
 * Identity for the owner's own cbw models (cbw-1-0.6b now,
 * Yusea-v1-Flash now): the small fine-tune still introduces itself
 * as its base model when asked (owner report 2026-12-27), so every
 * cbw call carries this as (part of) the system prompt.
 *
 * Declarative only, on purpose: an earlier imperative version
 * ("禁止自称 Qwen…") was parroted back verbatim as the reply
 * (owner screenshot 2026-12-27). A plain first-person statement
 * reads naturally even when a small model repeats it word for
 * word, and naming no other model avoids priming the base name.
 */
export function cbwIdentitySystem(model = "cbw-1-0.6b"): string {
  return `我是 ${model}，由 chengbuwan 训练的模型。`;
}

export const CBW_IDENTITY_SYSTEM = cbwIdentitySystem();

/**
 * Merge the identity into the first system message, or prepend one
 * when the conversation has none. Other messages are untouched and
 * the input array is not mutated. Pass the display name when a
 * later cbw model (e.g. Yusea-v1-Flash) reuses this injection.
 */
export function withCbwIdentity<T extends { role: string; content: string }>(
  messages: T[],
  model = "cbw-1-0.6b",
): T[] {
  const identity = cbwIdentitySystem(model);
  const idx = messages.findIndex((m) => m.role === "system");
  if (idx === -1) {
    return [{ role: "system", content: identity } as T, ...messages];
  }
  if (messages[idx].content.includes(identity)) return messages;
  return messages.map((m, i) =>
    i === idx ? { ...m, content: `${identity}\n${m.content}` } : m,
  );
}

/** Image fallback inside the allowed channels (Google image model). */
export const AI_IMAGE_FALLBACK = {
  provider: "google" as const,
  model: "gemini-2.5-flash-image",
};
