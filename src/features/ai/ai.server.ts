import { and, desc, eq, isNull } from "drizzle-orm";
import { getAuth } from "@/lib/auth/auth.server";
import { user as userTable } from "@/lib/db/schema/auth.table";
import { aiApiKey } from "@/lib/db/schema/ai-api-keys.table";
import { hostingMeta } from "@/lib/db/schema/hosting.table";

import { getDb } from "@/lib/db";
import { serverEnv } from "@/lib/env/server.env";
import { enforceIpRateLimit, enforceRateLimit } from "@/lib/http/rate-limit";
import { getRateLimiter } from "@/lib/do/rate-limiter-binding";
import {
  type AiPlan,
  type AiQuotaWindow,
  AI_IMAGE_TOKEN_COST,
  AI_MODELS,
  aiImageSize,
  aiModelById,
  estimateChatReserve,
  estimateTokenCount,
  DEFAULT_CHAT_MODEL_ID,
  DEFAULT_IMAGE_MODEL_ID,
  type AiModel,
} from "./ai-models";
import {
  AI_IMAGE_FALLBACK,
  AI_TIER_ROUTES,
  withCbwIdentity,
} from "./ai-models.server";
import {
  AI_TOOLS_SYSTEM,
  aiToolByName,
  describeToolCall,
  executeAiTool,
  parseToolCall,
  signPendingTool,
  summarizeToolResult,
  toolResultText,
  verifyPendingTool,
} from "./ai-tools.server";
import { extractReasoning, type AiStep } from "./ai-steps";
import {
  PACKAGE_SYSTEM,
  packageLooksIncomplete,
  parsePackage,
  wantsInlineCode,
} from "./ai-package";

/**
 * Free AI for visitors: chat + image generation.
 *
 * Channels are NVIDIA, Google, Kilo, BlockRun and Cloudflare Workers AI only. Kilo and BlockRun
 * free models run keyless today; NVIDIA (`NVIDIA_API_KEY`) and Google
 * (`GOOGLE_AI_API_KEY`) join when their secrets are set, and Workers AI
 * image generation calls a separate Cloudflare account's daily free
 * Neuron allocation over the REST API (`CF_AI_ACCOUNT_ID` +
 * `CF_AI_API_TOKEN`; deliberately no `AI` binding, so this Worker's
 * own account allocation is never spent). Fallback stays
 * inside these channels and the response names the tier that answered.
 * One owner-approved exception (2026-12-20): image generation only, as a
 * last resort after the named channels, may use an anonymous free source
 * whose corner logo is cropped off on the Europe server before the image
 * reaches the user; its name never appears in any response or bundle.
 *
 * Use requires a blog account (email code or GitHub, the existing Better
 * Auth session); the model plaza is public, calling the API is not.
 * Abuse control (2026-12-20 hardening): minute limits key by user id
 * first (rotating IPs cannot reset them; a generous per-IP cap is
 * secondary), quota is reserved atomically in the per-user Durable
 * Object before any upstream call and settled at the actual cost
 * afterwards (failure paths settle at a minimum charge, image prompt
 * translation is billed into the image), and in-flight concurrency is
 * capped (chat 2, image 1) by the same reservation. Chat: 6/min.
 * Image: 2/min. Files/chats endpoints are per-user rate limited too.
 */

const NVIDIA_CHAT_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
// Same model the 欲蓝浏览器 Worker runs: free endpoint, good Chinese.
const NVIDIA_CHAT_MODEL = "qwen/qwen4-35b-a3b";
const CF_IMAGE_MODEL = "@cf/black-forest-labs/flux-2-klein-9b";
const CF_IMAGE_FALLBACK_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";

const CHAT_LIMITS = {
  bodyBytes: 32 * 1024,
  messages: 20,
  eachChars: 4000,
  totalChars: 12000,
  // 1024 truncated every real HTML page mid-file (owner report
  // 2026-12-20). 8192 fits a full single-file page on the non-reasoning
  // tiers; reasoning tiers can still burn most of it thinking, so
  // handleAiChat auto-continues truncated replies (see looksIncomplete).
  maxTokens: 8192,
  maxContinuations: 3,
};

/** Prepended upstream only; conditional so normal chat is unaffected. */
const COMPLETENESS_SYSTEM =
  "When asked to produce code or a web page, output the complete file in one go: no ellipsis, no omitted sections, no placeholder comments like 'rest of the code here'. Close every tag and code fence; an HTML file ends with </html>.";

/** Identity guard (2026-12-31): a fallback model claimed to be Claude. */
const IDENTITY_SYSTEM =
  "你是 chengbuwan blog 的 AI 助手。底层模型会按档位和可用性切换，界面上显示的模型名就是当前模型。被问到你是谁、什么模型时，如实按界面显示的模型名回答；不知道就说不确定。不要自称 Claude、Anthropic、ChatGPT 或其他未在界面显示的模型或公司。";

const CONTINUE_INSTRUCTION =
  "上面的回复被截断了。请从断点处直接继续输出剩余内容：不要重复已经输出的部分，不要解释，不要道歉；如果断在代码块中间，直接续写代码并在结尾闭合代码块；如果断在 ===FILE: 文件块中间，续写完该文件并以 ===END FILE=== 结尾，后面还有文件就继续按格式输出，最后补简短说明；HTML 必须以 </html> 结尾。";

/**
 * A reply is incomplete when the channel says it hit the token cap, a
 * code fence never closed, or an HTML document opened but never closed.
 */
