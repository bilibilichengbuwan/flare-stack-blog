import { and, desc, eq, gte } from "drizzle-orm";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { user as userTable } from "@/lib/db/schema/auth.table";
import { sslOrder } from "@/lib/db/schema/ssl.table";
import { serverEnv } from "@/lib/env/server.env";
import { isOwnerDomain } from "@/features/hosting/hosting-guard.server";

/**
 * Free SSL (/ssl), merged from the standalone freessl site.
 *
 * Issuance stays in the freessl Worker (the ACME client with its own
 * D1); this handler is the blog-side front door. It authenticates the
 * blog session, records ownership in ssl_order, and proxies order
 * operations to freessl over the internal channel (shared secret in
 * Worker secrets, same channel hosting custom-domain SSL uses). The
 * internal channel can reach every blog-created order, so ownership is
 * always checked against ssl_order here before proxying — a user can
 * only ever see, check, download or delete their own certificates.
 * Certificate/key contents pass through to the owner only and are
 * never logged.
 */

const FREESSL_BASE = "https://freessl.chengbuwan.com";
const MAX_DOMAINS = 10;
const DAILY_ORDER_LIMIT = 10;
const PENDING_ORDER_LIMIT = 5;
/** Minimum gap between CA validation triggers for one order. */
const CHECK_MIN_INTERVAL_MS = 8_000;
const BODY_CAP = 64 * 1024;

const CAS = ["letsencrypt", "zerossl"] as const;
type Ca = (typeof CAS)[number];

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function fail(message: string, status = 400): Response {
  return json({ error: message }, status);
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

interface SessionUser {
  id: string;
  role: string | null;
  email: string;
}

/** Signed-in non-banned user, or the refusal Response. Ban read from DB. */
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
        { error: "请先登录再申请免费证书。", code: "LOGIN_REQUIRED" },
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
    };
  } catch {
    return json(
      { error: "请先登录再申请免费证书。", code: "LOGIN_REQUIRED" },
      401,
    );
  }
}

// --- domain parsing (mirrors freessl's parseDomains) ---

function isDomain(d: string): boolean {
  if (
    !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
      d,
    )
  ) {
    return false;
  }
  return d.length <= 253;
}

/** Normalize and validate the domain list; throws with a user message. */
export function parseSslDomains(input: unknown): string[] {
  const list = Array.isArray(input) ? input : str(input).split(/[\s,;]+/);
  const out: string[] = [];
  for (const raw of list) {
    const item = str(raw)
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "")
      .replace(/\.$/, "");
    if (!item) continue;
    const base = item.startsWith("*.") ? item.slice(2) : item;
    if (!isDomain(base)) throw new Error(`域名无效：${item}`);
    out.push(item);
  }
  if (!out.length) throw new Error("请至少填写一个域名。");
  if (out.length > MAX_DOMAINS) {
    throw new Error(`域名数量超过上限（${MAX_DOMAINS} 个）。`);
  }
  if (new Set(out).size !== out.length) throw new Error("存在重复域名。");
  return out;
}

/** Anti-abuse gate for new orders (login is required before this). */
export function sslOrderGate(counts: {
  last24h: number;
  pending: number;
}): string | null {
  if (counts.last24h >= DAILY_ORDER_LIMIT) {
    return `今日申请次数已达上限（每天 ${DAILY_ORDER_LIMIT} 单），请明天再试。`;
  }
  if (counts.pending >= PENDING_ORDER_LIMIT) {
    return `同时待验证的订单太多了（最多 ${PENDING_ORDER_LIMIT} 单），先完成或删除之前的再申请。`;
  }
  return null;
}

// --- freessl internal API ---

interface FreesslOrder {
  id: string;
  ca: string;
  ca_label?: string;
  domains: string[];
  method: string;
  key_type: string;
  status: string;
  error: string | null;
  created_at: number;
  issued_at: number | null;
  expires_at: number | null;
  has_cert: boolean;
  has_server_key: boolean;
}

interface FreesslChallenge {
  domain: string;
  type: string;
  name?: string;
  value?: string;
  url?: string;
  content?: string;
  status: string;
  error: string | null;
}

