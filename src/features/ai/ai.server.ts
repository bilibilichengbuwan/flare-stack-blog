import { serverEnv } from "@/lib/env/server.env";
import { enforceIpRateLimit } from "@/lib/http/rate-limit";
import {
  aiImageSize,
  aiModelById,
  DEFAULT_CHAT_MODEL_ID,
  DEFAULT_IMAGE_MODEL_ID,
  type AiModel,
} from "./ai-models";

/**
 * Free AI for visitors: chat + image generation.
 *
 * Provider order: NVIDIA NIM (secret `NVIDIA_API_KEY` on this Worker) first,
 * Cloudflare Workers AI as the fallback, so the page works before the key is
 * set and keeps working if NVIDIA rate-limits. The response names the model
 * that actually answered; nothing here pretends the fallback is NVIDIA.
 *
 * Abuse control is per-IP (the blog's Durable Object rate limiter) plus hard
 * input caps. Chat: 6/min + 30/day. Image: 2/min + 10/day.
 */

const NVIDIA_CHAT_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
// Same model the 欲蓝浏览器 Worker runs: free endpoint, good Chinese.
const NVIDIA_CHAT_MODEL = "qwen/qwen4-35b-a3b";
const NVIDIA_IMAGE_URL =
  "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell";
const NVIDIA_IMAGE_MODEL = "black-forest-labs/flux.1-schnell";

const CF_CHAT_FALLBACK_MODEL = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";

const CHAT_LIMITS = {
  bodyBytes: 32 * 1024,
  messages: 20,
  eachChars: 4000,
  totalChars: 12000,
  maxTokens: 1024,
};
const IMAGE_PROMPT_CHARS = 1000;

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function fail(message: string, status: number): Response {
  return json({ error: message }, status);
}

async function readJsonBody(
  request: Request,
  maxBytes: number,
): Promise<unknown> {
  const text = await request.text();
  if (text.length > maxBytes) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function cleanMessages(body: unknown): ChatMessage[] | Response {
  const raw =
    body && typeof body === "object"
      ? (body as { messages?: unknown }).messages
      : undefined;
  if (!Array.isArray(raw) || raw.length === 0) {
    return fail("先说点什么吧。", 400);
  }
  if (raw.length > CHAT_LIMITS.messages) {
    return fail("对话太长了，清空重开一个话题再试。", 400);
  }
  const clean: ChatMessage[] = [];
  let total = 0;
  for (const item of raw) {
    const role =
      item && typeof item === "object"
        ? (item as { role?: unknown }).role
        : undefined;
    const content =
      item && typeof item === "object"
        ? (item as { content?: unknown }).content
        : undefined;
    if (typeof content !== "string" || !content.trim()) continue;
    if (content.length > CHAT_LIMITS.eachChars) {
      return fail("单条内容太长了，精简一下再试。", 413);
    }
    total += content.length;
    clean.push({
      role:
        role === "system" || role === "assistant" ? role : ("user" as const),
      content,
    });
  }
  if (clean.length === 0) return fail("先说点什么吧。", 400);
  if (total > CHAT_LIMITS.totalChars) {
    return fail("内容总长超限，清空重开再试。", 413);
  }
  return clean;
}

async function nvidiaChat(
  apiKey: string,
  messages: ChatMessage[],
): Promise<string> {
  const response = await fetch(NVIDIA_CHAT_URL, {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: NVIDIA_CHAT_MODEL,
      messages,
      max_tokens: CHAT_LIMITS.maxTokens,
      temperature: 0.6,
      stream: false,
    }),
  });
  if (!response.ok) throw new Error(`nvidia http ${response.status}`);
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("nvidia empty reply");
  }
  return text;
}

const KILO_CHAT_URL = "https://ai-gateway.kilo.ai/api/v1/chat/completions";
const GOOGLE_CHAT_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

/**
 * OpenAI-compatible chat for Kilo (anonymous free tier: send NO auth header,
 * a bogus key gets 401) and Google AI Studio (Bearer key). Returns the
 * reply plus the model the provider says answered (Kilo Auto routes).
 */