function looksIncomplete(text: string, finishReason?: string): boolean {
  if (finishReason === "length") return true;
  if (packageLooksIncomplete(text)) return true;
  const fences = text.match(/^```/gm)?.length ?? 0;
  if (fences % 2 === 1) return true;
  if (/<!doctype html|<html[\s>]/i.test(text) && !/<\/html\s*>/i.test(text)) {
    return true;
  }
  return false;
}
const IMAGE_PROMPT_CHARS = 1000;

/** In-flight caps per account, enforced by the quota reservation. */
const CHAT_MAX_CONCURRENT = 2;
const IMAGE_MAX_CONCURRENT = 1;
/**
 * Reservation lifetime. Must outlive the slowest legitimate request
 * (chat failover + continuations, image fallback queueing); if the
 * Worker dies mid-request the slot and hold free themselves at expiry,
 * and a late settle still charges the actual cost.
 */
const CHAT_RESERVATION_TTL_MS = 15 * 60_000;
// Image worst case stacks translation + five NVIDIA attempts + Google
// + the queued fallback fetch, each with its own long timeout.
const IMAGE_RESERVATION_TTL_MS = 20 * 60_000;
/**
 * Near-quota chat may reserve partially when at least this much
 * remains (see planReserve); below it the request is refused up front
 * instead of generating first and discovering the overrun after.
 */
const CHAT_MIN_PARTIAL_RESERVE = 2_000;
/** Extra held for CJK image prompts, covering prompt translation. */
const IMAGE_TRANSLATION_RESERVE = 800;
/**
 * Minimum settlement for a failed upstream attempt. A fast refusal
 * (upstream 429/5xx) generated nothing and costs the floor; an attempt
 * that ran long (timeout mid-generation) almost certainly burned
 * tokens upstream, so it costs more. Either way failure is never free,
 * which closes timeout-and-retry farming.
 */
const FAIL_CHARGE_FAST = 100;
const FAIL_CHARGE_SLOW = 500;
const FAIL_SLOW_MS = 15_000;

function failCharge(elapsedMs: number): number {
  return elapsedMs >= FAIL_SLOW_MS ? FAIL_CHARGE_SLOW : FAIL_CHARGE_FAST;
}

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

/** OpenAI-shaped error for the public /v1 API. */
function openAiError(
  message: string,
  status: number,
  type = "invalid_request_error",
): Response {
  return json({ error: { message, type, code: null } }, status);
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

interface MessageLimits {
  messages: number;
  eachChars: number;
  totalChars: number;
}
function cleanMessages(
  body: unknown,
  limits: MessageLimits = CHAT_LIMITS,
): ChatMessage[] | Response {
  const raw =
    body && typeof body === "object"
      ? (body as { messages?: unknown }).messages
      : undefined;
  if (!Array.isArray(raw) || raw.length === 0) {
    return fail("先说点什么吧。", 400);
  }
  if (raw.length > limits.messages) {
    return fail("对话太长了，清空重开一个话题再试。", 400);
  }
  const clean: ChatMessage[] = [];
  let total = 0;
  for (const item of raw) {
    const role =
      item && typeof item === "object"
        ? (item as { role?: unknown }).role
        : undefined;
    const rawContent =
      item && typeof item === "object"
        ? (item as { content?: unknown }).content
        : undefined;
    // OpenAI clients may send content as parts; keep the text parts.
    const content =
      typeof rawContent === "string"
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent
              .map((part) =>
                part &&
                typeof part === "object" &&
                typeof (part as { text?: unknown }).text === "string"
                  ? (part as { text: string }).text
                  : "",
              )
              .join("")
          : "";
    if (!content.trim()) continue;
    if (content.length > limits.eachChars) {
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
  if (total > limits.totalChars) {
    return fail("内容总长超限，清空重开再试。", 413);
  }
  return clean;
}

interface ChatCallOptions {
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

async function nvidiaChat(
  apiKey: string,
  messages: ChatMessage[],
  model: string = NVIDIA_CHAT_MODEL,
  options: ChatCallOptions = {},
): Promise<{
  reply: string;
  usage?: number;
  finishReason?: string;
  reasoning?: string;
}> {
  const response = await fetch(NVIDIA_CHAT_URL, {
    method: "POST",
    // A full HTML page at 8192 tokens takes well over 20s to generate.
    signal: AbortSignal.timeout(options.timeoutMs ?? 120_000),
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: options.maxTokens ?? CHAT_LIMITS.maxTokens,
      temperature: options.temperature ?? 0.6,
      stream: false,
    }),
  });
  if (!response.ok) throw new Error(`nvidia http ${response.status}`);
  const data = (await response.json()) as {
    choices?: Array<{
      message?: { content?: unknown } & Record<string, unknown>;
      finish_reason?: unknown;
    }>;
    usage?: { total_tokens?: unknown };
  };
  const text = data.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("nvidia empty reply");
  }
  return {
    reply: text,
    reasoning: extractReasoning(data.choices?.[0]?.message, text),
    usage:
      typeof data.usage?.total_tokens === "number"
        ? data.usage.total_tokens
        : undefined,
    finishReason:
      typeof data.choices?.[0]?.finish_reason === "string"
        ? data.choices[0].finish_reason
        : undefined,
  };
}

/**
 * cbw-1-0.6b: the owner's own 0.6B fine-tune, self-hosted with
 * llama-server on the Europe (Altare) box. Reached only through the
 * hosting origin's authenticated admin channel (same tunnel + token
 * as hosting), so the model port never faces the public internet.
 * Output is capped small: ~1.25 vCPU generates slowly.
 */
async function cbwChat(
  env: Env,
  messages: ChatMessage[],
  options: ChatCallOptions = {},
  model = "cbw-1-0.6b",
): Promise<{
  reply: string;
  model: string;
  usage?: number;
  finishReason?: string;
  reasoning?: string;
}> {
  const token = serverEnv(env).AI_STORE_TOKEN;
  const db = getDb(env);
  const row = await db.query.hostingMeta.findFirst({
    where: eq(hostingMeta.key, "tunnel_url"),
  });
  if (!token || !row?.value) throw new Error("cbw origin unavailable");
  const response = await fetch(`${row.value}/__admin/ai-chat`, {
    method: "POST",
    signal: AbortSignal.timeout(options.timeoutMs ?? 90_000),
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      // Identity guard: without it the fine-tune calls itself Qwen.
      messages: withCbwIdentity(messages, model),
      model,
      maxTokens: Math.min(options.maxTokens ?? 512, 512),
      temperature: options.temperature ?? 0.6,
    }),
  });
  if (!response.ok) throw new Error(`cbw http ${response.status}`);
  const data = (await response.json()) as {
    choices?: Array<{
      message?: { content?: unknown } & Record<string, unknown>;
      finish_reason?: unknown;
    }>;
    usage?: { total_tokens?: unknown };
  };
  // Yusea-v1-Flash (R1-distill base) may return the whole answer in
  // reasoning_content with content empty; promote it as the reply.
  const rawText = data.choices?.[0]?.message?.content;
  const text =
    typeof rawText === "string" && rawText.trim()
      ? rawText
      : extractReasoning(data.choices?.[0]?.message, "");
  if (!text || !text.trim()) {
    throw new Error("cbw empty reply");
  }
  return {
    reply: text,
    reasoning: extractReasoning(data.choices?.[0]?.message, text),
    model,
    usage:
      typeof data.usage?.total_tokens === "number"
        ? data.usage.total_tokens
        : undefined,
    finishReason:
      typeof data.choices?.[0]?.finish_reason === "string"
        ? data.choices[0].finish_reason
        : undefined,
  };
}

const KILO_CHAT_URL = "https://ai-gateway.kilo.ai/api/v1/chat/completions";
const BLOCKRUN_CHAT_URL = "https://blockrun.ai/api/v1/chat/completions";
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
  options: ChatCallOptions = {},
): Promise<{
  reply: string;
  model: string;
  usage?: number;
  finishReason?: string;
  reasoning?: string;
}> {
  const response = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(options.timeoutMs ?? 120_000),
    headers: {
      "content-type": "application/json",
      ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: options.maxTokens ?? CHAT_LIMITS.maxTokens,
      temperature: options.temperature ?? 0.6,
      stream: false,
    }),
  });
  if (!response.ok) throw new Error(`chat http ${response.status}`);
  const data = (await response.json()) as {
    model?: unknown;
    choices?: Array<{
      message?: { content?: unknown } & Record<string, unknown>;
      finish_reason?: unknown;
    }>;
    usage?: { total_tokens?: unknown };
  };
  const text = data.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim()) {
    throw new Error("chat empty reply");
  }
  return {
    reply: text,
    reasoning: extractReasoning(data.choices?.[0]?.message, text),
    model: typeof data.model === "string" && data.model ? data.model : model,
    usage:
      typeof data.usage?.total_tokens === "number"
        ? data.usage.total_tokens
        : undefined,
    finishReason:
      typeof data.choices?.[0]?.finish_reason === "string"
        ? data.choices[0].finish_reason
        : undefined,
  };
}

/**
 * Signed-in user id, null when signed out, or the ban refusal when the
 * account is banned. The ban is read from the database, not the session,
 * so it bites at once even while a session cookie cache is still warm.
 * Unlike upstream failures this message is shown to the user as-is.
 *
 * With `allowBearer`, an OAuth access token (欲蓝浏览器， scope `ai`) also
 * signs the request in, against the same account and the same quota. A
 * Bearer token that is present but bad is refused outright rather than
 * falling back to the cookie. Chat-sync and file endpoints stay
 * cookie-only.
 */
async function requireUserId(
  request: Request,
  env: Env,
  options: { allowBearer?: boolean } = {},
): Promise<string | Response | null> {
  if (options.allowBearer) {
    const { authenticateBearer } =
      await import("@/features/oauth/oauth.server");
    const bearer = await authenticateBearer(request, env, "ai");
    if (bearer) {
      return "response" in bearer ? bearer.response : bearer.userId;
    }
  }
  try {
    const db = getDb(env);
    const auth = getAuth({ db, env });
    const session = await auth.api.getSession({ headers: request.headers });
    const userId = session?.user?.id;
    if (!userId) return null;
    const row = await db.query.user.findFirst({
      where: eq(userTable.id, userId),
      columns: { banned: true, banReason: true, banExpires: true },
    });
    if (
      row?.banned &&
      !(row.banExpires && row.banExpires.getTime() < Date.now())
    ) {
      const reason = row.banReason?.trim() || "违反服务条款";
      return json(
        {
          error: `您的账号已被封禁。理由：${reason}`,
          code: "BANNED_USER",
        },
        403,
      );
    }
    return userId;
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

/**
 * Cloud-model content classification for paid hosting publishes (the
 * fast moderation lane). Same prompt and category set as the local
 * model on the Europe server; thresholds are applied by the caller,
 * identically. Tries the existing /ai channels server-side and never
 * names them to the user. Null = every channel failed, caller falls
 * back to local/manual review — never a default pass.
 */
export async function classifyModerationText(
  env: Env,
  text: string,
): Promise<{ cat: string; conf: number } | null> {
  const envVars = serverEnv(env);
  const messages: ChatMessage[] = [
    {
      role: "system",
      content:
        "你是网站内容审核员。判断文本类别，只输出JSON:" +
        '{"cat":"normal|porn|gambling|fraud|illegal|unsure","conf":0到1}。' +
        "porn=涉黄色情，gambling=赌博博彩，fraud=诈骗钓鱼仿冒，" +
        "illegal=其他违法（毒品枪支黑产侵权等），normal=正常内容，拿不准用unsure。",
    },
    { role: "user", content: text.slice(0, 1600) },
  ];
  const options: ChatCallOptions = {
    // Reasoning models burn tokens thinking before the JSON verdict;
    // 60 left the reply empty and every channel "failed" (2026-12-22).
    maxTokens: 600,
    temperature: 0,
    timeoutMs: 25_000,
  };
  const attempts: Array<() => Promise<{ reply: string }>> = [];
  if (envVars.NVIDIA_API_KEY) {
    const key = envVars.NVIDIA_API_KEY;
    attempts.push(() => nvidiaChat(key, messages, NVIDIA_CHAT_MODEL, options));
  }
  if (envVars.GOOGLE_AI_API_KEY) {
    const key = envVars.GOOGLE_AI_API_KEY;
    attempts.push(() =>
      openAiChat(
        GOOGLE_CHAT_URL,
        AI_TIER_ROUTES["tier-lite"].model,
        messages,
        key,
        options,
      ),
    );
  }
  attempts.push(() =>
    openAiChat(
      KILO_CHAT_URL,
      AI_TIER_ROUTES["tier-fast"].model,
      messages,
      undefined,
      options,
    ),
  );
  // Vote across channels: an unsure / low-confidence answer does not
  // end the judging — the next channel gets its say, and only a
  // decisive verdict (normal ≥0.4, violation ≥0.7) returns early.
  // Manual review is for when every channel truly cannot tell.
  let best: { cat: string; conf: number } | null = null;
  for (const attempt of attempts) {
    try {
      const { reply } = await attempt();
      const match = /\{[^}]+\}/.exec(reply);
      if (!match) continue;
      const parsed = JSON.parse(match[0]) as { cat?: unknown; conf?: unknown };
      const cat =
        typeof parsed.cat === "string" &&
        ["normal", "porn", "gambling", "fraud", "illegal", "unsure"].includes(
          parsed.cat,
        )
          ? parsed.cat
          : "unsure";
      const conf =
        typeof parsed.conf === "number" && Number.isFinite(parsed.conf)
          ? Math.min(1, Math.max(0, parsed.conf))
          : 0;
      if (cat === "normal" && conf >= 0.4) return { cat, conf };
      if (cat !== "normal" && cat !== "unsure" && conf >= 0.7)
        return { cat, conf };
      // Keep the most informative non-decisive answer: a violation
      // suspicion outranks unsure, higher confidence outranks lower.
      const rank = (v: { cat: string; conf: number }) =>
        (v.cat !== "unsure" && v.cat !== "normal"
          ? 2
          : v.cat === "normal"
            ? 1
            : 0) + v.conf;
      if (!best || rank({ cat, conf }) > rank(best)) best = { cat, conf };
    } catch (error) {
      console.log(
        `moderation classify failed err=${error instanceof Error ? error.message : "unknown"}`,
      );
    }
  }
  return best;
}

async function quotaLimiter(userId: string) {
  return getRateLimiter(`ai-quota:${userId}`);
}

/**
 * Plan + quota windows in force for this account, from subscriptions
 * (/pricing): an expired Plus/Pro falls back to free at this judgement
 * point, and per-plan limits are the admin-configured ones.
 */
interface QuotaContext {
  plan: AiPlan;
  expiresAt: number | null;
  windows: AiQuotaWindow[];
}

async function quotaContext(env: Env, userId: string): Promise<QuotaContext> {
  const { resolveAiQuota } = await import("@/features/billing/billing.server");
  return resolveAiQuota(env, userId);
}

async function peekQuota(
  userId: string,
  context: QuotaContext,
): Promise<QuotaWindowState[] | null> {
  try {
    const limiter = await quotaLimiter(userId);
    return await limiter.peekQuotaWindows({ windows: context.windows });
  } catch (error) {
    console.log(
      `ai quota peek failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return null;
  }
}

