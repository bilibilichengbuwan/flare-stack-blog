import { eq } from "drizzle-orm";
import { getAuth } from "@/lib/auth/auth.server";
import { user as userTable } from "@/lib/db/schema/auth.table";
import { getDb } from "@/lib/db";
import { serverEnv } from "@/lib/env/server.env";
import { enforceIpRateLimit } from "@/lib/http/rate-limit";
import { getRateLimiter } from "@/lib/do/rate-limiter-binding";
import {
  type AiPlan,
  type AiQuotaWindow,
  AI_IMAGE_TOKEN_COST,
  AI_MODELS,
  aiImageSize,
  aiModelById,
  DEFAULT_CHAT_MODEL_ID,
  DEFAULT_IMAGE_MODEL_ID,
  type AiModel,
} from "./ai-models";
import { AI_IMAGE_FALLBACK, AI_TIER_ROUTES } from "./ai-models.server";
import {
  PACKAGE_SYSTEM,
  packageLooksIncomplete,
  parsePackage,
  wantsInlineCode,
} from "./ai-package";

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
): Promise<{ reply: string; usage?: number; finishReason?: string }> {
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
      message?: { content?: unknown };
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
      message?: { content?: unknown };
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
    maxTokens: 60,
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
        (v.cat !== "unsure" && v.cat !== "normal" ? 2 : v.cat === "normal" ? 1 : 0) +
        v.conf;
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

async function chargeQuota(
  userId: string,
  cost: number,
  context: QuotaContext,
): Promise<QuotaWindowState[]> {
  const limiter = await quotaLimiter(userId);
  return limiter.chargeQuotaWindows({ windows: context.windows, cost });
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

/** 429 naming the exhausted window and when it frees up. */
function quotaExceeded(
  windows: QuotaWindowState[],
  context: QuotaContext,
): Response {
  const hit = windows.find((w) => w.remaining <= 0) ?? windows[0];
  const label =
    context.windows.find((w) => w.name === hit.name)?.label.zh ?? hit.name;
  const wait = hit.resetAt
    ? Math.max(1, Math.ceil((hit.resetAt - Date.now()) / 60_000))
    : null;
  const planName =
    context.plan === "free"
      ? "免费额度"
      : `${context.plan === "plus" ? "Plus" : "Pro"} 额度`;
  return json(
    {
      error: `${planName}用完了（${label}窗口 ${hit.limit.toLocaleString()} token）${
        wait ? `，约 ${wait} 分钟后恢复` : "，过会儿再来"
      }。`,
      code: "QUOTA_EXCEEDED",
      window: hit.name,
      resetAt: hit.resetAt,
      quota: quotaPayload(windows, undefined, context),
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

export async function handleAiChat(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") return fail("只允许 POST。", 405);
  const userId = await requireUserId(request, env, { allowBearer: true });
  if (typeof userId !== "string") return userId ?? loginRequired();
  const minute = await enforceIpRateLimit(request, {
    capacity: 6,
    interval: "1m",
    key: `ai-chat-minute:${userId}`,
  });
  if (minute) return upstream429();
  const context = await quotaContext(env, userId);
  const quotaBefore = await peekQuota(userId, context);
  if (!quotaBefore) return upstream429();
  if (quotaBefore.some((w) => w.remaining <= 0)) {
    return quotaExceeded(quotaBefore, context);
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
  // Failover order by measured reliability (2026-12-20 evening: the old
  // code model burned the full 120s cap twice before failover answered,
  // and the Google tiers hung >130s). Dedupe identical provider+model
  // routes (standard and code share one) and cap attempts so a bad
  // night cannot stack nine 120s timeouts in sequence.
  const failoverOrder = [
    "tier-standard",
    "tier-fast",
    "tier-lite",
    "tier-balanced",
    "tier-long",
    "tier-omni",
    "tier-reasoning",
    "tier-vision",
    "tier-code",
  ];
  const seenRoutes = new Set<string>();
  const candidates: AiModel[] = [
    ...(usable(picked) ? [picked] : []),
    ...failoverOrder
      .map((id) => AI_MODELS.find((m) => m.id === id))
      .filter((m): m is AiModel => !!m && m.id !== picked.id && !!usable(m)),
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
    picked.tier === "code" && !wantsInlineCode(lastUser?.content ?? "");
  const upstreamMessages: ChatMessage[] = [
    {
      role: "system",
      content: packageMode
        ? `${COMPLETENESS_SYSTEM}\n\n${PACKAGE_SYSTEM}`
        : COMPLETENESS_SYSTEM,
    },
    ...messages,
  ];
  let attempts = 0;
  for (const candidate of candidates) {
    attempts++;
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
          : route.provider === "kilo"
            ? openAiChat(KILO_CHAT_URL, route.model, msgs, undefined, {
                timeoutMs,
              })
            : route.provider === "google" && envVars.GOOGLE_AI_API_KEY
              ? openAiChat(
                  GOOGLE_CHAT_URL,
                  route.model,
                  msgs,
                  envVars.GOOGLE_AI_API_KEY,
                  { timeoutMs },
                )
              : route.provider === "nvidia" && envVars.NVIDIA_API_KEY
                ? nvidiaChat(envVars.NVIDIA_API_KEY, msgs, route.model, {
                    timeoutMs,
                  }).then((r) => ({ ...r, model: route.model }))
                : Promise.resolve(null);
      const result = await callTier(upstreamMessages);
      if (!result) continue;
      let text = stripThink(result.reply);
      if (!text) continue;
      let charged = result.usage ?? estimateTokens(upstreamMessages, text);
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
        try {
          const more = await callTier([
            ...upstreamMessages,
            { role: "assistant", content: text },
            { role: "user", content: CONTINUE_INSTRUCTION },
          ]);
          const added = more ? stripThink(more.reply) : "";
          if (!more || !added) break;
          text += added;
          charged +=
            more.usage ??
            estimateTokens(
              [{ role: "user", content: CONTINUE_INSTRUCTION }],
              added,
            );
          incomplete = looksIncomplete(text, more.finishReason);
          console.log(
            `ai chat continuation tier=${candidate.tier} round=${round + 1} incomplete=${incomplete}`,
          );
        } catch (error) {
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
      if (packageMode) {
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
      const windows = await chargeQuota(userId, charged, context);
      return json({
        reply,
        tier: candidate.tier,
        // Light hint for the page; no model/channel names leak.
        switched: candidate.id !== picked.id,
        ...(incomplete ? { incomplete: true } : {}),
        ...(pkg ? { package: pkg } : {}),
        quota: quotaPayload(windows, charged, context),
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

/**
 * Image models in the chain (FLUX / SD / the anonymous fallback's
 * default) barely understand Chinese: a Chinese prompt comes back as
 * an unrelated person or landscape (owner report 2026-12-20, "说猫
 * 生成人，说生成人生成风景没人"). Translate CJK prompts to an
 * English image prompt first, preserving every subject, colour,
 * count, clothing and setting detail; English prompts pass through.
 * Translation failure falls back to the original prompt.
 */
async function englishImagePrompt(env: Env, prompt: string): Promise<string> {
  if (!/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(prompt)) {
    return prompt;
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
  const attempts: Array<() => Promise<{ reply: string }>> = [];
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
  for (const attempt of attempts) {
    try {
      const { reply } = await attempt();
      const translated = stripThink(reply)
        .replace(/^["'“”]+|["'“”]+$/g, "")
        .trim();
      if (translated && !/[\u3400-\u9fff]/.test(translated)) {
        console.log("ai image prompt translated to english");
        return translated.slice(0, 1000);
      }
    } catch (error) {
      console.log(
        `ai image prompt translate failed err=${
          error instanceof Error ? error.message : "unknown"
        }`,
      );
    }
  }
  return prompt;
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
  const minute = await enforceIpRateLimit(request, {
    capacity: 2,
    interval: "1m",
    key: `ai-image-minute:${userId}`,
  });
  if (minute) return upstream429();
  const context = await quotaContext(env, userId);
  const quotaBefore = await peekQuota(userId, context);
  if (!quotaBefore) return upstream429();
  if (quotaBefore.some((w) => w.remaining < AI_IMAGE_TOKEN_COST)) {
    return quotaExceeded(quotaBefore, context);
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
  const imagePrompt = await englishImagePrompt(env, prompt.trim());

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
          imagePrompt,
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
      console.log(`ai image failed errors=${errors.join(" | ")}`);
      return upstream429();
    }
    console.log(`ai image tier=${picked.tier} model=${source}`);
    const windows = await chargeQuota(userId, AI_IMAGE_TOKEN_COST, context);
    return json({
      image,
      tier: picked.tier,
      size: size.id,
      width: size.width,
      height: size.height,
      nativeSize: true,
      quota: quotaPayload(windows, AI_IMAGE_TOKEN_COST, context),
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
  if (typeof userId !== "string") return userId ?? loginRequired();
  const res = await storeCall(userId, "DELETE", `/chats/${chatId}`);
  return storeJson(res, "chats delete");
}

export async function handleAiFiles(
  request: Request,
  env: Env,
): Promise<Response> {
  const userId = await requireUserId(request, env);
  if (typeof userId !== "string") return userId ?? loginRequired();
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