async function openAiChat(
  url: string,
  model: string,
  messages: ChatMessage[],
  apiKey?: string,
): Promise<{ reply: string; model: string }> {
  const response = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
    headers: {
      "content-type": "application/json",
      ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: CHAT_LIMITS.maxTokens,
      temperature: 0.6,
      stream: false,
    }),
  });
  if (!response.ok) throw new Error(`chat http ${response.status}`);
  const data = (await response.json()) as {
    model?: unknown;
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("chat empty reply");
  }
  return {
    reply: text,
    model: typeof data.model === "string" && data.model ? data.model : model,
  };
}

async function cloudflareChat(
  env: Env,
  messages: ChatMessage[],
  model: string,
): Promise<{ reply: string; model: string }> {
  const run = async (model: string) => {
    const out: unknown = await env.AI.run(
      model as never,
      {
        messages,
        max_tokens: CHAT_LIMITS.maxTokens,
        temperature: 0.6,
      } as never,
    );
    if (typeof out === "string") return out;
    const record = out as { response?: unknown; result?: unknown } | null;
    const text = record?.response ?? record?.result;
    return typeof text === "string" ? text : "";
  };
  const reply = await run(model);
  if (!reply.trim()) throw new Error("cloudflare empty reply");
  return { reply, model };
}

export async function handleAiChat(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") return fail("只允许 POST。", 405);
  const minute = await enforceIpRateLimit(request, {
    capacity: 6,
    interval: "1m",
    key: "ai-chat-minute",
  });
  if (minute) return fail("问得太快了，歇一分钟再试。", 429);
  const day = await enforceIpRateLimit(request, {
    capacity: 30,
    interval: "1d",
    key: "ai-chat-day",
  });
  if (day) return fail("今天问得够多了，明天再来。", 429);

  const body = await readJsonBody(request, CHAT_LIMITS.bodyBytes);
  if (body === null) return fail("请求格式不对，或内容太长。", 400);
  const messages = cleanMessages(body);
  if (messages instanceof Response) return messages;

  const requested =
    aiModelById((body as { model?: unknown }).model) ??
    aiModelById(DEFAULT_CHAT_MODEL_ID)!;
  const picked: AiModel =
    requested.kind === "chat" ? requested : aiModelById(DEFAULT_CHAT_MODEL_ID)!;

  const apiKey = serverEnv(env).NVIDIA_API_KEY;
  if (picked.provider === "kilo") {
    try {
      const { reply, model } = await openAiChat(
        KILO_CHAT_URL,
        picked.model,
        messages,
      );
      return json({
        reply: stripThink(reply),
        model,
        provider: "kilo",
        requestedModel: picked.id,
      });
    } catch {
      // Kilo busy / anonymous pool exhausted: fall through to Workers AI.
    }
  }
  const googleKey = serverEnv(env).GOOGLE_AI_API_KEY;
  if (picked.provider === "google" && googleKey) {
    try {
      const { reply, model } = await openAiChat(
        GOOGLE_CHAT_URL,
        picked.model,
        messages,
        googleKey,
      );
      return json({
        reply: stripThink(reply),
        model,
        provider: "google",
        requestedModel: picked.id,
      });
    } catch {
      // Fall through to Workers AI.
    }
  }
  if (picked.provider === "nvidia" && apiKey) {
    try {
      const reply = await nvidiaChat(apiKey, messages);
      return json({
        reply: stripThink(reply),
        model: NVIDIA_CHAT_MODEL,
        provider: "nvidia",
        requestedModel: picked.id,
      });
    } catch {
      // NVIDIA down / rate-limited / slow: fall through to Workers AI.
    }
  }
  // Selected Workers AI model first, then the small fast one as the net.
  const chain =
    picked.provider === "cloudflare"
      ? [picked.model, CF_CHAT_FALLBACK_MODEL]
      : [aiModelById(DEFAULT_CHAT_MODEL_ID)!.model, CF_CHAT_FALLBACK_MODEL];
  for (const model of new Set(chain)) {
    try {
      const { reply } = await cloudflareChat(env, messages, model);
      const text = stripThink(reply);
      if (!text) continue;
      return json({
        reply: text,
        model,
        provider: "cloudflare",
        requestedModel: picked.id,
      });
    } catch {
      // Try the next model in the chain.
    }
  }
  return fail("AI 暂时用不了，过会儿再试。", 502);
}