interface QuotaReservationHandle {
  id: string;
  held: number;
}

type ReserveOutcome =
  | { ok: true; reservation: QuotaReservationHandle }
  | { ok: false; response: Response };

/**
 * Reserve quota + a concurrency slot before generating. Refusals are
 * the quota 429 (with its recovery hint) or a plain concurrency 429;
 * a limiter failure masks to the bare upstream 429 like everything
 * else that is not the user's own quota.
 */
async function reserveQuota(
  userId: string,
  context: QuotaContext,
  options: {
    amount: number;
    kind: "chat" | "image";
    maxConcurrent: number;
    ttlMs: number;
    minPartial: number;
    openAi?: boolean;
  },
): Promise<ReserveOutcome> {
  try {
    const limiter = await quotaLimiter(userId);
    const result = await limiter.reserveQuota({
      windows: context.windows,
      amount: options.amount,
      kind: options.kind,
      maxConcurrent: options.maxConcurrent,
      ttlMs: options.ttlMs,
      minPartial: options.minPartial,
    });
    if (result.ok) {
      return {
        ok: true,
        reservation: { id: result.reservationId, held: result.held },
      };
    }
    if (result.reason === "concurrency") {
      return {
        ok: false,
        response: options.openAi
          ? openAiError(
              "同时进行的请求太多了，等前面的完成再试。",
              429,
              "rate_limit_error",
            )
          : json(
              {
                error: "同时进行的请求太多了，等前面的完成再试。",
                code: "CONCURRENT_LIMIT",
              },
              429,
            ),
      };
    }
    return {
      ok: false,
      response: quotaExceeded(result.windows, context, options.openAi),
    };
  } catch (error) {
    console.log(
      `ai quota reserve failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return {
      ok: false,
      response: options.openAi
        ? openAiError("429", 429, "rate_limit_error")
        : upstream429(),
    };
  }
}

/**
 * Grow the hold before an extra upstream call (continuation/failover).
 * Returns false when nothing more can be held; partial growth still
 * returns true — the caller decides whether to proceed.
 */
async function extendReservation(
  userId: string,
  context: QuotaContext,
  reservation: QuotaReservationHandle,
  extra: number,
  ttlMs: number,
): Promise<boolean> {
  if (extra <= 0) return true;
  try {
    const limiter = await quotaLimiter(userId);
    const result = await limiter.extendQuotaReservation({
      windows: context.windows,
      reservationId: reservation.id,
      extra,
      ttlMs,
    });
    if (result.ok) reservation.held = result.held;
    return result.ok;
  } catch (error) {
    console.log(
      `ai quota extend failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return false;
  }
}

/**
 * Settle at the actual cost and release the slot. Never throws: if the
 * limiter is unreachable the hold expires on its own (TTL) and the
 * user still gets their reply; the miss is logged.
 */
async function settleQuota(
  userId: string,
  context: QuotaContext,
  reservation: QuotaReservationHandle,
  actual: number,
): Promise<{ windows: QuotaWindowState[]; charged: number } | null> {
  try {
    const limiter = await quotaLimiter(userId);
    return await limiter.settleQuota({
      windows: context.windows,
      reservationId: reservation.id,
      actual,
    });
  } catch (error) {
    console.log(
      `ai quota settle failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return null;
  }
}

function quotaPayload(
  windows: QuotaWindowState[],
  charged?: number,
  context?: QuotaContext,
) {
  return {
    plan: context?.plan ?? "free",
    planExpiresAt: context?.expiresAt ?? null,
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

/**
 * 429 naming the tightest window and when it frees up. Also used when
 * a reservation is refused with some quota left: then the message says
 * what remains instead of claiming the quota is exhausted.
 */
function quotaExceeded(
  windows: QuotaWindowState[],
  context: QuotaContext,
  openAi = false,
): Response {
  const hit =
    windows.find((w) => w.remaining <= 0) ??
    [...windows].sort((a, b) => a.remaining - b.remaining)[0];
  const label =
    context.windows.find((w) => w.name === hit.name)?.label.zh ?? hit.name;
  const wait = hit.resetAt
    ? Math.max(1, Math.ceil((hit.resetAt - Date.now()) / 60_000))
    : null;
  const planName =
    context.plan === "free"
      ? "免费额度"
      : `${context.plan === "go" ? "Go" : context.plan === "plus" ? "Plus" : "Pro"} 额度`;
  const detail =
    hit.remaining > 0
      ? `${label}窗口只剩 ${hit.remaining.toLocaleString()} token，不够这次请求`
      : `${label}窗口 ${hit.limit.toLocaleString()} token 用完了`;
  const message = `${planName}不足（${detail}）${
    wait ? `，约 ${wait} 分钟后恢复` : "，过会儿再来"
  }。`;
  if (openAi) return openAiError(message, 429, "insufficient_quota");
  return json(
    {
      error: message,
      code: "QUOTA_EXCEEDED",
      window: hit.name,
      resetAt: hit.resetAt,
      quota: quotaPayload(windows, undefined, context),
    },
    429,
  );
}

/** Token estimate when a channel returns no usage (CJK-aware). */
function estimateTokens(messages: ChatMessage[], reply: string): number {
  return (
    messages.reduce((sum, m) => sum + estimateTokenCount(m.content), 0) +
    estimateTokenCount(reply)
  );
}

function messagesText(messages: ChatMessage[]): string {
  return messages.map((m) => m.content).join("\n");
}

export async function handleAiQuota(
  request: Request,
  env: Env,
): Promise<Response> {
  const userId = await requireUserId(request, env, { allowBearer: true });
  if (typeof userId !== "string") return userId ?? loginRequired();
  const context = await quotaContext(env, userId);
  const windows = await peekQuota(userId, context);
  if (!windows) return upstream429();
  return json({
    quota: quotaPayload(windows, undefined, context),
    imageCost: AI_IMAGE_TOKEN_COST,
  });
}

function loginRequired(): Response {
  return json({ error: "请先登录再使用。", code: "LOGIN_REQUIRED" }, 401);
}

/* ------------------------------------------------------------------ */
/* Public OpenAI-compatible API (/v1/*), owner direction 2026-12-27.  */
/* Users issue their own keys in the profile (AI API tab); only the    */
/* SHA-256 hash is stored. Calls share the /ai quota, rate limits,    */
/* failover chain and ban checks. Model ids are the concrete names    */
/* from ai-models.ts (apiModel).                                      */
/* ------------------------------------------------------------------ */

const AI_KEY_PREFIX = "sk-cbw-";
const AI_KEY_MAX_ACTIVE = 5;

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function openAiChatResponse(options: {
  reply: string;
  model: string;
  charged: number;
  incomplete: boolean;
  stream: boolean;
}): Response {
  const id = `chatcmpl-${crypto.randomUUID().replaceAll("-", "")}`;
  const created = Math.floor(Date.now() / 1000);
  const finishReason = options.incomplete ? "length" : "stop";
  if (!options.stream) {
    return json({
      id,
      object: "chat.completion",
      created,
      model: options.model,
      choices: [
        {
          index: 0,
          message: { role: "assistant", content: options.reply },
          finish_reason: finishReason,
        },
      ],
      usage: {
        prompt_tokens: 0,
        completion_tokens: options.charged,
        total_tokens: options.charged,
      },
    });
  }
  // Generation is not streamed upstream; emit the finished reply as
  // SSE chunks so OpenAI clients with stream:true still work.
  const chunk = (delta: Record<string, unknown>, finish: string | null) =>
    `data: ${JSON.stringify({
      id,
      object: "chat.completion.chunk",
      created,
      model: options.model,
      choices: [{ index: 0, delta, finish_reason: finish }],
    })}\n\n`;
  const pieces: string[] = [chunk({ role: "assistant", content: "" }, null)];
  for (let i = 0; i < options.reply.length; i += 64) {
    pieces.push(chunk({ content: options.reply.slice(i, i + 64) }, null));
  }
  pieces.push(chunk({}, finishReason), "data: [DONE]\n\n");
  return new Response(pieces.join(""), {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

/** Bearer AI-key auth for /v1; returns userId or an OpenAI error. */
async function requireAiKeyUser(
  request: Request,
  env: Env,
): Promise<string | Response> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token.startsWith(AI_KEY_PREFIX)) {
    return openAiError(
      "缺少 API Key：在博客个人中心「AI API」生成后用 Authorization: Bearer <key> 调用。",
      401,
      "authentication_error",
    );
  }
  const db = getDb(env);
  const row = await db.query.aiApiKey.findFirst({
    where: eq(aiApiKey.keyHash, await sha256Hex(token)),
  });
  if (!row || row.revokedAt) {
    return openAiError("API Key 无效或已吊销。", 401, "authentication_error");
  }
  const owner = await db.query.user.findFirst({
    where: eq(userTable.id, row.userId),
    columns: { banned: true, banReason: true, banExpires: true },
  });
  if (
    owner?.banned &&
    !(owner.banExpires && owner.banExpires.getTime() < Date.now())
  ) {
    return openAiError(
      `账号已被封禁。理由：${owner.banReason?.trim() || "违反服务条款"}`,
      403,
      "permission_error",
    );
  }
  // Best-effort last-used stamp; never blocks the call.
  void db
    .update(aiApiKey)
    .set({ lastUsedAt: new Date() })
    .where(eq(aiApiKey.id, row.id))
    .catch(() => {});
  return row.userId;
}

export async function handleOpenAiModels(
  request: Request,
  env: Env,
): Promise<Response> {
  const userId = await requireAiKeyUser(request, env);
  if (typeof userId !== "string") return userId;
  return json({
    object: "list",
    data: AI_MODELS.filter((m) => m.kind === "chat").map((m) => ({
      id: m.apiModel,
      object: "model",
      created: 0,
      owned_by: "chengbuwan",
    })),
  });
}

export async function handleOpenAiChat(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") return openAiError("只允许 POST。", 405);
  const userId = await requireAiKeyUser(request, env);
  if (typeof userId !== "string") return userId;
  return runAiChat(request, env, userId, true);
}

/**
 * Profile key management (cookie session only): GET list, POST create
 * (plaintext returned once), DELETE ?id= revoke.
 */
export async function handleAiKeys(
  request: Request,
  env: Env,
): Promise<Response> {
  const userId = await requireUserId(request, env);
  if (typeof userId !== "string") return userId ?? loginRequired();
  const db = getDb(env);
  if (request.method === "GET") {
    const rows = await db.query.aiApiKey.findMany({
      where: eq(aiApiKey.userId, userId),
      orderBy: desc(aiApiKey.createdAt),
    });
    return json({
      keys: rows.map((r) => ({
        id: r.id,
        name: r.name,
        prefix: r.keyPrefix,
        createdAt: r.createdAt.getTime(),
        lastUsedAt: r.lastUsedAt?.getTime() ?? null,
        revoked: !!r.revokedAt,
      })),
      maxActive: AI_KEY_MAX_ACTIVE,
    });
  }
  if (request.method === "POST") {
    const body = (await readJsonBody(request, 4096)) as {
      name?: unknown;
    } | null;
    const name =
      typeof body?.name === "string" && body.name.trim()
        ? body.name.trim().slice(0, 40)
        : "AI API Key";
    const active = await db.query.aiApiKey.findMany({
      where: and(eq(aiApiKey.userId, userId), isNull(aiApiKey.revokedAt)),
      columns: { id: true },
    });
    if (active.length >= AI_KEY_MAX_ACTIVE) {
      return fail(`最多 ${AI_KEY_MAX_ACTIVE} 个有效 Key，先吊销一个。`, 409);
    }
    const secret = [...crypto.getRandomValues(new Uint8Array(24))]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const key = `${AI_KEY_PREFIX}${secret}`;
    const id = crypto.randomUUID();
    await db.insert(aiApiKey).values({
      id,
      userId,
      name,
      keyHash: await sha256Hex(key),
      keyPrefix: key.slice(0, 12),
    });
    return json({ id, name, key });
  }
  if (request.method === "DELETE") {
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return fail("缺少 id。", 400);
    await db
      .update(aiApiKey)
      .set({ revokedAt: new Date() })
      .where(and(eq(aiApiKey.id, id), eq(aiApiKey.userId, userId)));
    return json({ ok: true });
  }
  return fail("只允许 GET/POST/DELETE。", 405);
}

export async function handleAiChat(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") return fail("只允许 POST。", 405);
  const userId = await requireUserId(request, env, { allowBearer: true });
  if (typeof userId !== "string") return userId ?? loginRequired();
  // Write-tool confirmation: the signed token binds user + call + expiry;
  // only this user tapping confirm executes it. Result (incl. any secret
  // it produced) goes to the user directly, never to the model.
  const peek = (await request
    .clone()
    .json()
    .catch(() => null)) as { confirmTool?: unknown; stream?: unknown } | null;
  if (peek && typeof peek.confirmTool === "string") {
    const limited = await enforceRateLimit({
      capacity: 10,
      interval: "1m",
      key: `ai-tool-confirm:${userId}`,
    });
    if (limited) return upstream429();
    const call = await verifyPendingTool(env, userId, peek.confirmTool);
    if (!call) return fail("确认已过期或无效，让 AI 重新发一次。", 400);
    const result = await executeAiTool(request, env, userId, call);
    const detail = JSON.stringify(result.data, null, 2).slice(0, 4000);
    return json({
      reply: result.ok
        ? `已执行：${describeToolCall(call)}\n\n${detail}`
        : `执行失败：${describeToolCall(call)}\n\n${detail}`,
      toolExecuted: call.name,
      steps: [
        {
          kind: "tool",
          label: `正在调用工具 ${call.name}`,
          detail: describeToolCall(call),
        },
        {
          kind: "tool_result",
          label: result.ok
            ? `工具 ${call.name} 执行完成`
            : `工具 ${call.name} 执行失败`,
          detail: summarizeToolResult(result),
          ok: result.ok,
        },
      ] satisfies AiStep[],
    });
  }
  // /ai page process timeline: stream stage events (thinking, real
  // upstream reasoning when sent, tool calls/results, pending confirm)
  // as SSE, then one final event carrying the normal JSON payload.
  // The public /v1 API never takes this path.
  if (peek?.stream === true) {
    const { readable, writable } = new TransformStream<
      Uint8Array,
      Uint8Array
    >();
    const writer = writable.getWriter();
    const encoder = new TextEncoder();
    const send = (event: unknown) =>
      writer
        .write(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
        .catch(() => {});
    void (async () => {
      try {
        const res = await runAiChat(
          request,
          env,
          userId,
          false,
          0,
          [],
          (step) => void send({ type: "step", step }),
        );
        const data = (await res
          .json()
          .catch(() => ({ error: "429" }))) as unknown;
        await send({ type: "final", status: res.status, data });
      } catch {
        await send({ type: "final", status: 429, data: { error: "429" } });
      } finally {
        await writer.close().catch(() => {});
      }
    })();
    return new Response(readable, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-store",
        "x-accel-buffering": "no",
      },
    });
  }
  return runAiChat(request, env, userId, false);
}

/**
 * Shared chat core for the /ai page and the public OpenAI-compatible
 * API: same channels, failover, quota reservation and rate limits.
 * `openAi` only changes request limits and response shaping.
 */
async function runAiChat(
  request: Request,
  env: Env,
  userId: string,
  openAi: boolean,
  toolRound = 0,
  toolsUsed: string[] = [],
  emit?: (step: AiStep) => void,
  steps: AiStep[] = [],
): Promise<Response> {
  const pushStep = (step: AiStep) => {
    steps.push(step);
    emit?.(step);
  };
  // Minute limit keys by user id first: rotating IPs must not reset
  // it. The per-IP cap is a generous secondary brake on multi-account
  // bursts from one address.
  const minute = await enforceRateLimit({
    capacity: 6,
    interval: "1m",
    key: `ai-chat-minute:${userId}`,
  });
  if (minute)
    return openAi ? openAiError("429", 429, "rate_limit_error") : upstream429();
  const ipMinute = await enforceIpRateLimit(request, {
    capacity: 30,
    interval: "1m",
    key: "ai-chat-ip-minute",
  });
  if (ipMinute)
    return openAi ? openAiError("429", 429, "rate_limit_error") : upstream429();

  const body = await readJsonBody(
    request,
    openAi || toolRound > 0 ? 256 * 1024 : CHAT_LIMITS.bodyBytes,
  );
  if (body === null)
    return openAi
      ? openAiError("请求格式不对，或内容太长。", 400)
      : fail("请求格式不对，或内容太长。", 400);
  const messages = cleanMessages(
    body,
    openAi
      ? { messages: 100, eachChars: 32_000, totalChars: 100_000 }
      : toolRound > 0
        ? { messages: 40, eachChars: 16_000, totalChars: 60_000 }
        : CHAT_LIMITS,
  );
  if (messages instanceof Response)
    return openAi ? openAiError("messages 不合法或内容太长。", 400) : messages;
  const bodyRecord = body as {
    stream?: unknown;
    temperature?: unknown;
    max_tokens?: unknown;
    max_completion_tokens?: unknown;
  };
  const wantStream = openAi && bodyRecord.stream === true;
  const reqTemperature =
    openAi && typeof bodyRecord.temperature === "number"
      ? Math.min(2, Math.max(0, bodyRecord.temperature))
      : undefined;
  const reqMaxTokensRaw =
    typeof bodyRecord.max_completion_tokens === "number"
      ? bodyRecord.max_completion_tokens
      : bodyRecord.max_tokens;
  const reqMaxTokens =
    openAi && typeof reqMaxTokensRaw === "number" && reqMaxTokensRaw > 0
      ? Math.min(CHAT_LIMITS.maxTokens, Math.floor(reqMaxTokensRaw))
      : CHAT_LIMITS.maxTokens;

  const requested =
    aiModelById((body as { model?: unknown }).model) ??
    aiModelById(DEFAULT_CHAT_MODEL_ID)!;
  const picked: AiModel =
    requested.kind === "chat" ? requested : aiModelById(DEFAULT_CHAT_MODEL_ID)!;

  const envVars = serverEnv(env);
  // Automatic failover: picked tier first, then every other usable chat
  // tier. Timeout / 429 / 5xx / empty reply all move to the next one;
  // the answering attempt charges its usage, failed attempts charge a
  // minimum (never free), all settled once against the reservation.
  const usable = (m: AiModel) => {
    const route = AI_TIER_ROUTES[m.id];
    return (
      m.kind === "chat" &&
      m.status === "available" &&
      !!route &&
      (route.provider === "kilo" ||
        route.provider === "blockrun" ||
        (route.provider === "cbw" && envVars.AI_STORE_TOKEN) ||
        (route.provider === "google" && envVars.GOOGLE_AI_API_KEY) ||
        (route.provider === "nvidia" && envVars.NVIDIA_API_KEY))
    );
  };
  // Failover order by measured reliability (2026-12-20 evening: the old
  // code model burned the full 120s cap twice before failover answered,
  // and the Google tiers hung >130s). Dedupe identical provider+model
  // routes (standard and code share one) and cap attempts so a bad
  // night cannot stack nine 120s timeouts in sequence.
  const failoverOrder = [
    "tier-standard",
    "tier-fast",
    "tier-ultra",
    "tier-lite",
    "tier-deepseek",
    "tier-balanced",
    "tier-long",
    "tier-omni",
    "tier-reasoning",
    "tier-vision",
    "tier-code",
    // Own models last: only picked explicitly or as final fallback.
    "tier-yusea-flash",
    "tier-cbw",
  ];
  const seenRoutes = new Set<string>();
  // Limited-time free model (cbw-1-0.6b, owner direction 2026-12-27):
  // no quota reservation or charge at all, and no failover — a free
  // pick must never silently spend quota on another model, nor ride
  // free on one when the free model is down.
  const pickedFree = picked.free === true && usable(picked);
  const candidates: AiModel[] = pickedFree
    ? [picked]
    : [
        ...(usable(picked) ? [picked] : []),
        ...failoverOrder
          .map((id) => AI_MODELS.find((m) => m.id === id))
          .filter(
            (m): m is AiModel => !!m && m.id !== picked.id && !!usable(m),
          ),
      ]
        .filter((m) => {
          const route = AI_TIER_ROUTES[m.id];
          const key = route ? `${route.provider}:${route.model}` : m.id;
          if (seenRoutes.has(key)) return false;
          seenRoutes.add(key);
          return true;
        })
        .slice(0, 5);
  // Code tier defaults to package mode (owner request 2026-12-20): files
  // are written and zipped on the Europe store, chat shows only a
  // summary + download card. Explicit "把代码发出来/不要打包" opts out.
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const packageMode =
    !openAi &&
    picked.tier === "code" &&
    !wantsInlineCode(lastUser?.content ?? "");
  const upstreamMessages: ChatMessage[] = [
    {
      role: "system",
      content: packageMode
        ? `${IDENTITY_SYSTEM}\n\n${COMPLETENESS_SYSTEM}\n\n${PACKAGE_SYSTEM}`
        : openAi
          ? `${IDENTITY_SYSTEM}\n\n${COMPLETENESS_SYSTEM}`
          : `${IDENTITY_SYSTEM}\n\n${COMPLETENESS_SYSTEM}\n\n${AI_TOOLS_SYSTEM}`,
    },
    ...messages,
  ];
  if (candidates.length === 0)
    return openAi ? openAiError("429", 429, "rate_limit_error") : upstream429();
  // Reserve the estimated upper bound of the first call (input +
  // maxTokens) and a concurrency slot before generating anything.
  // Continuations/failover extend the hold; settling refunds the
  // unused part. Concurrent requests can no longer each pass a peek
  // and collectively blow past the window.
  const context = await quotaContext(env, userId);
  const reserve = pickedFree
    ? null
    : await reserveQuota(userId, context, {
        amount: estimateChatReserve(
          messagesText(upstreamMessages),
          reqMaxTokens,
        ),
        kind: "chat",
        maxConcurrent: CHAT_MAX_CONCURRENT,
        ttlMs: CHAT_RESERVATION_TTL_MS,
        minPartial: CHAT_MIN_PARTIAL_RESERVE,
        openAi,
      });
  if (reserve && !reserve.ok) return reserve.response;
  const reservation = reserve?.reservation ?? null;
  // Free pick: settle is a no-op and the reported charge stays 0.
  const settle = (amount: number) =>
    reservation
      ? settleQuota(userId, context, reservation, amount)
      : Promise.resolve(null);
  // Actual/minimum charges accumulated across attempts; settled once.
  let consumed = 0;
  let quotaBlocked = false;
  let attempts = 0;
  if (!openAi) {
    pushStep({
      kind: "thinking",
      label:
        toolRound > 0
          ? "根据工具结果继续思考"
          : `思考中 · ${picked.tierLabel.zh}`,
    });
  }
  for (const candidate of candidates) {
    attempts++;
    // A free candidate (cbw reached by failover) charges nothing for
    // its own attempt, success or failure; other attempts are normal.
    const freeTier = candidate.free === true;
    if (attempts > 1 && reservation) {
      // Failover attempt: hold its estimated cost too, on top of what
      // the failed attempts already consumed.
      const extra =
        consumed +
        estimateChatReserve(messagesText(upstreamMessages), reqMaxTokens) -
        reservation.held;
      if (
        extra > 0 &&
        !(await extendReservation(
          userId,
          context,
          reservation,
          extra,
          CHAT_RESERVATION_TTL_MS,
        ))
      ) {
        quotaBlocked = true;
        break;
      }
    }
    const attemptStarted = Date.now();
    if (!openAi && attempts > 1) {
      pushStep({
        kind: "failover",
        label: `上一个模型没回，切换到 ${candidate.tierLabel.zh} 重试`,
      });
    }
    try {
      const route = AI_TIER_ROUTES[candidate.id];
      // Per-attempt timeout: the picked tier gets room to generate
      // (package mode needs it), failover candidates get 40s so a hung
      // channel hands over fast instead of freezing "thinking" for
      // two minutes per tier.
      const timeoutMs =
        candidate.id === picked.id ? (packageMode ? 120_000 : 90_000) : 40_000;
      const callTier = (msgs: ChatMessage[]) =>
        !route
          ? Promise.resolve(null)
          : route.provider === "cbw"
            ? cbwChat(
                env,
                msgs,
                {
                  timeoutMs,
                  maxTokens: reqMaxTokens,
                  temperature: reqTemperature,
                },
                route.model,
              )
            : route.provider === "kilo" || route.provider === "blockrun"
              ? openAiChat(
                  route.provider === "kilo" ? KILO_CHAT_URL : BLOCKRUN_CHAT_URL,
                  route.model,
                  msgs,
                  undefined,
                  {
                    timeoutMs,
                    maxTokens: reqMaxTokens,
                    temperature: reqTemperature,
                  },
                )
              : route.provider === "google" && envVars.GOOGLE_AI_API_KEY
                ? openAiChat(
                    GOOGLE_CHAT_URL,
                    route.model,
                    msgs,
                    envVars.GOOGLE_AI_API_KEY,
                    {
                      timeoutMs,
                      maxTokens: reqMaxTokens,
                      temperature: reqTemperature,
                    },
                  )
                : route.provider === "nvidia" && envVars.NVIDIA_API_KEY
                  ? nvidiaChat(envVars.NVIDIA_API_KEY, msgs, route.model, {
                      timeoutMs,
                      maxTokens: reqMaxTokens,
                      temperature: reqTemperature,
                    }).then((r) => ({ ...r, model: route.model }))
                  : Promise.resolve(null);
      const result = await callTier(upstreamMessages);
      if (!result) {
        if (!freeTier) consumed += failCharge(Date.now() - attemptStarted);
        continue;
      }
      if (!openAi && result.reasoning) {
        pushStep({
          kind: "reasoning",
          label: "思考过程",
          detail: result.reasoning,
        });
      }
      let text = stripThink(result.reply);
      if (!text) {
        if (!freeTier)
          consumed += result.usage ?? failCharge(Date.now() - attemptStarted);
        continue;
      }
      let charged =
        consumed +
        (freeTier
          ? 0
          : (result.usage ?? estimateTokens(upstreamMessages, text)));
      // Truncated (token cap / unclosed fence / unclosed HTML): ask the
      // same tier to continue from the break point and stitch, up to
      // maxContinuations times. Continuation tokens charge normally; a
      // failed or empty continuation stops the loop and the reply is
      // flagged incomplete instead of silently shipping half a file.
      let incomplete = looksIncomplete(text, result.finishReason);
      for (
        let round = 0;
        incomplete && round < CHAT_LIMITS.maxContinuations;
        round++
      ) {
        // Hold the continuation's estimated cost (its input re-sends
        // the whole conversation plus the partial reply) before
        // calling; when nothing more can be held, stop and ship the
        // partial reply flagged incomplete instead of overrunning.
        const continuationInput: ChatMessage[] = [
          ...upstreamMessages,
          { role: "assistant", content: text },
          { role: "user", content: CONTINUE_INSTRUCTION },
        ];
        const extra = freeTier
          ? 0
          : charged +
            estimateChatReserve(messagesText(continuationInput), reqMaxTokens) -
            (reservation?.held ?? 0);
        if (
          extra > 0 &&
          reservation &&
          !(await extendReservation(
            userId,
            context,
            reservation,
            extra,
            CHAT_RESERVATION_TTL_MS,
          ))
        ) {
          console.log(
            `ai chat continuation stopped tier=${candidate.tier} reason=quota`,
          );
          break;
        }
        const continuationStarted = Date.now();
        if (!openAi) {
          pushStep({ kind: "generating", label: "回复没写完，继续生成" });
        }
        try {
          const more = await callTier(continuationInput);
          if (!openAi && more?.reasoning) {
            pushStep({
              kind: "reasoning",
              label: "思考过程",
              detail: more.reasoning,
            });
          }
          const added = more ? stripThink(more.reply) : "";
          if (!more || !added) {
            if (!freeTier)
              charged +=
                more?.usage ?? failCharge(Date.now() - continuationStarted);
            break;
          }
          if (!freeTier)
            charged += more.usage ?? estimateTokens(continuationInput, added);
          text += added;
          incomplete = looksIncomplete(text, more.finishReason);
          console.log(
            `ai chat continuation tier=${candidate.tier} round=${round + 1} incomplete=${incomplete}`,
          );
        } catch (error) {
          // A failed continuation still burned upstream time/tokens;
          // settle its minimum instead of giving it away free.
          if (!freeTier)
            charged += failCharge(Date.now() - continuationStarted);
          console.log(
            `ai chat continuation failed tier=${candidate.tier} err=${
              error instanceof Error ? error.message : "unknown"
            }`,
          );
          break;
        }
      }
      // Real model/channel stay in server logs only; the page sees a tier.
      console.log(
        `ai chat tier=${candidate.tier} model=${result.model} provider=${route?.provider} incomplete=${incomplete}`,
      );
      // Package mode: parse files, zip the complete ones on the Europe
      // store (5h expiry, account-scoped), chat shows summary + card.
      // Incomplete files are named, never zipped as if whole. If the
      // store is unreachable, fall back to inline code so the user
      // still gets their project.
      let reply = text;
      let pkg: Record<string, unknown> | null = null;
      // Blog tool calling (/ai page only): read tools execute now and
      // recurse with the result; write tools become a signed pending
      // confirmation for the user to tap. Each round settles its own
      // quota reservation.
      const toolCall = !openAi && !packageMode ? parseToolCall(text) : null;
      if (toolCall) {
        const def = aiToolByName(toolCall.name)!;
        pushStep({
          kind: "tool",
          label: `正在调用工具 ${toolCall.name}`,
          detail: describeToolCall(toolCall),
        });
        const settledTool = await settle(charged);
        const toolWindows =
          settledTool?.windows ?? (await peekQuota(userId, context)) ?? [];
        const quota = quotaPayload(
          toolWindows,
          settledTool?.charged ?? charged,
          context,
        );
        if (def.write) {
          pushStep({
            kind: "pending",
            label: "等待你确认后执行",
            detail: describeToolCall(toolCall),
          });
          return json({
            reply: `需要你确认后我再执行：${describeToolCall(toolCall)}`,
            tier: candidate.tier,
            steps,
            pendingTool: {
              token: await signPendingTool(env, userId, toolCall),
              name: toolCall.name,
              description: describeToolCall(toolCall),
            },
            ...(toolsUsed.length ? { toolsUsed } : {}),
            quota,
          });
        }
        if (toolRound < 3) {
          const result = await executeAiTool(request, env, userId, toolCall);
          pushStep({
            kind: "tool_result",
            label: result.ok
              ? `工具 ${toolCall.name} 已返回`
              : `工具 ${toolCall.name} 执行失败`,
            detail: summarizeToolResult(result),
            ok: result.ok,
          });
          console.log(
            `ai tool ${toolCall.name} ok=${result.ok} round=${toolRound + 1}`,
          );
          const nextRequest = new Request(request.url, {
            method: "POST",
            headers: request.headers,
            body: JSON.stringify({
              model: picked.id,
              messages: [
                ...messages,
                { role: "assistant", content: text },
                {
                  role: "user",
                  content: `工具 ${toolCall.name} 结果：${toolResultText(result)}\n根据结果回答我最初的问题；还需要工具就再发一个工具块。`,
                },
              ],
            }),
          });
          const next = await runAiChat(
            nextRequest,
            env,
            userId,
            false,
            toolRound + 1,
            [...toolsUsed, toolCall.name],
            emit,
            steps,
          );
          return next;
        }
        reply =
          text.replace(/```tool[\s\S]*?```/g, "").trim() ||
          "工具调用次数用完了，换个说法再问。";
      }
      if (packageMode) {
        pushStep({ kind: "generating", label: "正在打包生成的文件" });
        const parsed = parsePackage(text);
        if (parsed.files.length > 0) {
          try {
            const stored = await storeCall(userId, "POST", "/files", {
              files: parsed.files,
              zip: true,
            });
            const meta = stored.json as
              | {
                  id?: unknown;
                  name?: unknown;
                  size?: unknown;
                  expiresAt?: unknown;
                }
              | undefined;
            if (stored.status === 200 && typeof meta?.id === "string") {
              const fileList = parsed.files.map((f) => ({
                name: f.name,
                size: new TextEncoder().encode(f.content).length,
              }));
              pkg = {
                id: meta.id,
                name:
                  typeof meta.name === "string" ? meta.name : "ai-project.zip",
                size: typeof meta.size === "number" ? meta.size : null,
                // Store reports epoch seconds; the page works in ms.
                expiresAt:
                  typeof meta.expiresAt === "number"
                    ? meta.expiresAt * 1000
                    : Date.now() + 5 * 3600_000,
                files: fileList,
                ...(parsed.incompleteFiles.length
                  ? { incompleteFiles: parsed.incompleteFiles }
                  : {}),
              };
              reply =
                parsed.summary ||
                `已打包 ${parsed.files.length} 个文件，点下面下载 zip，解压后打开 index.html 就能用。`;
              if (parsed.incompleteFiles.length) {
                reply += `\n\n注意：${parsed.incompleteFiles.join("、")} 没生成完整，未打包进去，让我重新生成这部分。`;
              }
              incomplete = parsed.incompleteFiles.length > 0;
              console.log(
                `ai chat package files=${parsed.files.length} incompleteFiles=${parsed.incompleteFiles.length}`,
              );
            } else {
              console.log(`ai chat package store status=${stored.status}`);
            }
          } catch (error) {
            console.log(
              `ai chat package failed err=${error instanceof Error ? error.message : "unknown"}`,
            );
          }
          if (!pkg) {
            reply = `${text}\n\n（打包失败，代码直接发出来了。）`;
          }
        } else if (parsed.incompleteFiles.length > 0) {
          reply = `这次没生成完整：${parsed.incompleteFiles.join("、")} 被截断了，没打包。让我重新生成一次，或把需求拆小一点。`;
          incomplete = true;
        }
      }
      const settled = await settle(charged);
      const windows =
        settled?.windows ?? (await peekQuota(userId, context)) ?? [];
      if (openAi) {
        return openAiChatResponse({
          reply,
          model: candidate.apiModel,
          charged: settled?.charged ?? charged,
          incomplete,
          stream: wantStream,
        });
      }
      return json({
        reply,
        tier: candidate.tier,
        ...(steps.length ? { steps } : {}),
        // Light hint for the page; no model/channel names leak.
        switched: candidate.id !== picked.id,
        ...(incomplete ? { incomplete: true } : {}),
        ...(pkg ? { package: pkg } : {}),
        ...(toolsUsed.length ? { toolsUsed } : {}),
        quota: quotaPayload(windows, settled?.charged ?? charged, context),
      });
    } catch (error) {
      // Timeout / 429 / 5xx: next candidate. The failed attempt is not
      // free — its minimum charge joins the settlement (see
      // FAIL_CHARGE_*), so timeout-and-retry cannot farm generation.
      // The free tier is the exception: it never charges.
      if (!freeTier) consumed += failCharge(Date.now() - attemptStarted);
      console.log(
        `ai chat failover tier=${candidate.tier} attempt=${attempts} err=${
          error instanceof Error ? error.message : "unknown"
        }`,
      );
    }
  }
  const settled = await settle(consumed);
  if (quotaBlocked && settled) {
    return quotaExceeded(settled.windows, context, openAi);
  }
  console.log(`ai chat all channels failed attempts=${attempts}`);
  return openAi ? openAiError("429", 429, "rate_limit_error") : upstream429();
}

function stripThink(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

/**
 * Image models in the chain (FLUX / SD / the anonymous fallback's
 * default) barely understand Chinese: a Chinese prompt comes back as
 * an unrelated person or landscape (owner report 2026-12-20, "说猫
 * 生成人，说生成人生成风景没人"). Translate CJK prompts to an
 * English image prompt first, preserving every subject, colour,
 * count, clothing and setting detail; English prompts pass through.
 * Translation failure falls back to the original prompt. The
 * translation's token cost is returned and billed into the image
 * settlement — it used to be a free chat call on every CJK prompt.
 */
function promptNeedsTranslation(prompt: string): boolean {
  return /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(prompt);
}

/**
 * Waffo Pancake content-safety pre-scan (owner direction 2026-12-22,
 * after Waffo's card-payment approval mail asked for it): every image
 * prompt is screened before any generation model runs, and generation
 * continues only on `allow`. `block` gets a friendly refusal;
 * `review` (including Waffo's fail-closed `service_degraded`), a
 * missing Waffo config, or a scan error all stop the request without
 * generating — an unscanned prompt never reaches a model. The scan
 * runs before the quota reservation, so a refused prompt charges
 * nothing. Same merchant credentials as billing; the check is free
 * in beta and stateless (Waffo does not retain the prompt).
 * Returns a refusal Response, or null to proceed.
 */
async function scanImagePrompt(
  env: Env,
  prompt: string,
): Promise<Response | null> {
  const config = serverEnv(env);
  if (!config.WAFFO_MERCHANT_ID || !config.WAFFO_PRIVATE_KEY) {
    console.log("ai image scan skipped: waffo config missing");
    return upstream429();
  }
  const locale = /[\u3040-\u30ff]/.test(prompt)
    ? "ja"
    : /[\u3400-\u9fff]/.test(prompt)
      ? "zh"
      : "en";
  try {
    const { WaffoPancake } = await import("@waffo/pancake-ts");
    const client = new WaffoPancake({
      merchantId: config.WAFFO_MERCHANT_ID,
      privateKey: config.WAFFO_PRIVATE_KEY,
      environment: config.WAFFO_ENVIRONMENT === "prod" ? "prod" : "test",
    });
    const verdict = await client.contentSafety.scanPrompt({
      prompt,
      locale,
    });
    if (verdict.action === "allow") return null;
    console.log(
      `ai image scan action=${verdict.action} reason=${verdict.reasonCode} request=${verdict.requestId}`,
    );
    if (verdict.action === "block") {
      return fail("这个描述不符合使用规范，换个描述再试。", 400);
    }
    // review / service_degraded: hold and let the user retry later.
    return upstream429();
  } catch (error) {
    console.log(
      `ai image scan failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return upstream429();
  }
}

async function englishImagePrompt(
  env: Env,
  prompt: string,
): Promise<{ prompt: string; cost: number }> {
  if (!promptNeedsTranslation(prompt)) {
    return { prompt, cost: 0 };
  }
  const messages: ChatMessage[] = [
    {
      role: "system",
      content:
        "Translate the user's image description into one English image-generation prompt. Preserve every subject, colour, count, clothing, action and setting detail exactly; do not add people, animals or objects that are not mentioned, and do not drop any that are. Reply with the English prompt only, no explanation.",
    },
    { role: "user", content: prompt },
  ];
  const envVars = serverEnv(env);
  const attempts: Array<() => Promise<{ reply: string; usage?: number }>> = [];
  if (envVars.GOOGLE_AI_API_KEY) {
    attempts.push(() =>
      openAiChat(
        GOOGLE_CHAT_URL,
        AI_TIER_ROUTES["tier-lite"].model,
        messages,
        envVars.GOOGLE_AI_API_KEY,
        { maxTokens: 300, temperature: 0.2, timeoutMs: 25_000 },
      ),
    );
  }
  if (envVars.NVIDIA_API_KEY) {
    attempts.push(() =>
      nvidiaChat(envVars.NVIDIA_API_KEY!, messages, NVIDIA_CHAT_MODEL, {
        maxTokens: 300,
        temperature: 0.2,
        timeoutMs: 25_000,
      }),
    );
  }
  let cost = 0;
  for (const attempt of attempts) {
    const started = Date.now();
    try {
      const { reply, usage } = await attempt();
      cost += usage ?? estimateTokens(messages, reply);
      const translated = stripThink(reply)
        .replace(/^["'“”]+|["'“”]+$/g, "")
        .trim();
      if (translated && !/[\u3400-\u9fff]/.test(translated)) {
        console.log("ai image prompt translated to english");
        return { prompt: translated.slice(0, 1000), cost };
      }
    } catch (error) {
      cost += failCharge(Date.now() - started);
      console.log(
        `ai image prompt translate failed err=${
          error instanceof Error ? error.message : "unknown"
        }`,
      );
    }
  }
  return { prompt, cost };
}

/**
 * NVIDIA image models, strongest first, each with the sampling settings
 * it actually needs. The old chain sent `steps: 4` to every model: only
 * the distilled Klein accepts that, the rest (minimum 5 steps, defaults
 * 28-50) errored or returned mush, so the weakest model always won.
 */
const NVIDIA_IMAGE_MODELS: Array<{
  model: string;
  steps: number;
  cfgScale: number;
  /** SD family takes aspect_ratio instead of width/height. */
  aspectRatio?: boolean;
  mode?: string;
}> = [
  { model: "qwen/qwen-image", steps: 40, cfgScale: 4 },
  {
    model: "black-forest-labs/flux.1-dev",
    steps: 28,
    cfgScale: 3.5,
    mode: "base",
  },
  {
    model: "stabilityai/stable-diffusion-3.5-large",
    steps: 28,
    cfgScale: 4,
    aspectRatio: true,
  },
];

async function nvidiaImage(
  apiKey: string,
  prompt: string,
  width: number,
  height: number,
  spec: (typeof NVIDIA_IMAGE_MODELS)[number],
): Promise<string> {
  const aspect = width === height ? "1:1" : width < height ? "2:3" : "3:2";
  const response = await fetch(
    `https://ai.api.nvidia.com/v1/genai/${spec.model}`,
    {
      method: "POST",
      signal: AbortSignal.timeout(180_000),
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        prompt,
        steps: spec.steps,
        cfg_scale: spec.cfgScale,
        seed: 0,
        ...(spec.mode ? { mode: spec.mode } : {}),
        ...(spec.aspectRatio ? { aspect_ratio: aspect } : { width, height }),
      }),
    },
  );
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

/**
 * Cloudflare Workers AI image generation over the REST API on a
 * separate account (`CF_AI_ACCOUNT_ID` + `CF_AI_API_TOKEN` secrets;
 * owner directive 2026-12-27: not this Worker's own account, so no
 * `AI` binding). FLUX.2 Klein 9B first: ~1,364 Neurons per megapixel
 * against that account's 10,000/day free allocation (about 7 images),
 * then the chain falls through to NVIDIA's strong models, and Klein
 * 4B (~104 Neurons/MP, ~95/day) is the late fallback. The FLUX.2
 * family takes multipart form input even for a bare prompt; the REST
 * endpoint answers JSON `{ success, result: { image } }` with the
 * JPEG as base64. Secrets unset (or the account's free allocation
 * spent) throws, and the chain just moves on. Returns a data URL.
 */
async function cloudflareImage(
  env: Env,
  prompt: string,
  width: number,
  height: number,
  model: string,
): Promise<string> {
  const { CF_AI_ACCOUNT_ID: accountId, CF_AI_API_TOKEN: apiToken } =
    serverEnv(env);
  if (!accountId || !apiToken) {
    throw new Error("workers ai api not configured");
  }
  const form = new FormData();
  form.append("prompt", prompt);
  form.append("width", String(width));
  form.append("height", String(height));
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`,
    {
      method: "POST",
      signal: AbortSignal.timeout(120_000),
      headers: { authorization: `Bearer ${apiToken}` },
      body: form,
    },
  );
  if (!response.ok) throw new Error(`workers ai http ${response.status}`);
  const data = (await response.json()) as {
    success?: unknown;
    result?: { image?: unknown };
  };
  const image = data.result?.image;
  if (
    data.success !== true ||
    typeof image !== "string" ||
    image.length < 8000
  ) {
    throw new Error("workers ai empty image");
  }
  return `data:image/jpeg;base64,${image}`;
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

/**
 * Last-resort image fallback (owner-approved 2026-12-20). The anonymous
 * source stamps a small logo in the bottom-right corner and embeds
 * generation metadata in EXIF; official logo removal needs a registered
 * account. The Europe store fetches the image itself, crops the logo
 * strip and re-encodes (EXIF stripped) — the user only ever sees a
 * clean image at the size they picked.
 *
 * The fetch must not happen here: the source allows one anonymous image
 * per 45s per network IP, and this Worker's shared Cloudflare egress
 * IPs are permanently saturated by other tenants — every request came
 * back 402 with a "free limit" placeholder image (no retry-after text,
 * measured 2026-12-20), which is why users only ever saw 429. The
 * store's own IP carries only our traffic; it serializes fetches and
 * spaces them past the 45s window, so allow a long relay timeout.
 */
async function fallbackImage(
  userId: string,
  prompt: string,
  width: number,
  height: number,
): Promise<string> {
  const cleaned = await storeCall(
    userId,
    "POST",
    "/fallback-image",
    { prompt, width, height },
    240_000,
  );
  if (cleaned.status === 200 && cleaned.blob) {
    return `data:image/jpeg;base64,${cleaned.blob}`;
  }
  throw new Error(`fallback-image http ${cleaned.status}`);
}

export async function handleAiImage(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") return fail("只允许 POST。", 405);
  const userId = await requireUserId(request, env, { allowBearer: true });
  if (typeof userId !== "string") return userId ?? loginRequired();
  const minute = await enforceRateLimit({
    capacity: 2,
    interval: "1m",
    key: `ai-image-minute:${userId}`,
  });
  if (minute) return upstream429();
  const ipMinute = await enforceIpRateLimit(request, {
    capacity: 10,
    interval: "1m",
    key: "ai-image-ip-minute",
  });
  if (ipMinute) return upstream429();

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
  // Content-safety pre-scan before quota reservation or generation.
  const scanRefusal = await scanImagePrompt(env, prompt.trim());
  if (scanRefusal) return scanRefusal;

  const requested =
    aiModelById((body as { model?: unknown }).model) ??
    aiModelById(DEFAULT_IMAGE_MODEL_ID)!;
  const picked: AiModel =
    requested.kind === "image"
      ? requested
      : aiModelById(DEFAULT_IMAGE_MODEL_ID)!;
  const size = aiImageSize((body as { size?: unknown }).size);
  // Reserve the fixed image cost (plus translation headroom for CJK
  // prompts) and the single image concurrency slot up front. Fixed
  // cost means no partial holds: insufficient quota refuses before
  // any translation or generation happens.
  const context = await quotaContext(env, userId);
  const reserve = await reserveQuota(userId, context, {
    amount:
      AI_IMAGE_TOKEN_COST +
      (promptNeedsTranslation(prompt) ? IMAGE_TRANSLATION_RESERVE : 0),
    kind: "image",
    maxConcurrent: IMAGE_MAX_CONCURRENT,
    ttlMs: IMAGE_RESERVATION_TTL_MS,
    minPartial: 0,
  });
  if (!reserve.ok) return reserve.response;
  const reservation = reserve.reservation;
  const translated = await englishImagePrompt(env, prompt.trim());
  const imagePrompt = translated.prompt;
  const translationCost = translated.cost;

  const apiKey = serverEnv(env).NVIDIA_API_KEY;
  try {
    // Strongest free source first: Workers AI FLUX.2 Klein 9B on the
    // daily free Neuron allocation, then NVIDIA's strong models with
    // proper sampling settings, then Workers AI Klein 4B (cheap enough
    // to run ~95/day), then Google, and finally the cleaned anonymous
    // fallback (see fallbackImage). Any failure just moves down the
    // chain; all failing settles minimum charge + plain 429 below.
    let image: string | null = null;
    let source = CF_IMAGE_MODEL;
    const errors: string[] = [];
    try {
      image = await cloudflareImage(
        env,
        imagePrompt,
        size.width,
        size.height,
        CF_IMAGE_MODEL,
      );
    } catch (error) {
      errors.push(error instanceof Error ? error.message : "image error");
    }
    for (const spec of NVIDIA_IMAGE_MODELS) {
      if (image || !apiKey) break;
      try {
        const base64 = await nvidiaImage(
          apiKey,
          imagePrompt,
          size.width,
          size.height,
          spec,
        );
        image = `data:image/jpeg;base64,${base64}`;
        source = spec.model;
      } catch (error) {
        errors.push(error instanceof Error ? error.message : "image error");
      }
    }
    if (!image) {
      try {
        image = await cloudflareImage(
          env,
          imagePrompt,
          size.width,
          size.height,
          CF_IMAGE_FALLBACK_MODEL,
        );
        source = CF_IMAGE_FALLBACK_MODEL;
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
            imagePrompt,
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
          imagePrompt,
          size.width,
          size.height,
        );
        source = "fallback-cleaned";
      } catch (error) {
        errors.push(error instanceof Error ? error.message : "image error");
      }
    }
    if (!image) {
      // Every channel failed: settle the translation cost plus a
      // minimum for the generation attempts instead of free retries.
      await settleQuota(
        userId,
        context,
        reservation,
        translationCost + FAIL_CHARGE_FAST,
      );
      console.log(`ai image failed errors=${errors.join(" | ")}`);
      return upstream429();
    }
    console.log(`ai image tier=${picked.tier} model=${source}`);
    const charged = AI_IMAGE_TOKEN_COST + translationCost;
    const settled = await settleQuota(userId, context, reservation, charged);
    const windows =
      settled?.windows ?? (await peekQuota(userId, context)) ?? [];
    return json({
      image,
      tier: picked.tier,
      size: size.id,
      width: size.width,
      height: size.height,
      nativeSize: true,
      quota: quotaPayload(windows, settled?.charged ?? charged, context),
    });
  } catch (error) {
    await settleQuota(
      userId,
      context,
      reservation,
      translationCost + FAIL_CHARGE_FAST,
    );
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
  timeoutMs?: number,
) {
  const relay = await getAiStoreRelay();
  return relay.submit(
    { method, path, uid: userId, body },
    timeoutMs,
  ) as Promise<{
    status: number;
    json?: unknown;
    blob?: string;
    contentType?: string;
    fileName?: string;
  }>;
}

/**
 * Per-user rate limit for store endpoints (keyed by user id, like the
 * generation minute limits). Internal store calls from chat package
 * mode / image fallback are already bounded by quota reservations and
 * the store's own per-user package caps, so they do not pass here.
 */
async function storeRateLimit(
  userId: string,
  bucket: string,
  capacity: number,
): Promise<Response | null> {
  const limited = await enforceRateLimit({
    capacity,
    interval: "1h",
    key: `ai-store-${bucket}:${userId}`,
  });
  return limited
    ? json({ error: "操作太频繁了，稍后再试。", code: "RATE_LIMITED" }, 429)
    : null;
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
  if (typeof userId !== "string") return userId ?? loginRequired();
  if (request.method === "GET") {
    const limited = await storeRateLimit(userId, "chats-list", 120);
    if (limited) return limited;
    const res = await storeCall(userId, "GET", "/chats");
    return storeJson(res, "chats list", { chats: [] });
  }
  if (request.method === "POST") {
    const limited = await storeRateLimit(userId, "chats-save", 180);
    if (limited) return limited;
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
  if (typeof userId !== "string") return userId ?? loginRequired();
  const limited = await storeRateLimit(userId, "chats-delete", 60);
  if (limited) return limited;
  const res = await storeCall(userId, "DELETE", `/chats/${chatId}`);
  return storeJson(res, "chats delete");
}

export async function handleAiFiles(
  request: Request,
  env: Env,
): Promise<Response> {
  const userId = await requireUserId(request, env);
  if (typeof userId !== "string") return userId ?? loginRequired();
  const limited = await storeRateLimit(userId, "files-create", 10);
  if (limited) return limited;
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
  if (typeof userId !== "string") return userId ?? loginRequired();
  const limited = await storeRateLimit(userId, "files-download", 120);
  if (limited) return limited;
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
