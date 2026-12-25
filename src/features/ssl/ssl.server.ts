import { and, desc, eq, gte } from "drizzle-orm";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { user as userTable } from "@/lib/db/schema/auth.table";
import { sslOrder } from "@/lib/db/schema/ssl.table";
import { serverEnv } from "@/lib/env/server.env";
import { isOwnerDomain } from "@/features/hosting/hosting-guard.server";
import {
  acmeDecryptText,
  acmeStatus,
  checkAcmeOrder,
  createAcmeOrder,
  deleteAcmeOrder,
  getAcmeOrderView,
  importFreesslSecrets,
  loadAcmeOrder,
  type AcmeCa,
} from "./acme.server";

/**
 * Free SSL (/ssl). Issuance runs inside the blog Worker itself
 * (acme.server.ts, ported from the retired freessl standalone site);
 * this handler authenticates the blog session, records ownership in
 * ssl_order, and drives the ACME order in ssl_acme_order. Ownership
 * is always checked against ssl_order first — a user can only ever
 * see, check, download or delete their own certificates.
 * Certificate/key contents go to the owner only and are never logged.
 */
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

// --- domain parsing ---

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

/** Fold an ACME order state into the cached blog row. */
interface RemoteOrder {
  status: string;
  error: string | null;
  issued_at: number | null;
  expires_at: number | null;
}

async function syncRow(
  env: Env,
  row: OrderRow,
  remote: RemoteOrder,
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
    try {
      return json(await acmeStatus(env));
    } catch {
      return fail("SSL 服务暂时不可用，稍后再试。", 503);
    }
  }

  // One-time worker-to-worker secret transfer from the retired freessl
  // Worker. Shared internal token; response carries counts only.
  if (path === "internal-import" && method === "POST") {
    const token = serverEnv(env).FREESSL_INTERNAL_TOKEN;
    if (!token || request.headers.get("x-internal-token") !== token) {
      return fail("unauthorized", 401);
    }
    const text = await request.text();
    if (text.length > 1024 * 1024) return fail("请求体过大。", 413);
    let payload: Parameters<typeof importFreesslSecrets>[1];
    try {
      payload = JSON.parse(text) as typeof payload;
    } catch {
      return fail("请求体无效。");
    }
    const result = await importFreesslSecrets(env, payload);
    return json({ ok: true, ...result });
  }

  // Internal automation channel (same shared token as cert-sync):
  // create/check ACME orders without a blog session. Used for
  // issuance verification and future automation; ownership rows are
  // the caller's responsibility.
  if (path === "internal-order" && method === "POST") {
    const token = serverEnv(env).FREESSL_INTERNAL_TOKEN;
    if (!token || request.headers.get("x-internal-token") !== token) {
      return fail("unauthorized", 401);
    }
    const body = (await readJsonCapped(request)) as Record<
      string,
      unknown
    > | null;
    if (!body) return fail("请求体无效。");
    try {
      if (typeof body.check === "string") {
        const view = await checkAcmeOrder(env, body.check);
        if (!view) return fail("订单不存在。", 404);
        return json(view);
      }
      const domains = parseSslDomains(body.domains);
      const ca = str(body.ca) as Ca;
      if (!CAS.includes(ca)) return fail("不支持的证书颁发机构。");
      const created = await createAcmeOrder(env, {
        domains,
        ca: ca as AcmeCa,
        method: body.method === "http01" ? "http01" : "dns01",
        keyType: body.key_type === "rsa2048" ? "rsa2048" : "ec256",
        csrB64: str(body.csr_b64),
        saveKey: body.save_key === true,
        keyPem: str(body.key_pem) || undefined,
      });
      return json(created);
    } catch (error) {
      return fail(
        error instanceof Error ? error.message : "下单失败，稍后再试。",
        400,
      );
    }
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
        const view = await getAcmeOrderView(env, row.freesslOrderId).catch(
          () => null,
        );
        if (view) {
          refreshed.push(await syncRow(env, row, view.order));
          continue;
        }
        refreshed.push(await markGone(env, row));
        continue;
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

    let created: Awaited<ReturnType<typeof createAcmeOrder>>;
    try {
      created = await createAcmeOrder(env, {
        domains,
        ca: ca as AcmeCa,
        method: verifyMethod,
        keyType,
        csrB64,
        saveKey,
        keyPem: saveKey ? keyPem : undefined,
      });
    } catch (error) {
      return fail(
        error instanceof Error ? error.message : "下单失败，稍后再试。",
        400,
      );
    }
    const now = new Date();
    const inserted = await db
      .insert(sslOrder)
      .values({
        ownerId: user.id,
        freesslOrderId: created.order.id,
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
      challenges: created.challenges,
    });
  }

  const match = path.match(/^orders\/(\d+)(\/(check|cert|key))?$/);
  if (match) {
    const id = Number(match[1]);
    const sub = match[3] ?? "";
    const row = await ownedRow(env, user.id, id);
    if (!row) return fail("订单不存在。", 404);

    if (!sub && method === "GET") {
      const view = await getAcmeOrderView(env, row.freesslOrderId).catch(
        () => null,
      );
      if (!view) {
        return json({
          order: orderPayload(await markGone(env, row)),
          challenges: [],
        });
      }
      const synced = await syncRow(env, row, view.order);
      return json({
        order: orderPayload(synced),
        challenges: view.challenges,
      });
    }

    if (sub === "check" && method === "POST") {
      // Throttle CA validation triggers; a too-soon poll just reads the
      // current state instead of poking the CA again.
      const throttled =
        Date.now() - row.updatedAt.getTime() < CHECK_MIN_INTERVAL_MS &&
        (row.status === "pending" || row.status === "processing");
      let view: Awaited<ReturnType<typeof getAcmeOrderView>>;
      try {
        view = throttled
          ? await getAcmeOrderView(env, row.freesslOrderId)
          : await checkAcmeOrder(env, row.freesslOrderId);
      } catch (error) {
        return fail(
          error instanceof Error ? error.message : "验证失败，稍后再试。",
          503,
        );
      }
      if (!view) {
        return json({
          order: orderPayload(await markGone(env, row)),
          challenges: [],
        });
      }
      const synced = await syncRow(env, row, view.order);
      return json({
        order: orderPayload(synced),
        challenges: view.challenges,
      });
    }

    if ((sub === "cert" || sub === "key") && method === "GET") {
      const acmeRow = await loadAcmeOrder(env, row.freesslOrderId).catch(
        () => null,
      );
      let pem: string | null = null;
      if (sub === "cert") {
        pem = acmeRow?.certChain ?? null;
      } else if (acmeRow?.keyEnc) {
        pem = await acmeDecryptText(env, acmeRow.keyEnc).catch(() => null);
      }
      if (!pem) {
        return fail(
          sub === "cert" ? "证书尚未签发。" : "服务器未保存该订单的私钥。",
          404,
        );
      }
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
      await deleteAcmeOrder(env, row.freesslOrderId).catch(() => undefined);
      await db.delete(sslOrder).where(eq(sslOrder.id, row.id));
      return json({ ok: true });
    }
  }

  return fail("接口不存在。", 404);
}
