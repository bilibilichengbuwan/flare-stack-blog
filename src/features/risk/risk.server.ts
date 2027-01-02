import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { riskBan, riskEvent, riskWhitelist, user } from "@/lib/db/schema";
import { getRateLimiter } from "@/lib/do/rate-limiter-binding";
import { rateLimitKeyFromIp } from "@/lib/http/rate-limit-key";
import {
  RISK_RULES,
  banLevelFor,
  shouldBan,
  type RiskRuleId,
} from "./risk-rules";

/**
 * 风控系统：自动封禁。
 *
 * 写入节制（2027-01-01 D1 额度事故的教训）：
 * - 普通请求：零计数、零写库。封禁检查只在敏感写接口上做，
 *   且走 isolate 内存缓存（30 秒），缓存未命中才读一次 D1。
 * - 失败/滥用信号：只写 Durable Object 滑动窗口，不写 D1。
 * - 触发封禁：D1 写 2 行（封禁 + 事件）。一个主体一小时最多
 *   触发一次，攻击流量再大写入也只随被封主体数增长。
 * - 管理员账号永不封禁；白名单主体永不自动封禁。
 */

let tablesReady: Promise<void> | null = null;

/** 表不存在时建表（每 isolate 一次）；迁移文件 0052 是正式记录。 */
function ensureTables(env: Env): Promise<void> {
  tablesReady ??= (async () => {
    const stmts = [
      `CREATE TABLE IF NOT EXISTS risk_ban (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, subject_type text NOT NULL, subject text NOT NULL, rule text NOT NULL, reason text NOT NULL, level integer DEFAULT 0 NOT NULL, created_at integer NOT NULL, expires_at integer NOT NULL, lifted_at integer, lifted_by text)`,
      `CREATE INDEX IF NOT EXISTS risk_ban_subject_idx ON risk_ban (subject_type, subject)`,
      `CREATE INDEX IF NOT EXISTS risk_ban_expires_idx ON risk_ban (expires_at)`,
      `CREATE TABLE IF NOT EXISTS risk_event (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, kind text NOT NULL, subject_type text NOT NULL, subject text NOT NULL, rule text, detail text, created_at integer NOT NULL)`,
      `CREATE INDEX IF NOT EXISTS risk_event_created_idx ON risk_event (created_at)`,
      `CREATE TABLE IF NOT EXISTS risk_whitelist (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, subject_type text NOT NULL, subject text NOT NULL, note text, created_at integer NOT NULL)`,
      `CREATE INDEX IF NOT EXISTS risk_whitelist_subject_idx ON risk_whitelist (subject_type, subject)`,
    ];
    for (const sql of stmts) await env.DB.prepare(sql).run();
  })().catch((error) => {
    tablesReady = null;
    throw error;
  });
  return tablesReady;
}

export function ipSubject(request: Request): string {
  return rateLimitKeyFromIp(request.headers.get("cf-connecting-ip"));
}

// 封禁检查内存缓存：subject -> {expiresAt|null, checkedAt}
const banCache = new Map<
  string,
  { expiresAt: number | null; reason: string | null; checkedAt: number }
>();
const BAN_CACHE_MS = 30 * 1000;

async function activeBan(
  env: Env,
  subjectType: "ip" | "user",
  subject: string,
): Promise<{ expiresAt: number; reason: string } | null> {
  const key = `${subjectType}:${subject}`;
  const now = Date.now();
  const cached = banCache.get(key);
  if (cached && now - cached.checkedAt < BAN_CACHE_MS) {
    return cached.expiresAt && cached.expiresAt > now
      ? { expiresAt: cached.expiresAt, reason: cached.reason ?? "" }
      : null;
  }
  await ensureTables(env);
  const db = getDb(env);
  const rows = await db
    .select()
    .from(riskBan)
    .where(
      and(
        eq(riskBan.subjectType, subjectType),
        eq(riskBan.subject, subject),
        isNull(riskBan.liftedAt),
        gt(riskBan.expiresAt, new Date(now)),
      ),
    )
    .orderBy(desc(riskBan.expiresAt))
    .limit(1);
  const row = rows[0];
  banCache.set(key, {
    expiresAt: row ? row.expiresAt.getTime() : null,
    reason: row?.reason ?? null,
    checkedAt: now,
  });
  if (banCache.size > 5000) banCache.clear();
  return row
    ? { expiresAt: row.expiresAt.getTime(), reason: row.reason }
    : null;
}

function bannedResponse(expiresAt: number, reason: string): Response {
  const retryAfterSec = Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000));
  return Response.json(
    {
      code: "RISK_BANNED",
      error: `操作太频繁，已临时限制。${reason}，${new Date(expiresAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })} 后自动恢复。如有误封请联系站长。`,
      message: "Temporarily restricted by risk control",
      retryAfterMs: retryAfterSec * 1000,
      expiresAt,
    },
    { status: 403, headers: { "Retry-After": String(retryAfterSec) } },
  );
}

/**
 * 敏感写接口入口检查：IP 被封直接 403。只挂在登录/验证码/评论等
 * 写路径上，普通浏览不受影响（也不查库）。
 */
