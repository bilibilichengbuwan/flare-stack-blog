import { and, count, desc, eq, gte } from "drizzle-orm";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { user as userTable } from "@/lib/db/schema/auth.table";
import { userGame } from "@/lib/db/schema/games.table";

/**
 * User-submitted mini games. A signed-in user uploads one HTML file;
 * it is keyword-prescreened over the full text, classified by the
 * cloud moderation model, and only then listed. Unsure (or model
 * down) goes to the manual queue — never a default pass.
 *
 * Isolation is the security core: user HTML must never run
 * same-origin with the blog (it could read cookies/tokens). Two
 * layers, either alone suffices:
 *  1. The game page embeds it in <iframe sandbox="allow-scripts">
 *     (no allow-same-origin → opaque origin).
 *  2. The file itself is served from /play/u/<slug> with a
 *     `Content-Security-Policy: sandbox allow-scripts` header, so
 *     even opened directly it runs in an opaque origin, plus
 *     form-action/base-uri locked down.
 */

export const MAX_GAME_BYTES = 2 * 1024 * 1024;
const BODY_CAP = MAX_GAME_BYTES + 64 * 1024;
const MAX_PENDING_PER_USER = 3;
const MAX_GAMES_PER_USER = 10;
const MAX_SUBMITS_PER_DAY = 5;

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function fail(message: string, status = 400): Response {
  return json({ error: message }, status);
}

interface SessionUser {
  id: string;
  role: string | null;
  email: string;
  name: string;
}

async function requireUser(
  request: Request,
  env: Env,
): Promise<SessionUser | Response> {
  try {
    const db = getDb(env);
    const auth = getAuth({ db, env });
    const session = await auth.api.getSession({ headers: request.headers });
    const userId = session?.user?.id;
    if (!userId) {
      return json(
        { error: "请先登录再提交游戏。", code: "LOGIN_REQUIRED" },
        401,
      );
    }
    const row = await db.query.user.findFirst({
      where: eq(userTable.id, userId),
      columns: { role: true, banned: true, banReason: true, banExpires: true },
    });
    if (
      row?.banned &&
      !(row.banExpires && row.banExpires.getTime() < Date.now())
    ) {
      const reason = row.banReason?.trim() || "违反服务条款";
      return json(
        { error: `您的账号已被封禁。理由：${reason}`, code: "BANNED_USER" },
        403,
      );
    }
    return {
      id: userId,
      role: row?.role ?? null,
      email: session?.user?.email ?? "",
      name: session?.user?.name ?? "",
    };
  } catch {
    return json({ error: "请先登录再提交游戏。", code: "LOGIN_REQUIRED" }, 401);
  }
}

// --- prescreen (pure, tested) ---

export type Prescreen =
  | { verdict: "pass" }
  | { verdict: "reject"; reason: string }
  | { verdict: "pending"; reason: string };

const REJECT_KEYWORDS = [
  // gambling
  "博彩",
  "赌场",
  "下注",
  "赔率",
  "百家乐",
  "老虎机",
  "轮盘赌",
  "时时彩",
  "六合彩",
  "casino",
  "betting odds",
  // fraud / phishing pitches
  "刷单返利",
  "稳赚不赔",
  "日赚",
  "兼职刷单",
  "解冻费",
  "安全账户",
  "验证码告诉我",
  "银行卡密码",
  "身份证号和银行卡",
  // porn
  "色情直播",
  "裸聊",
  "约炮",
];

const PENDING_KEYWORDS = [
  "充值",
  "提现",
  "红包雨",
  "抽奖",
  "中奖",
  "客服微信",
  "加微信",
  "扫码支付",
  "转账",
  "投资理财",
  "贷款",
  "credit card number",
];

/**
 * Keyword + dangerous-pattern prescreen over the FULL html (script
 * strings included — a hidden pitch still counts). Hard keywords
 * reject outright; credential-harvesting shapes and money pitches
 * go to a human; the model still judges everything that passes.
 */