async function freessl(
  env: Env,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const token = serverEnv(env).FREESSL_INTERNAL_TOKEN;
  if (!token) return { status: 503, data: { error: "SSL 服务未配置。" } };
  try {
    const res = await fetch(`${FREESSL_BASE}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        "x-internal-token": token,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    return { status: res.status, data };
  } catch {
    return { status: 503, data: { error: "SSL 服务暂时连不上，稍后再试。" } };
  }
}

type OrderRow = typeof sslOrder.$inferSelect;

function orderPayload(row: OrderRow) {
  let domains: string[] = [];
  try {
    domains = JSON.parse(row.domains) as string[];
  } catch {
    domains = [];
  }
  return {
    id: row.id,
    domains,
    ca: row.ca,
    caLabel: row.ca === "zerossl" ? "ZeroSSL" : "Let's Encrypt",
    method: row.method,
    keyType: row.keyType,
    status: row.status,
    error: row.error,
    keySaved: row.keySaved,
    createdAt: row.createdAt.getTime(),
    issuedAt: row.issuedAt?.getTime() ?? null,
    expiresAt: row.expiresAt?.getTime() ?? null,
  };
}

/** Fold a freessl order state into the cached blog row. */
async function syncRow(
  env: Env,
  row: OrderRow,
  remote: FreesslOrder,
): Promise<OrderRow> {
  const status = (
    ["pending", "processing", "issued", "invalid"].includes(remote.status)
      ? remote.status
      : row.status
  ) as OrderRow["status"];
  const values = {
    status,
    error: remote.error ?? null,
    issuedAt: remote.issued_at ? new Date(remote.issued_at) : row.issuedAt,
    expiresAt: remote.expires_at ? new Date(remote.expires_at) : row.expiresAt,
    updatedAt: new Date(),
  };
  const db = getDb(env);
  await db.update(sslOrder).set(values).where(eq(sslOrder.id, row.id));
  return { ...row, ...values };
}

async function markGone(env: Env, row: OrderRow): Promise<OrderRow> {
  const values = { status: "gone" as const, updatedAt: new Date() };
  const db = getDb(env);
  await db.update(sslOrder).set(values).where(eq(sslOrder.id, row.id));
  return { ...row, ...values };
}

async function ownedRow(
  env: Env,
  userId: string,
  id: number,
): Promise<OrderRow | null> {
  const db = getDb(env);
  const row = await db.query.sslOrder.findFirst({
    where: and(eq(sslOrder.id, id), eq(sslOrder.ownerId, userId)),
  });
  return row ?? null;
}

async function readJsonCapped(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > BODY_CAP) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export async function handleSsl(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/ssl\/?/, "");
  const method = request.method;

  // CA availability for the form; no account data, safe unauthenticated.
  if (path === "status" && method === "GET") {
    const res = await freessl(env, "GET", "/api/status");
    if (res.status !== 200) return fail("SSL 服务暂时连不上，稍后再试。", 503);
    return json({ cas: res.data.cas ?? [], limits: res.data.limits ?? null });
  }

  const user = await requireUser(request, env);
  if (user instanceof Response) return user;
  const db = getDb(env);

  if (path === "orders" && method === "GET") {
    const rows = await db.query.sslOrder.findMany({
      where: eq(sslOrder.ownerId, user.id),
      orderBy: [desc(sslOrder.createdAt)],
      limit: 100,
    });
    // Refresh in-flight orders so the list is current after a reload.
    const refreshed: OrderRow[] = [];
    let budget = 10;
    for (const row of rows) {
      if (
        budget > 0 &&
        (row.status === "pending" || row.status === "processing")
      ) {
        budget--;
        const res = await freessl(
          env,
          "GET",
          `/api/orders/${row.freesslOrderId}`,
        );
        const remote = res.data.order as FreesslOrder | undefined;
        if (res.status === 200 && remote) {
          refreshed.push(await syncRow(env, row, remote));
          continue;
        }
        if (res.status === 404) {
          refreshed.push(await markGone(env, row));
          continue;
        }
      }
      refreshed.push(row);
    }
    return json({ orders: refreshed.map(orderPayload) });
  }

  if (path === "orders" && method === "POST") {
    const body = (await readJsonCapped(request)) as Record<
      string,
      unknown
    > | null;
    if (!body) return fail("请求体无效。");
    let domains: string[];
    try {
      domains = parseSslDomains(body.domains);
    } catch (error) {
      return fail(error instanceof Error ? error.message : "域名无效。");
    }
    const ca = str(body.ca) as Ca;
    if (!CAS.includes(ca)) return fail("不支持的证书颁发机构。");
    const verifyMethod = body.method === "http01" ? "http01" : "dns01";
    const keyType = body.key_type === "rsa2048" ? "rsa2048" : "ec256";
    if (domains.some((d) => d.startsWith("*.")) && verifyMethod !== "dns01") {
      return fail("通配符域名仅支持 DNS 验证。");
    }
    // The owner's own domains are off limits to other accounts: nobody
    // else can pass validation for them, and failed attempts burn CA
    // quota. The admin account itself may still apply.
    if (user.role !== "admin") {
      const own = domains.find((d) => isOwnerDomain(d.replace(/^\*\./, "")));
      if (own) return fail(`域名 ${own} 是本站域名，不能在这里申请。`);
    }
    const csrB64 = str(body.csr_b64);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(csrB64) || csrB64.length < 100) {
      return fail("CSR 无效，请刷新页面重试。");
    }
    const saveKey = body.save_key === true;
    const keyPem = saveKey ? str(body.key_pem) : "";
    if (saveKey && !keyPem.includes("PRIVATE KEY")) {
      return fail("私钥无效，请刷新页面重试。");
    }

    const since = new Date(Date.now() - 24 * 3600_000);
    const recent = await db.query.sslOrder.findMany({
      where: and(eq(sslOrder.ownerId, user.id), gte(sslOrder.createdAt, since)),
      columns: { status: true },
    });
    const gate = sslOrderGate({
      last24h: recent.length,
      pending: recent.filter(
        (r) => r.status === "pending" || r.status === "processing",
      ).length,
    });
    if (gate) return fail(gate, 429);

    const res = await freessl(env, "POST", "/api/orders", {
      domains,
      ca,
      method: verifyMethod,
      key_type: keyType,
      csr_b64: csrB64,
      save_key: saveKey,
      ...(saveKey ? { key_pem: keyPem } : {}),
    });
    const remote = res.data.order as FreesslOrder | undefined;
    if (res.status !== 200 || !remote?.id) {
      const message =
        typeof res.data.error === "string"
          ? res.data.error
          : "下单失败，稍后再试。";
      return fail(message, res.status === 429 ? 429 : 400);
    }
    const now = new Date();
    const inserted = await db
      .insert(sslOrder)
      .values({
        ownerId: user.id,
        freesslOrderId: remote.id,
        domains: JSON.stringify(domains),
        ca,
        method: verifyMethod,
        keyType,
        status: "pending",
        keySaved: saveKey,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return json({
      order: orderPayload(inserted[0]),
      challenges: (res.data.challenges ?? []) as FreesslChallenge[],
    });
  }

  const match = path.match(/^orders\/(\d+)(\/(check|cert|key))?$/);
  if (match) {
    const id = Number(match[1]);
    const sub = match[3] ?? "";
    const row = await ownedRow(env, user.id, id);
    if (!row) return fail("订单不存在。", 404);

    if (!sub && method === "GET") {
      const res = await freessl(
        env,
        "GET",
        `/api/orders/${row.freesslOrderId}`,
      );
      const remote = res.data.order as FreesslOrder | undefined;
      if (res.status === 404) {
        return json({
          order: orderPayload(await markGone(env, row)),
          challenges: [],
        });
      }
      if (res.status !== 200 || !remote) {
        return fail("SSL 服务暂时连不上，稍后再试。", 503);
      }
      const synced = await syncRow(env, row, remote);
      return json({
        order: orderPayload(synced),
        challenges: (res.data.challenges ?? []) as FreesslChallenge[],
      });
    }

    if (sub === "check" && method === "POST") {
      // Throttle CA validation triggers; a too-soon poll just reads the
      // current state instead of poking the CA again.
      const throttled =
        Date.now() - row.updatedAt.getTime() < CHECK_MIN_INTERVAL_MS &&
        (row.status === "pending" || row.status === "processing");
      const res = throttled
        ? await freessl(env, "GET", `/api/orders/${row.freesslOrderId}`)
        : await freessl(env, "POST", `/api/orders/${row.freesslOrderId}/check`);
      const remote = res.data.order as FreesslOrder | undefined;
      if (res.status === 404) {
        return json({
          order: orderPayload(await markGone(env, row)),
          challenges: [],
        });
      }
      if (res.status !== 200 || !remote) {
        return fail("SSL 服务暂时连不上，稍后再试。", 503);
      }
      const synced = await syncRow(env, row, remote);
      return json({
        order: orderPayload(synced),
        challenges: (res.data.challenges ?? []) as FreesslChallenge[],
      });
    }

    if ((sub === "cert" || sub === "key") && method === "GET") {
      const token = serverEnv(env).FREESSL_INTERNAL_TOKEN;
      if (!token) return fail("SSL 服务未配置。", 503);
      const res = await fetch(
        `${FREESSL_BASE}/api/orders/${row.freesslOrderId}/${sub}`,
        {
          headers: { "x-internal-token": token },
          signal: AbortSignal.timeout(30_000),
        },
      ).catch(() => null);
      if (!res) return fail("SSL 服务暂时连不上，稍后再试。", 503);
      if (!res.ok) {
        return fail(
          sub === "cert" ? "证书尚未签发。" : "服务器未保存该订单的私钥。",
          404,
        );
      }
      const pem = await res.text();
      const first = (orderPayload(row).domains[0] ?? "cert").replace(
        /[*.]/g,
        "",
      );
      const filename =
        sub === "cert" ? `fullchain_${first}.pem` : `private_${first}.pem`;
      return new Response(pem, {
        headers: {
          "content-type": "application/x-pem-file; charset=utf-8",
          "content-disposition": `attachment; filename="${filename}"`,
          "cache-control": "no-store",
        },
      });
    }

    if (!sub && method === "DELETE") {
      await freessl(env, "DELETE", `/api/orders/${row.freesslOrderId}`);
      await db.delete(sslOrder).where(eq(sslOrder.id, row.id));
      return json({ ok: true });
    }
  }

  return fail("接口不存在。", 404);
}