export async function checkIpBan(
  request: Request,
  env: Env,
): Promise<Response | null> {
  try {
    const ban = await activeBan(env, "ip", ipSubject(request));
    return ban ? bannedResponse(ban.expiresAt, ban.reason) : null;
  } catch {
    return null; // 风控故障不能拖垮登录，宁可放行
  }
}

export async function getUserBan(env: Env, userId: string) {
  try { return await activeBan(env, "user", userId); } catch { return null; }
}

async function syncFreeze(env: Env, userId: string, until: number | null) {
  try {
    const { syncFreezeForUser } = await import("@/features/hosting/hosting.server");
    await syncFreezeForUser(env, userId, until);
  } catch { /* freeze sync best-effort; blog-side guard still blocks */ }
}

export async function checkUserBan(
  env: Env,
  userId: string,
): Promise<Response | null> {
  try {
    const ban = await activeBan(env, "user", userId);
    return ban ? bannedResponse(ban.expiresAt, ban.reason) : null;
  } catch {
    return null;
  }
}

async function isWhitelisted(
  env: Env,
  subjectType: "ip" | "user",
  subject: string,
): Promise<boolean> {
  const db = getDb(env);
  const rows = await db
    .select({ id: riskWhitelist.id })
    .from(riskWhitelist)
    .where(
      and(
        eq(riskWhitelist.subjectType, subjectType),
        eq(riskWhitelist.subject, subject),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

async function isAdminUser(env: Env, userId: string): Promise<boolean> {
  const db = getDb(env);
  const rows = await db
    .select({ role: user.role })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);
  return rows[0]?.role === "admin";
}

/**
 * 记一次失败/滥用信号。达到阈值自动封禁（分级时长），
 * 已在封禁中、白名单、管理员账号都跳过。永不抛错给调用方。
 */
export async function recordRiskSignal(
  env: Env,
  ruleId: RiskRuleId,
  subject: string,
): Promise<void> {
  try {
    const rule = RISK_RULES[ruleId];
    if (!subject || subject === "unknown") return;
    await ensureTables(env);
    if (await activeBan(env, rule.subject, subject)) return;
    if (await isWhitelisted(env, rule.subject, subject)) return;
    if (rule.subject === "user" && (await isAdminUser(env, subject))) return;

    const limiter = await getRateLimiter(`risk:${ruleId}:${subject}`);
    const count = await limiter.hitWindow({ windowMs: rule.windowMs });
    if (!shouldBan(rule, count)) return;

    const db = getDb(env);
    const now = Date.now();
    const prior = await db
      .select({ id: riskBan.id })
      .from(riskBan)
      .where(
        and(
          eq(riskBan.subjectType, rule.subject),
          eq(riskBan.subject, subject),
          gt(riskBan.createdAt, new Date(now - 7 * 24 * 60 * 60 * 1000)),
        ),
      );
    const { level, durationMs, label } = banLevelFor(prior.length);
    const reason = `${rule.label}（${Math.round(rule.windowMs / 60000)} 分钟内 ${count} 次），封禁 ${label}`;
    const expiresAt = now + durationMs;
    await db.insert(riskBan).values({
      subjectType: rule.subject,
      subject,
      rule: ruleId,
      reason,
      level,
      createdAt: new Date(now),
      expiresAt: new Date(expiresAt),
    });
    await db.insert(riskEvent).values({
      kind: "ban",
      subjectType: rule.subject,
      subject,
      rule: ruleId,
      detail: reason,
      createdAt: new Date(now),
    });
    banCache.set(`${rule.subject}:${subject}`, {
      expiresAt,
      reason,
      checkedAt: now,
    });
    if (rule.subject === "user") await syncFreeze(env, subject, expiresAt);
    await limiter.clearWindow();
  } catch {
    // 风控自身故障只记录不扩散
  }
}

/** IP 信号的便捷入口。 */
export function recordIpSignal(
  env: Env,
  request: Request,
  ruleId: RiskRuleId,
): Promise<void> {
  return recordRiskSignal(env, ruleId, ipSubject(request));
}

// ---------- 管理员后台 API ----------

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

/**
 * GET/POST /api/admin/risk — 管理员查看封禁/事件/白名单，
 * 解封、加/删白名单、手动封禁。
 */
export async function handleAdminRisk(
  request: Request,
  env: Env,
): Promise<Response> {
  const db = getDb(env);
  let session: Awaited<
    ReturnType<ReturnType<typeof getAuth>["api"]["getSession"]>
  >;
  try {
    session = await getAuth({ db, env }).api.getSession({
      headers: request.headers,
    });
  } catch {
    session = null;
  }
  if (!session?.user?.id)
    return json({ error: "请先登录。", code: "LOGIN_REQUIRED" }, 401);
  if ((session.user as { role?: string }).role !== "admin") {
    return json({ error: "需要管理员权限。", code: "FORBIDDEN" }, 403);
  }
  await ensureTables(env);
  const now = Date.now();

  if (request.method === "GET") {
    const bans = await db
      .select()
      .from(riskBan)
      .orderBy(desc(riskBan.createdAt))
      .limit(100);
    const events = await db
      .select()
      .from(riskEvent)
      .orderBy(desc(riskEvent.createdAt))
      .limit(100);
    const whitelist = await db
      .select()
      .from(riskWhitelist)
      .orderBy(desc(riskWhitelist.createdAt))
      .limit(100);
    return json({
      rules: Object.values(RISK_RULES).map((r) => ({
        id: r.id,
        label: r.label,
        windowMinutes: Math.round(r.windowMs / 60000),
        threshold: r.threshold,
        subject: r.subject,
      })),
      bans: bans.map((b) => ({
        id: b.id,
        subjectType: b.subjectType,
        subject: b.subject,
        rule: b.rule,
        reason: b.reason,
        level: b.level,
        createdAt: b.createdAt.getTime(),
        expiresAt: b.expiresAt.getTime(),
        liftedAt: b.liftedAt?.getTime() ?? null,
        active: !b.liftedAt && b.expiresAt.getTime() > now,
      })),
      events: events.map((e) => ({
        id: e.id,
        kind: e.kind,
        subjectType: e.subjectType,
        subject: e.subject,
        rule: e.rule,
        detail: e.detail,
        createdAt: e.createdAt.getTime(),
      })),
      whitelist: whitelist.map((w) => ({
        id: w.id,
        subjectType: w.subjectType,
        subject: w.subject,
        note: w.note,
        createdAt: w.createdAt.getTime(),
      })),
    });
  }

  if (request.method !== "POST")
    return json({ error: "method not allowed" }, 405);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "请求体不合法。" }, 400);
  }
  const action = String(body.action ?? "");

  if (action === "lift") {
    const id = Number(body.id);
    if (!Number.isInteger(id)) return json({ error: "id 不合法。" }, 400);
    const rows = await db
      .select()
      .from(riskBan)
      .where(eq(riskBan.id, id))
      .limit(1);
    const ban = rows[0];
    if (!ban) return json({ error: "封禁记录不存在。" }, 404);
    await db
      .update(riskBan)
      .set({ liftedAt: new Date(now), liftedBy: session.user.id })
      .where(eq(riskBan.id, id));
    await db.insert(riskEvent).values({
      kind: "lift",
      subjectType: ban.subjectType,
      subject: ban.subject,
      rule: ban.rule,
      detail: "管理员解封",
      createdAt: new Date(now),
    });
    banCache.delete(`${ban.subjectType}:${ban.subject}`);
    if (ban.subjectType === "user") {
      const still = await activeBan(env, "user", ban.subject).catch(() => null);
      await syncFreeze(env, ban.subject, still?.expiresAt ?? null);
    }
    return json({ ok: true });
  }

  if (action === "whitelist-add" || action === "whitelist-remove") {
    const subjectType = body.subjectType === "user" ? "user" : "ip";
    const subject = String(body.subject ?? "")
      .trim()
      .slice(0, 128);
    if (!subject) return json({ error: "subject 不能为空。" }, 400);
    if (action === "whitelist-add") {
      if (!(await isWhitelisted(env, subjectType, subject))) {
        await db.insert(riskWhitelist).values({
          subjectType,
          subject,
          note: String(body.note ?? "").slice(0, 200) || null,
          createdAt: new Date(now),
        });
      }
    } else {
      await db
        .delete(riskWhitelist)
        .where(
          and(
            eq(riskWhitelist.subjectType, subjectType),
            eq(riskWhitelist.subject, subject),
          ),
        );
    }
    await db.insert(riskEvent).values({
      kind: action,
      subjectType,
      subject,
      detail: action === "whitelist-add" ? "加入白名单" : "移出白名单",
      createdAt: new Date(now),
    });
    return json({ ok: true });
  }

  if (action === "ban") {
    const subjectType = body.subjectType === "user" ? "user" : "ip";
    const subject = String(body.subject ?? "")
      .trim()
      .slice(0, 128);
    const hours = Math.min(24 * 30, Math.max(1, Number(body.hours) || 24));
    if (!subject) return json({ error: "subject 不能为空。" }, 400);
    if (subjectType === "user" && (await isAdminUser(env, subject))) {
      return json({ error: "管理员账号不能封禁。" }, 400);
    }
    const reason = String(body.reason ?? "管理员手动封禁").slice(0, 200);
    const expiresAt = now + hours * 60 * 60 * 1000;
    await db.insert(riskBan).values({
      subjectType,
      subject,
      rule: "manual",
      reason,
      level: 0,
      createdAt: new Date(now),
      expiresAt: new Date(expiresAt),
    });
    await db.insert(riskEvent).values({
      kind: "ban",
      subjectType,
      subject,
      rule: "manual",
      detail: reason,
      createdAt: new Date(now),
    });
    banCache.set(`${subjectType}:${subject}`, {
      expiresAt,
      reason,
      checkedAt: now,
    });
    if (subjectType === "user") await syncFreeze(env, subject, expiresAt);
    return json({ ok: true });
  }

  return json({ error: "未知操作。" }, 400);
}
