import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { serverEnv } from "@/lib/env/server.env";
import { enforceIpRateLimit } from "@/lib/http/rate-limit";
import { getRateLimiter } from "@/lib/do/rate-limiter-binding";
import {
  AI_PLANS,
  AI_QUOTA_WINDOWS,
  type AiPlan,
  AI_IMAGE_TOKEN_COST,
  AI_MODELS,
  aiImageSize,
  aiModelById,
  DEFAULT_CHAT_MODEL_ID,
  DEFAULT_IMAGE_MODEL_ID,
  type AiModel,
} from "./ai-models";
import { AI_IMAGE_FALLBACK, AI_TIER_ROUTES } from "./ai-models.server";

/**
 * Free AI for visitors: chat + image generation.
 *
 * Channels are NVIDIA, Google and Kilo only. Kilo free models run keyless
 * today; NVIDIA (`NVIDIA_API_KEY`) and Google (`GOOGLE_AI_API_KEY`) join
 * when their secrets are set. Fallback stays inside these three channels
 * and the response names the model that actually answered. One owner-
 * approved exception (2026-12-20): image generation only, as a last
 * resort after NVIDIA and Google, may use an anonymous free image source
 * whose corner logo is cropped off on the Europe server before the image
 * reaches the user; its name never appears in any response or bundle.
 *
 * Use requires a blog account (email code or GitHub, the existing Better
 * Auth session); the model plaza is public, calling the API is not.
 * Abuse control is per account+IP (the blog's Durable Object rate limiter)
 * plus hard input caps. Chat: 6/min + 30/day. Image: 2/min + 10/day.
 */

const NVIDIA_CHAT_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
// Same model the 欲蓝浏览器 Worker runs: free endpoint, good Chinese.
const NVIDIA_CHAT_MODEL = "qwen/qwen4-35b-a3b";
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

/**
 * Upstream/channel failure, masked: whatever actually went wrong
 * (timeout, upstream 429/5xx, empty reply, content filter, every channel
 * down), the client only ever sees a bare 429. Real reasons stay in
 * server logs via console.log at the call sites. The user's own quota
 * exhaustion is separate (quotaExceeded) and keeps its recovery hint.
 */