export function prescreenGame(
  html: string,
  name: string,
  line: string,
): Prescreen {
  const haystack = `${name}\n${line}\n${html}`.toLowerCase();
  for (const word of REJECT_KEYWORDS) {
    if (haystack.includes(word.toLowerCase())) {
      return { verdict: "reject", reason: `内容包含违规关键词「${word}」。` };
    }
  }
  if (/type\s*=\s*["']?password/i.test(html)) {
    return {
      verdict: "pending",
      reason: "页面含密码输入框，需人工确认不是钓鱼页。",
    };
  }
  if (/<form\b[^>]*action\s*=\s*["']https?:\/\//i.test(html)) {
    return { verdict: "pending", reason: "表单提交到站外地址，需人工确认。" };
  }
  if (/<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i.test(html)) {
    return { verdict: "pending", reason: "页面含自动跳转，需人工确认。" };
  }
  for (const word of PENDING_KEYWORDS) {
    if (haystack.includes(word.toLowerCase())) {
      return { verdict: "pending", reason: `内容含「${word}」，需人工确认。` };
    }
  }
  return { verdict: "pass" };
}

/** Visible text for the model: script/style bodies dropped. */
export function extractGameText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(style|script|noscript|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function validateSubmission(input: {
  name?: unknown;
  line?: unknown;
  html?: unknown;
}): { name: string; line: string; html: string } | string {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const line = typeof input.line === "string" ? input.line.trim() : "";
  const html = typeof input.html === "string" ? input.html : "";
  if (!name || name.length > 40) return "游戏名必填，最多 40 字。";
  if (!line || line.length > 80) return "一句话介绍必填，最多 80 字。";
  if (!html.trim()) return "请选择 HTML 文件。";
  if (new TextEncoder().encode(html).length > MAX_GAME_BYTES) {
    return "文件超过 2MB 上限。";
  }
  if (!/<(html|body|canvas|script|div)\b/i.test(html)) {
    return "这不像一个 HTML 游戏文件。";
  }
  return { name, line, html };
}

/** CSP for serving user HTML: opaque origin + no forms/base hijack. */
export const GAME_CSP = [
  "sandbox allow-scripts allow-pointer-lock allow-modals",
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' https: data: blob:",
  "style-src 'unsafe-inline' https:",
  "img-src https: data: blob:",
  "media-src https: data: blob:",
  "font-src https: data:",
  "connect-src https: wss:",
  "frame-src https:",
  "worker-src blob:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/**
 * Opaque-origin documents throw on localStorage access; many small
 * games touch it unguarded and would die. An in-memory shim keeps
 * them running (scores just don't persist across loads).
 */
const STORAGE_SHIM =
  // Also stop phone-browser gestures (brightness/volume/scroll)
  // stealing joystick drags inside user games.
  "<style>html,body{touch-action:none;overscroll-behavior:none}</style>" +
  "<script>document.addEventListener('touchmove',function(e){e.preventDefault()},{passive:false});</script>" +
  "<script>(function(){try{void window.localStorage}catch(e){" +
  "var m=function(){var d={};return{getItem:function(k){return k in d?d[k]:null}," +
  "setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]}," +
  "clear:function(){d={}},key:function(i){return Object.keys(d)[i]||null}," +
  "get length(){return Object.keys(d).length}}};try{" +
  "Object.defineProperty(window,'localStorage',{value:m()});" +
  "Object.defineProperty(window,'sessionStorage',{value:m()});}catch(_){}}})();</script>";

export function injectStorageShim(html: string): string {
  const head = html.search(/<head\b[^>]*>/i);
  if (head >= 0) {
    const end = html.indexOf(">", head) + 1;
    return html.slice(0, end) + STORAGE_SHIM + html.slice(end);
  }
  return STORAGE_SHIM + html;
}

// --- review ---

async function reviewGame(
  env: Env,
  html: string,
  name: string,
  line: string,
): Promise<{
  status: "approved" | "rejected" | "pending";
  reason: string | null;
}> {
  const pre = prescreenGame(html, name, line);
  if (pre.verdict === "reject")
    return { status: "rejected", reason: pre.reason };
  if (pre.verdict === "pending")
    return { status: "pending", reason: pre.reason };

  const text = `${name}。${line}。${extractGameText(html)}`.trim();
  const { classifyModerationText } = await import("@/features/ai/ai.server");
  const pieces: string[] = [];
  for (let i = 0; i < text.length; i += 1400)
    pieces.push(text.slice(i, i + 1400));
  const sampled =
    pieces.length <= 6
      ? pieces
      : Array.from(
          { length: 6 },
          (_, i) => pieces[Math.round((i * (pieces.length - 1)) / 5)],
        );
  for (const piece of sampled) {
    const result = await classifyModerationText(env, piece).catch(() => null);
    if (!result) {
      return {
        status: "pending",
        reason: "自动审核暂时不可用，已转人工审核。",
      };
    }
    const { cat, conf } = result;
    if (cat === "normal" && conf >= 0.4) continue;
    if (["porn", "gambling", "fraud", "illegal"].includes(cat) && conf >= 0.7) {
      return { status: "rejected", reason: "内容审核未通过。" };
    }
    return { status: "pending", reason: "自动审核无法判定，已转人工审核。" };
  }
  return { status: "approved", reason: null };
}

async function notifyPendingGame(
  env: Env,
  name: string,
  ownerEmail: string,
  reason: string,
): Promise<void> {
  const escape = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  try {
    await env.QUEUE.send({
      type: "EMAIL",
      data: {
        to: "1775735838@qq.com",
        subject: `【小游戏】「${name}」待人工审核`,
        html: [
          `<p>用户游戏 <b>${escape(name)}</b>（提交者 ${escape(ownerEmail)}）进入人工审核队列。</p>`,
          `<p>原因：${escape(reason)}</p>`,
          `<p>审核入口：https://www.chengbuwan.com/admin/games</p>`,
        ].join("\n"),
      },
    });
  } catch (error) {
    console.log(
      `game manual-review notify failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
  }
}

// --- handlers ---

function publicGame(row: typeof userGame.$inferSelect) {
  return {
    slug: row.slug,
    name: row.name,
    line: row.line,
    author: row.authorName,
    createdAt: row.createdAt.getTime(),
  };
}

async function readJsonCapped(request: Request): Promise<unknown> {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > BODY_CAP) {
    throw new Error("请求体过大。");
  }
  return JSON.parse(text) as unknown;
}

function randomSlug(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const rand = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `ug-${rand}`;
}

export async function handleGames(
  request: Request,
  env: Env,
): Promise<Response> {
  const url = new URL(request.url);
  const action = url.pathname.replace(/^\/api\/games\/?/, "");
  const db = getDb(env);

  if (request.method === "GET" && action === "list") {
    const rows = await db
      .select()
      .from(userGame)
      .where(eq(userGame.status, "approved"))
      .orderBy(desc(userGame.createdAt))
      .limit(100);
    return json({ games: rows.map(publicGame) });
  }

  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  if (request.method === "GET" && action === "mine") {
    const rows = await db
      .select()
      .from(userGame)
      .where(eq(userGame.ownerId, user.id))
      .orderBy(desc(userGame.createdAt));
    return json({
      games: rows.map((row) => ({
        ...publicGame(row),
        id: row.id,
        status: row.status,
        reviewReason: row.reviewReason,
      })),
    });
  }

  if (request.method === "POST" && action === "submit") {
    let body: { name?: unknown; line?: unknown; html?: unknown };
    try {
      body = (await readJsonCapped(request)) as typeof body;
    } catch {
      return fail("提交内容无法解析，或文件过大。");
    }
    const checked = validateSubmission(body);
    if (typeof checked === "string") return fail(checked);

    const dayAgo = new Date(Date.now() - 24 * 3600_000);
    const [pending, total, today] = await Promise.all([
      db
        .select({ n: count() })
        .from(userGame)
        .where(
          and(eq(userGame.ownerId, user.id), eq(userGame.status, "pending")),
        ),
      db
        .select({ n: count() })
        .from(userGame)
        .where(eq(userGame.ownerId, user.id)),
      db
        .select({ n: count() })
        .from(userGame)
        .where(
          and(eq(userGame.ownerId, user.id), gte(userGame.createdAt, dayAgo)),
        ),
    ]);
    if ((pending[0]?.n ?? 0) >= MAX_PENDING_PER_USER) {
      return fail(
        `待审核游戏已达上限（${MAX_PENDING_PER_USER} 个），等审核完再提交。`,
        429,
      );
    }
    if ((total[0]?.n ?? 0) >= MAX_GAMES_PER_USER) {
      return fail(
        `游戏数量已达上限（${MAX_GAMES_PER_USER} 个），先删掉不玩的。`,
        429,
      );
    }
    if ((today[0]?.n ?? 0) >= MAX_SUBMITS_PER_DAY) {
      return fail("今天提交次数已达上限，明天再来。", 429);
    }

    const slug = randomSlug();
    const r2Key = `games/${slug}.html`;
    const bytes = new TextEncoder().encode(checked.html);
    await env.R2.put(r2Key, bytes, {
      httpMetadata: { contentType: "text/html; charset=utf-8" },
    });
    const verdict = await reviewGame(
      env,
      checked.html,
      checked.name,
      checked.line,
    );
    const [row] = await db
      .insert(userGame)
      .values({
        slug,
        ownerId: user.id,
        authorName: user.name || user.email.split("@")[0] || "用户",
        name: checked.name,
        line: checked.line,
        r2Key,
        sizeBytes: bytes.length,
        status: verdict.status,
        reviewReason: verdict.reason,
      })
      .returning();
    if (verdict.status === "pending") {
      await notifyPendingGame(
        env,
        checked.name,
        user.email || user.id,
        verdict.reason ?? "",
      );
    }
    return json({
      game: {
        ...publicGame(row),
        id: row.id,
        status: row.status,
        reviewReason: row.reviewReason,
      },
    });
  }

  if (request.method === "DELETE" && action === "mine") {
    const id = Number(url.searchParams.get("id"));
    if (!Number.isInteger(id)) return fail("缺少游戏 id。");
    const row = await db.query.userGame.findFirst({
      where: and(eq(userGame.id, id), eq(userGame.ownerId, user.id)),
    });
    if (!row) return fail("游戏不存在。", 404);
    await env.R2.delete(row.r2Key);
    await db.delete(userGame).where(eq(userGame.id, id));
    return json({ ok: true });
  }

  // Admin: review queue + takedown.
  if (
    action === "admin" ||
    action === "admin/review" ||
    action === "admin/remove" ||
    action === "admin/preview"
  ) {
    if (user.role !== "admin") return fail("需要管理员权限。", 403);
    if (request.method === "GET" && action === "admin/preview") {
      // Sandboxed preview so the admin can play a pending game
      // before deciding; same CSP as the public serving path.
      const id = Number(url.searchParams.get("id"));
      const row = Number.isInteger(id)
        ? await db.query.userGame.findFirst({ where: eq(userGame.id, id) })
        : null;
      if (!row) return fail("游戏不存在。", 404);
      const object = await env.R2.get(row.r2Key);
      if (!object) return fail("游戏文件不存在。", 404);
      return new Response(injectStorageShim(await object.text()), {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-security-policy": GAME_CSP,
          "x-content-type-options": "nosniff",
          "referrer-policy": "no-referrer",
          "cache-control": "no-store",
        },
      });
    }
    if (request.method === "GET" && action === "admin") {
      const rows = await db
        .select()
        .from(userGame)
        .orderBy(desc(userGame.createdAt))
        .limit(200);
      return json({
        games: rows.map((row) => ({
          ...publicGame(row),
          id: row.id,
          status: row.status,
          reviewReason: row.reviewReason,
          sizeBytes: row.sizeBytes,
        })),
      });
    }
    if (request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as {
        id?: unknown;
        approve?: unknown;
      };
      const id = Number(body.id);
      if (!Number.isInteger(id)) return fail("缺少游戏 id。");
      const row = await db.query.userGame.findFirst({
        where: eq(userGame.id, id),
      });
      if (!row) return fail("游戏不存在。", 404);
      if (action === "admin/review") {
        const approve = body.approve === true;
        await db
          .update(userGame)
          .set({
            status: approve ? "approved" : "rejected",
            reviewReason: approve ? null : "人工审核未通过。",
            updatedAt: new Date(),
          })
          .where(eq(userGame.id, id));
        return json({ ok: true, status: approve ? "approved" : "rejected" });
      }
      await db
        .update(userGame)
        .set({
          status: "removed",
          reviewReason: "已被管理员下架。",
          updatedAt: new Date(),
        })
        .where(eq(userGame.id, id));
      return json({ ok: true, status: "removed" });
    }
  }

  return fail("未知操作。", 404);
}

/** Serve an approved user game, sandboxed. Pending/rejected 404. */
export async function serveUserGame(env: Env, slug: string): Promise<Response> {
  if (!/^ug-[0-9a-f]{12}$/.test(slug))
    return new Response("Not found", { status: 404 });
  const db = getDb(env);
  const row = await db.query.userGame.findFirst({
    where: and(eq(userGame.slug, slug), eq(userGame.status, "approved")),
  });
  if (!row) return new Response("Not found", { status: 404 });
  const object = await env.R2.get(row.r2Key);
  if (!object) return new Response("Not found", { status: 404 });
  const html = injectStorageShim(await object.text());
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": GAME_CSP,
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cache-control": "public, max-age=60",
    },
  });
}
