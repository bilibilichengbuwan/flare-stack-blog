import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { serverEnv } from "@/lib/env/server.env";
import { enforceIpRateLimit } from "@/lib/http/rate-limit";
import {
  AI_MODELS,
  aiImageSize,
  aiModelById,
  DEFAULT_CHAT_MODEL_ID,
  DEFAULT_IMAGE_MODEL_ID,
  type AiModel,
} from "./ai-models";

/**
 * Free AI for visitors: chat + image generation.
 *
 * Channels are NVIDIA, Google and Kilo only. Kilo free models run keyless
 * today; NVIDIA (`NVIDIA_API_KEY`) and Google (`GOOGLE_AI_API_KEY`) join
 * when their secrets are set. Fallback stays inside these three channels
 * and the response names the model that actually answered.
 *
 * Use requires a blog account (email code or GitHub, the existing Better
 * Auth session); the model plaza is public, calling the API is not.
 * Abuse control is per account+IP (the blog's Durable Object rate limiter)
 * plus hard input caps. Chat: 6/min + 30/day. Image: 2/min + 10/day.
 */

const NVIDIA_CHAT_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
// Same model the 欲蓝浏览器 Worker runs: free endpoint, good Chinese.
const NVIDIA_CHAT_MODEL = "qwen/qwen4-35b-a3b";
const NVIDIA_IMAGE_URL =
  "https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.2-klein-4b";
const NVIDIA_IMAGE_MODEL = "black-forest-labs/flux.2-klein-4b";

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

/** Signed-in user id, or null. Reuses the blog's Better Auth session. */
async function requireUserId(
  request: Request,
  env: Env,
): Promise<string | null> {
  try {
    const auth = getAuth({ db: getDb(env), env });
    const session = await auth.api.getSession({ headers: request.headers });
    return session?.user?.id ?? null;
  } catch {
    return null;
  }
}

function loginRequired(): Response {
  return json({ error: "请先登录再使用。", code: "LOGIN_REQUIRED" }, 401);
}

export async function handleAiChat(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") return fail("只允许 POST。", 405);
  const userId = await requireUserId(request, env);
  if (!userId) return loginRequired();
  const minute = await enforceIpRateLimit(request, {
    capacity: 6,
    interval: "1m",
    key: `ai-chat-minute:${userId}`,
  });
  if (minute) return fail("问得太快了，歇一分钟再试。", 429);
  const day = await enforceIpRateLimit(request, {
    capacity: 30,
    interval: "1d",
    key: `ai-chat-day:${userId}`,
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

  const envVars = serverEnv(env);
  // Try the picked model, then the other channels that can run today:
  // Kilo keyless always, Google/NVIDIA when their secrets exist.
  const candidates: AiModel[] = [
    picked,
    ...AI_MODELS.filter(
      (m) =>
        m.kind === "chat" && m.id !== picked.id && m.status === "available",
    ),
    ...AI_MODELS.filter(
      (m) =>
        m.kind === "chat" &&
        m.id !== picked.id &&
        ((m.provider === "google" && envVars.GOOGLE_AI_API_KEY) ||
          (m.provider === "nvidia" && envVars.NVIDIA_API_KEY)),
    ),
  ];
  for (const candidate of candidates) {
    try {
      const result =
        candidate.provider === "kilo"
          ? await openAiChat(KILO_CHAT_URL, candidate.model, messages)
          : candidate.provider === "google" && envVars.GOOGLE_AI_API_KEY
            ? await openAiChat(
                GOOGLE_CHAT_URL,
                candidate.model,
                messages,
                envVars.GOOGLE_AI_API_KEY,
              )
            : candidate.provider === "nvidia" && envVars.NVIDIA_API_KEY
              ? {
                  reply: await nvidiaChat(envVars.NVIDIA_API_KEY, messages),
                  model: NVIDIA_CHAT_MODEL,
                }
              : null;
      if (!result) continue;
      const text = stripThink(result.reply);
      if (!text) continue;
      return json({
        reply: text,
        model: result.model,
        provider: candidate.provider,
        requestedModel: picked.id,
      });
    } catch {
      // Busy / rate-limited channel: try the next one.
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
    }),
  });
  if (!response.ok) throw new Error(`nvidia http ${response.status}`);
  const data = (await response.json()) as {
    artifacts?: Array<{ base64?: unknown; finishReason?: unknown }>;
  };
  // NVIDIA returns a pure-black image with finishReason CONTENT_FILTERED
  // instead of an error; never pass that through as a result.
  if (data.artifacts?.[0]?.finishReason === "CONTENT_FILTERED") {
    throw new Error("nvidia content filtered");
  }
  const base64 = data.artifacts?.[0]?.base64;
  if (typeof base64 !== "string" || !base64) {
    throw new Error("nvidia empty image");
  }
  return base64;
}

export async function handleAiImage(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") return fail("只允许 POST。", 405);
  const userId = await requireUserId(request, env);
  if (!userId) return loginRequired();
  const minute = await enforceIpRateLimit(request, {
    capacity: 2,
    interval: "1m",
    key: `ai-image-minute:${userId}`,
  });
  if (minute) return fail("生图太频繁了，歇一分钟再试。", 429);
  const day = await enforceIpRateLimit(request, {
    capacity: 10,
    interval: "1d",
    key: `ai-image-day:${userId}`,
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
  if (!apiKey) {
    return fail(
      "生图待 NVIDIA 接入，暂时用不了。对话可以先用 Kilo 免费模型。",
      503,
    );
  }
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
      nativeSize: true,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "nvidia content filtered") {
      return fail(
        "上游把这张图过滤了（返回黑图已拦截）。换个描述再试，或过会儿再来。",
        502,
      );
    }
    return fail("生图暂时用不了，过会儿再试。", 502);
  }
}