function stripThink(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

async function nvidiaImage(
  apiKey: string,
  prompt: string,
  width: number,
  height: number,
): Promise<string> {
  const response = await fetch(NVIDIA_IMAGE_URL, {
    method: "POST",
    signal: AbortSignal.timeout(90_000),
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      prompt,
      width,
      height,
      steps: 4,
      seed: Math.floor(Math.random() * 2 ** 31),
    }),
  });
  if (!response.ok) throw new Error(`nvidia http ${response.status}`);
  const data = (await response.json()) as {
    artifacts?: Array<{ base64?: unknown }>;
  };
  const base64 = data.artifacts?.[0]?.base64;
  if (typeof base64 !== "string" || !base64) {
    throw new Error("nvidia empty image");
  }
  return base64;
}

async function cloudflareImage(
  env: Env,
  prompt: string,
  model: AiModel,
  width: number,
  height: number,
): Promise<string> {
  // FLUX.1 Schnell only takes prompt + steps and always returns a square;
  // the page crops it to the chosen ratio. Leonardo models take real sizes.
  const input = model.nativeSize
    ? model.id === "leonardo-phoenix"
      ? { prompt, width, height, num_steps: 25, guidance: 2 }
      : { prompt, width, height, steps: 20, guidance: 4.5 }
    : { prompt, steps: 4 };
  const out: unknown = await env.AI.run(model.model as never, input as never);
  if (out && typeof out === "object" && "image" in out) {
    const image = (out as { image?: unknown }).image;
    if (typeof image === "string" && image) return image;
  }
  if (out instanceof ReadableStream) {
    const buffer = await new Response(out).arrayBuffer();
    let binary = "";
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  }
  throw new Error("cloudflare empty image");
}

export async function handleAiImage(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") return fail("只允许 POST。", 405);
  const minute = await enforceIpRateLimit(request, {
    capacity: 2,
    interval: "1m",
    key: "ai-image-minute",
  });
  if (minute) return fail("生图太频繁了，歇一分钟再试。", 429);
  const day = await enforceIpRateLimit(request, {
    capacity: 10,
    interval: "1d",
    key: "ai-image-day",
  });
  if (day) return fail("今天的生图额度用完了，明天再来。", 429);

  const body = await readJsonBody(request, 8 * 1024);
  const prompt =
    body && typeof body === "object"
      ? (body as { prompt?: unknown }).prompt
      : undefined;
  if (typeof prompt !== "string" || !prompt.trim()) {
    return fail("先描述一下想画什么。", 400);
  }
  if (prompt.length > IMAGE_PROMPT_CHARS) {
    return fail("描述太长了，精简一下再试。", 413);
  }

  const requested =
    aiModelById((body as { model?: unknown }).model) ??
    aiModelById(DEFAULT_IMAGE_MODEL_ID)!;
  const picked: AiModel =
    requested.kind === "image"
      ? requested
      : aiModelById(DEFAULT_IMAGE_MODEL_ID)!;
  const size = aiImageSize((body as { size?: unknown }).size);

  const apiKey = serverEnv(env).NVIDIA_API_KEY;
  if (picked.provider === "nvidia" && apiKey) {
    try {
      const image = await nvidiaImage(
        apiKey,
        prompt.trim(),
        size.width,
        size.height,
      );
      return json({
        image,
        model: NVIDIA_IMAGE_MODEL,
        provider: "nvidia",
        requestedModel: picked.id,
        size: size.id,
        width: size.width,
        height: size.height,
      });
    } catch {
      // Fall through to Workers AI.
    }
  }
  const chain =
    picked.provider === "cloudflare"
      ? [picked, aiModelById(DEFAULT_IMAGE_MODEL_ID)!]
      : [aiModelById(DEFAULT_IMAGE_MODEL_ID)!];
  for (const model of new Map(chain.map((m) => [m.id, m])).values()) {
    try {
      const image = await cloudflareImage(
        env,
        prompt.trim(),
        model,
        size.width,
        size.height,
      );
      return json({
        image,
        model: model.model,
        provider: "cloudflare",
        requestedModel: picked.id,
        size: size.id,
        width: size.width,
        height: size.height,
        nativeSize: Boolean(model.nativeSize),
      });
    } catch {
      // Try the next model in the chain.
    }
  }
  return fail("生图暂时用不了，过会儿再试。", 502);
}