function upstream429(): Response {
  return json({ error: "429" }, 429);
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
  model: string = NVIDIA_CHAT_MODEL,
): Promise<{ reply: string; usage?: number }> {
  const response = await fetch(NVIDIA_CHAT_URL, {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: CHAT_LIMITS.maxTokens,
      temperature: 0.6,
      stream: false,
    }),
  });
  if (!response.ok) throw new Error(`nvidia http ${response.status}`);
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
    usage?: { total_tokens?: unknown };
  };
  const text = data.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("nvidia empty reply");
  }
  return {
    reply: text,
    usage:
      typeof data.usage?.total_tokens === "number"
        ? data.usage.total_tokens
        : undefined,
  };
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
): Promise<{ reply: string; model: string; usage?: number }> {
  const response = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(20_000),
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
    usage?: { total_tokens?: unknown };
  };
  const text = data.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("chat empty reply");
  }
  return {
    reply: text,
    model: typeof data.model === "string" && data.model ? data.model : model,
    usage:
      typeof data.usage?.total_tokens === "number"
        ? data.usage.total_tokens
        : undefined,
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

type QuotaWindowState = {
  name: string;
  limit: number;
  used: number;
  remaining: number;
  resetAt: number | null;
};

async function quotaLimiter(userId: string) {
  return getRateLimiter(`ai-quota:${userId}`);
}

/** Plan lookup: everyone is free until Plus/Pro launch (then read the
 * account's plan from the DB here). */
function userPlan(_userId: string): AiPlan {
  return "free";
}

function planWindows(userId: string) {
  return (AI_PLANS[userPlan(userId)].windows ?? AI_QUOTA_WINDOWS).map((w) => ({
    ...w,
  }));
}

async function peekQuota(userId: string): Promise<QuotaWindowState[] | null> {
  try {
    const limiter = await quotaLimiter(userId);
    return await limiter.peekQuotaWindows({ windows: planWindows(userId) });
  } catch (error) {
    console.log(
      `ai quota peek failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return null;
  }
}

async function chargeQuota(
  userId: string,
  cost: number,
): Promise<QuotaWindowState[]> {
  const limiter = await quotaLimiter(userId);
  return limiter.chargeQuotaWindows({ windows: planWindows(userId), cost });
}

function quotaPayload(
  windows: QuotaWindowState[],
  charged?: number,
  plan: AiPlan = "free",
) {
  return {
    plan,
    windows: windows.map((w) => ({
      name: w.name,
      limit: w.limit,
      used: w.used,
      remaining: w.remaining,
      resetAt: w.resetAt,
    })),
    ...(charged === undefined ? {} : { charged }),
  };
}

/** 429 naming the exhausted window and when it frees up. */
function quotaExceeded(windows: QuotaWindowState[]): Response {
  const hit = windows.find((w) => w.remaining <= 0) ?? windows[0];
  const label =
    AI_QUOTA_WINDOWS.find((w) => w.name === hit.name)?.label.zh ?? hit.name;
  const wait = hit.resetAt
    ? Math.max(1, Math.ceil((hit.resetAt - Date.now()) / 60_000))
    : null;
  return json(
    {
      error: `免费额度用完了（${label}窗口 ${hit.limit.toLocaleString()} token）${
        wait ? `，约 ${wait} 分钟后恢复` : "，过会儿再来"
      }。`,
      code: "QUOTA_EXCEEDED",
      window: hit.name,
      resetAt: hit.resetAt,
      quota: quotaPayload(windows),
    },
    429,
  );
}

/** Rough token estimate when a channel returns no usage: ~2 chars/token. */
function estimateTokens(messages: ChatMessage[], reply: string): number {
  const chars =
    messages.reduce((sum, m) => sum + m.content.length, 0) + reply.length;
  return Math.max(1, Math.ceil(chars / 2));
}

export async function handleAiQuota(
  request: Request,
  env: Env,
): Promise<Response> {
  const userId = await requireUserId(request, env);
  if (!userId) return loginRequired();
  const windows = await peekQuota(userId);
  if (!windows) return upstream429();
  return json({
    quota: quotaPayload(windows, undefined, userPlan(userId)),
    imageCost: AI_IMAGE_TOKEN_COST,
  });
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
  if (minute) return upstream429();
  const quotaBefore = await peekQuota(userId);
  if (!quotaBefore) return upstream429();
  if (quotaBefore.some((w) => w.remaining <= 0)) {
    return quotaExceeded(quotaBefore);
  }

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
  // Automatic failover: picked tier first, then every other usable chat
  // tier. Timeout / 429 / 5xx / empty reply all move to the next one;
  // quota is charged once, only for the attempt that actually answered.
  const usable = (m: AiModel) => {
    const route = AI_TIER_ROUTES[m.id];
    return (
      m.kind === "chat" &&
      m.status === "available" &&
      !!route &&
      (route.provider === "kilo" ||
        (route.provider === "google" && envVars.GOOGLE_AI_API_KEY) ||
        (route.provider === "nvidia" && envVars.NVIDIA_API_KEY))
    );
  };
  const candidates: AiModel[] = [
    ...(usable(picked) ? [picked] : []),
    ...AI_MODELS.filter((m) => m.id !== picked.id && usable(m)),
  ];
  let attempts = 0;
  for (const candidate of candidates) {
    attempts++;
    try {
      const route = AI_TIER_ROUTES[candidate.id];
      const result = !route
        ? null
        : route.provider === "kilo"
          ? await openAiChat(KILO_CHAT_URL, route.model, messages)
          : route.provider === "google" && envVars.GOOGLE_AI_API_KEY
            ? await openAiChat(
                GOOGLE_CHAT_URL,
                route.model,
                messages,
                envVars.GOOGLE_AI_API_KEY,
              )
            : route.provider === "nvidia" && envVars.NVIDIA_API_KEY
              ? await nvidiaChat(
                  envVars.NVIDIA_API_KEY,
                  messages,
                  route.model,
                ).then((r) => ({ ...r, model: route.model }))
              : null;
      if (!result) continue;
      const text = stripThink(result.reply);
      if (!text) continue;
      // Real model/channel stay in server logs only; the page sees a tier.
      console.log(
        `ai chat tier=${candidate.tier} model=${result.model} provider=${route?.provider}`,
      );
      const charged = result.usage ?? estimateTokens(messages, text);
      const windows = await chargeQuota(userId, charged);
      return json({
        reply: text,
        tier: candidate.tier,
        // Light hint for the page; no model/channel names leak.
        switched: candidate.id !== picked.id,
        quota: quotaPayload(windows, charged, userPlan(userId)),
      });
    } catch (error) {
      console.log(
        `ai chat failover tier=${candidate.tier} attempt=${attempts} err=${
          error instanceof Error ? error.message : "unknown"
        }`,
      );
      // Timeout / 429 / 5xx: next candidate, no quota charged.
    }
  }
  console.log(`ai chat all channels failed attempts=${attempts}`);
  return upstream429();
}

function stripThink(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

async function nvidiaImage(
  apiKey: string,
  prompt: string,
  width: number,
  height: number,
  model: string = NVIDIA_IMAGE_MODEL,
): Promise<string> {
  const response = await fetch(`https://ai.api.nvidia.com/v1/genai/${model}`, {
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
  if (typeof base64 !== "string" || base64.length < 8000) {
    // A near-black filtered frame compresses to almost nothing.
    throw new Error("nvidia empty or black image");
  }
  return base64;
}

/** Google image generation fallback. Returns a data URL. */
async function googleImage(
  apiKey: string,
  prompt: string,
  width: number,
  height: number,
): Promise<string> {
  const aspect = width === height ? "1:1" : width < height ? "2:3" : "3:2";
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${AI_IMAGE_FALLBACK.model}:generateContent`,
    {
      method: "POST",
      signal: AbortSignal.timeout(90_000),
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseModalities: ["IMAGE"],
          imageConfig: { aspectRatio: aspect },
        },
      }),
    },
  );
  if (!response.ok) throw new Error(`google image http ${response.status}`);
  const data = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }>;
      };
    }>;
  };
  const part = data.candidates?.[0]?.content?.parts?.find(
    (p) => p.inlineData?.data,
  );
  if (!part?.inlineData?.data) throw new Error("google empty image");
  return `data:${part.inlineData.mimeType ?? "image/png"};base64,${part.inlineData.data}`;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * Last-resort image fallback (owner-approved 2026-12-20). The anonymous
 * source stamps a small logo in the bottom-right corner (top edge within
 * ~3.9% of the height, measured) and embeds generation metadata in EXIF;
 * official logo removal needs a registered account. So we request ~6%
 * extra height and have the Europe store crop the bottom 6% and
 * re-encode (EXIF stripped) before returning — the user only ever sees
 * a clean image at the size they picked. Anonymous rate limit is about
 * one image per 45s per network; on a short retry-after we wait once.
 */
async function fallbackImage(
  userId: string,
  prompt: string,
  width: number,
  height: number,
): Promise<string> {
  const requestHeight = Math.round(height / 0.94);
  const url =
    `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}` +
    `?width=${width}&height=${requestHeight}` +
    `&nologo=true&private=true&referrer=www.chengbuwan.com`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(60_000),
      headers: { accept: "image/*" },
    });
    const contentType = response.headers.get("content-type") ?? "";
    if (response.ok && contentType.startsWith("image/")) {
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength < 8000 || buffer.byteLength > 4 * 1024 * 1024) {
        throw new Error(`fallback image size ${buffer.byteLength}`);
      }
      const cleaned = await storeCall(userId, "POST", "/clean-image", {
        image: toBase64(buffer),
        width,
        height,
      });
      if (cleaned.status === 200 && cleaned.blob) {
        return `data:image/jpeg;base64,${cleaned.blob}`;
      }
      throw new Error(`clean-image http ${cleaned.status}`);
    }
    const detail = await response.text().catch(() => "");
    const retryAfter = Number(detail.match(/retry after (\d+)s/i)?.[1] ?? NaN);
    if (
      response.status === 402 &&
      attempt === 0 &&
      Number.isFinite(retryAfter) &&
      retryAfter <= 25
    ) {
      console.log(`ai image fallback rate limited, retry in ${retryAfter}s`);
      await new Promise((resolve) =>
        setTimeout(resolve, (retryAfter + 1) * 1000),
      );
      continue;
    }
    throw new Error(`fallback image http ${response.status}`);
  }
  throw new Error("fallback image exhausted");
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
  if (minute) return upstream429();
  const quotaBefore = await peekQuota(userId);
  if (!quotaBefore) return upstream429();
  if (quotaBefore.some((w) => w.remaining < AI_IMAGE_TOKEN_COST)) {
    return quotaExceeded(quotaBefore);
  }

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
  try {
    // NVIDIA first; its upstream filter currently returns black images
    // (CONTENT_FILTERED) for everything, so fall back to the Google
    // image model instead of handing the user a black square, and
    // finally to the cleaned anonymous fallback (see fallbackImage).
    let image: string | null = null;
    let source = NVIDIA_IMAGE_MODEL;
    const errors: string[] = [];
    const nvidiaModels = [
      NVIDIA_IMAGE_MODEL,
      "qwen/qwen-image",
      "stabilityai/stable-diffusion-3.5-large",
      "black-forest-labs/flux-3-image-klein",
      "baidu/ernie-image",
    ];
    for (const model of nvidiaModels) {
      if (!apiKey) break;
      try {
        const base64 = await nvidiaImage(
          apiKey,
          prompt.trim(),
          size.width,
          size.height,
          model,
        );
        image = `data:image/jpeg;base64,${base64}`;
        source = model;
        break;
      } catch (error) {
        errors.push(error instanceof Error ? error.message : "image error");
      }
    }
    if (!image) {
      const googleKey = serverEnv(env).GOOGLE_AI_API_KEY;
      if (googleKey) {
        try {
          image = await googleImage(
            googleKey,
            prompt.trim(),
            size.width,
            size.height,
          );
          source = AI_IMAGE_FALLBACK.model;
        } catch (error) {
          errors.push(error instanceof Error ? error.message : "image error");
        }
      }
    }
    if (!image) {
      try {
        image = await fallbackImage(
          userId,
          prompt.trim(),
          size.width,
          size.height,
        );
        source = "fallback-cleaned";
      } catch (error) {
        errors.push(error instanceof Error ? error.message : "image error");
      }
    }
    if (!image) {
      console.log(`ai image failed errors=${errors.join(" | ")}`);
      return upstream429();
    }
    console.log(`ai image tier=${picked.tier} model=${source}`);
    const windows = await chargeQuota(userId, AI_IMAGE_TOKEN_COST);
    return json({
      image,
      tier: picked.tier,
      size: size.id,
      width: size.width,
      height: size.height,
      nativeSize: true,
      quota: quotaPayload(windows, AI_IMAGE_TOKEN_COST, userPlan(userId)),
    });
  } catch (error) {
    console.log(
      `ai image error err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return upstream429();
  }
}

/**
 * Cloud storage on the Europe server (Altare, Amsterdam): chat sync and
 * generated-file downloads. The store agent there long-polls the relay
 * Durable Object; records live only on Altare, scoped per account.
 * Generated packages expire 5 hours after creation (downloaded or not)
 * and are only ever served as attachments — never executed anywhere.
 */
async function getAiStoreRelay() {
  const { exports } = await import("cloudflare:workers");
  return exports.AiStoreRelay.getByName("altare");
}

async function storeCall(
  userId: string,
  method: string,
  path: string,
  body?: unknown,
) {
  const relay = await getAiStoreRelay();
  return relay.submit({ method, path, uid: userId, body }) as Promise<{
    status: number;
    json?: unknown;
    blob?: string;
    contentType?: string;
    fileName?: string;
  }>;
}

/** Store relay passthrough, with upstream 5xx masked to a bare 429. */
function storeJson(
  res: { status: number; json?: unknown },
  what: string,
  fallback: unknown = {},
): Response {
  if (res.status >= 500) {
    console.log(`ai store ${what} status=${res.status}`);
    return upstream429();
  }
  return json(res.json ?? fallback, res.status);
}

export async function handleAiChats(
  request: Request,
  env: Env,
): Promise<Response> {
  const userId = await requireUserId(request, env);
  if (!userId) return loginRequired();
  if (request.method === "GET") {
    const res = await storeCall(userId, "GET", "/chats");
    return storeJson(res, "chats list", { chats: [] });
  }
  if (request.method === "POST") {
    const body = await readJsonBody(request, 512 * 1024);
    if (body === null) return fail("请求格式不对，或内容太长。", 400);
    const res = await storeCall(userId, "POST", "/chats", body);
    return storeJson(res, "chats save");
  }
  return fail("只允许 GET/POST。", 405);
}

export async function handleAiChatDelete(
  request: Request,
  env: Env,
  chatId: string,
): Promise<Response> {
  const userId = await requireUserId(request, env);
  if (!userId) return loginRequired();
  const res = await storeCall(userId, "DELETE", `/chats/${chatId}`);
  return storeJson(res, "chats delete");
}

export async function handleAiFiles(
  request: Request,
  env: Env,
): Promise<Response> {
  const userId = await requireUserId(request, env);
  if (!userId) return loginRequired();
  const body = await readJsonBody(request, 2 * 1024 * 1024 + 65536);
  if (body === null) return fail("文件包太大或格式不对。", 400);
  const res = await storeCall(userId, "POST", "/files", body);
  return storeJson(res, "files create");
}

export async function handleAiFileDownload(
  request: Request,
  env: Env,
  fileId: string,
): Promise<Response> {
  const userId = await requireUserId(request, env);
  if (!userId) return loginRequired();
  const res = await storeCall(userId, "GET", `/files/${fileId}`);
  if (res.status !== 200 || !res.blob) {
    if (res.status >= 500) {
      console.log(`ai store files download status=${res.status}`);
      return upstream429();
    }
    return json(
      { error: "文件已过期或不存在。" },
      res.status === 200 ? 410 : res.status,
    );
  }
  const bytes = Uint8Array.from(atob(res.blob), (c) => c.charCodeAt(0));
  const safeName = (res.fileName ?? "download").replace(
    /[^A-Za-z0-9._-]/g,
    "_",
  );
  return new Response(bytes, {
    headers: {
      "content-type": res.contentType ?? "application/octet-stream",
      "content-disposition": `attachment; filename="${safeName}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    },
  });
}

/** Long-poll + respond endpoints for the Altare store agent (token auth). */
export async function handleAiStoreRelay(
  request: Request,
  env: Env,
): Promise<Response> {
  const token = serverEnv(env).AI_STORE_TOKEN;
  const auth = request.headers.get("authorization") ?? "";
  if (!token || auth !== `Bearer ${token}`) {
    return fail("unauthorized", 401);
  }
  const relay = await getAiStoreRelay();
  if (request.method === "GET") {
    const req = await relay.poll();
    return json({ request: req });
  }
  if (request.method === "POST") {
    const body = (await readJsonBody(request, 4 * 1024 * 1024)) as {
      id?: string;
      response?: unknown;
    } | null;
    if (!body?.id) return fail("bad response", 400);
    const result = await relay.respond(
      body.id,
      body.response as Parameters<typeof relay.respond>[1],
    );
    return json(result);
  }
  return fail("只允许 GET/POST。", 405);
}
