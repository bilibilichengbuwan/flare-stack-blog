import { and, desc, eq, isNull } from "drizzle-orm";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { user as userTable } from "@/lib/db/schema/auth.table";
import { oauthCode, oauthGrant, oauthToken } from "@/lib/db/schema/oauth.table";
import {
  OAUTH_APP_NAME,
  OAUTH_CLIENT_ID,
  OAUTH_REDIRECT_URI,
  parseAuthorizeParams,
  randomToken,
  sha256Hex,
  verifyPkce,
  type AuthorizeParams,
  type OAuthScope,
} from "./oauth-core";

/**
 * OAuth 2.0 authorization server for the 欲蓝浏览器 app, so the browser
 * signs in with the blog account and shares its AI quota.
 *
 * One public client (`yulan-browser`, no secret), one exact redirect URI
 * (`yulanbrowser://oauth/callback`), authorization code + PKCE S256 only.
 * Access tokens live 1 hour; refresh tokens 30 days and rotate on every
 * use — replaying a rotated refresh token revokes the whole grant
 * family. Codes and tokens are stored as SHA-256 hashes and never
 * logged. Scopes: `ai` (spend the account's AI quota) and `profile`
 * (nickname and avatar, never the email).
 */

const CODE_TTL_MS = 10 * 60_000;
const ACCESS_TTL_MS = 3600_000;
const REFRESH_TTL_MS = 30 * 24 * 3600_000;
/** Bearer use stamps the grant at most this often (one write per window). */
const LAST_USED_STAMP_MS = 5 * 60_000;

function hasScope(scope: string, wanted: OAuthScope): boolean {
  return scope.split(" ").includes(wanted);
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function oauthError(error: string, status = 400): Response {
  return json({ error }, status);
}

function bannedResponse(reason: string): Response {
  return json(
    {
      error: "access_denied",
      error_description: `您的账号已被封禁。理由：${reason}`,
      code: "BANNED_USER",
    },
    403,
  );
}

interface AccountState {
  id: string;
  name: string;
  email: string;
  image: string | null;
  banned: boolean;
  banReason: string | null;
}

async function loadAccount(
  db: DB,
  userId: string,
): Promise<AccountState | null> {
  const row = await db.query.user.findFirst({
    where: eq(userTable.id, userId),
    columns: {
      id: true,
      name: true,
      email: true,
      image: true,
      banned: true,
      banReason: true,
      banExpires: true,
    },
  });
  if (!row) return null;
  const banned = Boolean(
    row.banned && !(row.banExpires && row.banExpires.getTime() < Date.now()),
  );
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    image: row.image,
    banned,
    banReason: banned ? row.banReason?.trim() || "违反服务条款" : null,
  };
}

/** The signed-in account from the session cookie, or null. */
async function sessionAccount(
  request: Request,
  env: Env,
): Promise<AccountState | null> {
  try {
    const db = getDb(env);
    const auth = getAuth({ db, env });
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session?.user?.id) return null;
    return loadAccount(db, session.user.id);
  } catch {
    return null;
  }
}

async function revokeGrantFamily(db: DB, grantId: string): Promise<void> {
  const now = new Date();
  await db
    .update(oauthGrant)
    .set({ revokedAt: now })
    .where(and(eq(oauthGrant.id, grantId), isNull(oauthGrant.revokedAt)));
  await db
    .update(oauthToken)
    .set({ revokedAt: now })
    .where(and(eq(oauthToken.grantId, grantId), isNull(oauthToken.revokedAt)));
}

async function issueTokens(
  db: DB,
  grant: { id: string; userId: string; scope: string },
): Promise<{ accessToken: string; refreshToken: string }> {
  const now = Date.now();
  const accessToken = randomToken("yulan_at_");
  const refreshToken = randomToken("yulan_rt_");
  await db.insert(oauthToken).values([
    {
      tokenHash: await sha256Hex(accessToken),
      grantId: grant.id,
      userId: grant.userId,
      clientId: OAUTH_CLIENT_ID,
      kind: "access",
      scope: grant.scope,
      expiresAt: new Date(now + ACCESS_TTL_MS),
      createdAt: new Date(now),
    },
    {
      tokenHash: await sha256Hex(refreshToken),
      grantId: grant.id,
      userId: grant.userId,
      clientId: OAUTH_CLIENT_ID,
      kind: "refresh",
      scope: grant.scope,
      expiresAt: new Date(now + REFRESH_TTL_MS),
      createdAt: new Date(now),
    },
  ]);
  await db
    .update(oauthGrant)
    .set({ lastUsedAt: new Date(now) })
    .where(eq(oauthGrant.id, grant.id));
  return { accessToken, refreshToken };
}

function tokenResponse(
  tokens: { accessToken: string; refreshToken: string },
  scope: string,
): Response {
  return json({
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken,
    token_type: "Bearer",
    expires_in: 3600,
    scope,
  });
}

async function readJsonBody(
  request: Request,
): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.length > 16 * 1024) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function stringField(
  body: Record<string, unknown>,
  name: string,
): string | null {
  const value = body[name];
  return typeof value === "string" && value ? value : null;
}

/** POST /api/oauth/token — code exchange and refresh rotation. */
export async function handleOAuthToken(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") return oauthError("invalid_request", 405);
  const body = await readJsonBody(request);
  if (!body) return oauthError("invalid_request");
  if (stringField(body, "client_id") !== OAUTH_CLIENT_ID) {
    return oauthError("invalid_client", 401);
  }
  const grantType = stringField(body, "grant_type");
  const db = getDb(env);
  if (grantType === "authorization_code") {
    return exchangeCode(db, body);
  }
  if (grantType === "refresh_token") {
    return rotateRefreshToken(db, body);
  }
  return oauthError("unsupported_grant_type");
}

async function exchangeCode(
  db: DB,
  body: Record<string, unknown>,
): Promise<Response> {
  const code = stringField(body, "code");
  const redirectUri = stringField(body, "redirect_uri");
  const verifier = stringField(body, "code_verifier");
  if (!code || !redirectUri || !verifier) {
    return oauthError("invalid_request");
  }
  const row = await db.query.oauthCode.findFirst({
    where: eq(oauthCode.codeHash, await sha256Hex(code)),
  });
  if (!row) return oauthError("invalid_grant");
  if (row.usedAt) {
    // A code presented twice: whoever holds the tokens from the first
    // exchange may not be the owner, so the family dies (RFC 6749 §4.1.2).
    if (row.grantId) await revokeGrantFamily(db, row.grantId);
    return oauthError("invalid_grant");
  }
  if (
    row.expiresAt.getTime() < Date.now() ||
    row.clientId !== OAUTH_CLIENT_ID ||
    row.redirectUri !== redirectUri
  ) {
    return oauthError("invalid_grant");
  }
  if (!(await verifyPkce(verifier, row.codeChallenge))) {
    return oauthError("invalid_grant");
  }
  const account = await loadAccount(db, row.userId);
  if (!account) return oauthError("invalid_grant");
  if (account.banned) return bannedResponse(account.banReason!);

  // Claim the code before issuing anything; a concurrent second exchange
  // loses the claim and is treated as a replay above.
  const claimed = await db
    .update(oauthCode)
    .set({ usedAt: new Date() })
    .where(and(eq(oauthCode.codeHash, row.codeHash), isNull(oauthCode.usedAt)))
    .returning({ codeHash: oauthCode.codeHash });
  if (claimed.length === 0) return oauthError("invalid_grant");

  const grantId = crypto.randomUUID();
  await db.insert(oauthGrant).values({
    id: grantId,
    userId: row.userId,
    clientId: OAUTH_CLIENT_ID,
    scope: row.scope,
    createdAt: new Date(),
  });
  await db
    .update(oauthCode)
    .set({ grantId })
    .where(eq(oauthCode.codeHash, row.codeHash));
  const tokens = await issueTokens(db, {
    id: grantId,
    userId: row.userId,
    scope: row.scope,
  });
  return tokenResponse(tokens, row.scope);
}

async function rotateRefreshToken(
  db: DB,
  body: Record<string, unknown>,
): Promise<Response> {
  const presented = stringField(body, "refresh_token");
  if (!presented) return oauthError("invalid_request");
  const row = await db.query.oauthToken.findFirst({
    where: eq(oauthToken.tokenHash, await sha256Hex(presented)),
  });
  if (!row || row.kind !== "refresh" || row.clientId !== OAUTH_CLIENT_ID) {
    return oauthError("invalid_grant");
  }
  if (row.rotatedAt) {
    // Replay of a rotated-out refresh token: theft signal, kill the family.
    await revokeGrantFamily(db, row.grantId);
    return oauthError("invalid_grant");
  }
  if (row.revokedAt || row.expiresAt.getTime() < Date.now()) {
    return oauthError("invalid_grant");
  }
  const grant = await db.query.oauthGrant.findFirst({
    where: eq(oauthGrant.id, row.grantId),
  });
  if (!grant || grant.revokedAt) return oauthError("invalid_grant");
  const account = await loadAccount(db, row.userId);
  if (!account) return oauthError("invalid_grant");
  if (account.banned) return bannedResponse(account.banReason!);

  // Rotate: claim this token first so a concurrent refresh loses.
  const claimed = await db
    .update(oauthToken)
    .set({ rotatedAt: new Date(), revokedAt: new Date() })
    .where(
      and(
        eq(oauthToken.tokenHash, row.tokenHash),
        isNull(oauthToken.rotatedAt),
        isNull(oauthToken.revokedAt),
      ),
    )
    .returning({ tokenHash: oauthToken.tokenHash });
  if (claimed.length === 0) return oauthError("invalid_grant");

  const tokens = await issueTokens(db, {
    id: grant.id,
    userId: row.userId,
    scope: grant.scope,
  });
  return tokenResponse(tokens, grant.scope);
}

/** POST /api/oauth/revoke — idempotent, access or refresh token. */
export async function handleOAuthRevoke(
  request: Request,
  env: Env,
): Promise<Response> {
  if (request.method !== "POST") return oauthError("invalid_request", 405);
  const body = await readJsonBody(request);
  const presented = body ? stringField(body, "token") : null;
  if (presented) {
    const db = getDb(env);
    const row = await db.query.oauthToken.findFirst({
      where: eq(oauthToken.tokenHash, await sha256Hex(presented)),
    });
    if (row) {
      if (row.kind === "refresh") {
        await revokeGrantFamily(db, row.grantId);
      } else {
        await db
          .update(oauthToken)
          .set({ revokedAt: new Date() })
          .where(eq(oauthToken.tokenHash, row.tokenHash));
      }
    }
  }
  return json({ ok: true });
}

export type BearerAuth =
  | { userId: string; scope: string }
  | { response: Response }
  | null;

function invalidToken(): Response {
  return Response.json(
    { error: "invalid_token" },
    {
      status: 401,
      headers: {
        "cache-control": "no-store",
        "www-authenticate": 'Bearer error="invalid_token"',
      },
    },
  );
}

/**
 * Validates an `Authorization: Bearer` access token for one scope.
 * Returns null when the request carries no Bearer token (the caller
 * falls back to the session cookie), a refusal Response when it carries
 * a bad, expired, under-scoped or banned one.
 */
export async function authenticateBearer(
  request: Request,
  env: Env,
  requiredScope: OAuthScope,
): Promise<BearerAuth> {
  const header = request.headers.get("authorization");
  if (!header || !/^Bearer\s+/i.test(header)) return null;
  const presented = header.replace(/^Bearer\s+/i, "").trim();
  if (!presented) return { response: invalidToken() };
  const db = getDb(env);
  const row = await db.query.oauthToken.findFirst({
    where: eq(oauthToken.tokenHash, await sha256Hex(presented)),
  });
  if (
    !row ||
    row.kind !== "access" ||
    row.revokedAt ||
    row.expiresAt.getTime() < Date.now()
  ) {
    return { response: invalidToken() };
  }
  const grant = await db.query.oauthGrant.findFirst({
    where: eq(oauthGrant.id, row.grantId),
  });
  if (!grant || grant.revokedAt) return { response: invalidToken() };
  if (!hasScope(row.scope, requiredScope)) {
    return {
      response: json(
        { error: "insufficient_scope", code: "INSUFFICIENT_SCOPE" },
        403,
      ),
    };
  }
  const account = await loadAccount(db, row.userId);
  if (!account) return { response: invalidToken() };
  if (account.banned) {
    return {
      response: json(
        {
          error: `您的账号已被封禁。理由：${account.banReason}`,
          code: "BANNED_USER",
        },
        403,
      ),
    };
  }
  if (
    !grant.lastUsedAt ||
    Date.now() - grant.lastUsedAt.getTime() > LAST_USED_STAMP_MS
  ) {
    await db
      .update(oauthGrant)
      .set({ lastUsedAt: new Date() })
      .where(eq(oauthGrant.id, grant.id));
  }
  return { userId: row.userId, scope: row.scope };
}

/** GET /api/oauth/userinfo — nickname and avatar only, never the email. */
export async function handleOAuthUserinfo(
  request: Request,
  env: Env,
): Promise<Response> {
  const auth = await authenticateBearer(request, env, "profile");
  if (!auth) return invalidToken();
  if ("response" in auth) return auth.response;
  const account = await loadAccount(getDb(env), auth.userId);
  if (!account) return invalidToken();
  return json({
    id: account.id,
    name: account.name,
    image: account.image,
    plan: "free",
  });
}

/**
 * GET/DELETE /api/oauth/grants — the signed-in user's authorized
 * devices (session cookie only; a Bearer token cannot manage grants).
 */
export async function handleOAuthGrants(
  request: Request,
  env: Env,
): Promise<Response> {
  const account = await sessionAccount(request, env);
  if (!account) {
    return json({ error: "请先登录再使用。", code: "LOGIN_REQUIRED" }, 401);
  }
  const db = getDb(env);
  if (request.method === "GET") {
    const rows = await db.query.oauthGrant.findMany({
      where: and(
        eq(oauthGrant.userId, account.id),
        isNull(oauthGrant.revokedAt),
      ),
      orderBy: [desc(oauthGrant.createdAt)],
    });
    return json({
      grants: rows.map((row) => ({
        id: row.id,
        clientId: row.clientId,
        appName: OAUTH_APP_NAME,
        scope: row.scope,
        createdAt: row.createdAt.toISOString(),
        lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      })),
    });
  }
  if (request.method === "DELETE") {
    const url = new URL(request.url);
    let grantId = url.searchParams.get("id");
    if (!grantId) {
      const body = await readJsonBody(request).catch(() => null);
      grantId = body ? stringField(body, "id") : null;
    }
    if (grantId) {
      const row = await db.query.oauthGrant.findFirst({
        where: and(
          eq(oauthGrant.id, grantId),
          eq(oauthGrant.userId, account.id),
        ),
      });
      if (row) await revokeGrantFamily(db, row.id);
    }
    return json({ ok: true });
  }
  return oauthError("invalid_request", 405);
}

// ---------------------------------------------------------------------------
// Authorization endpoint (consent page)
// ---------------------------------------------------------------------------

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function htmlPage(title: string, body: string, status = 200): Response {
  return new Response(
    `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center;
    padding: 20px; font-family: system-ui, -apple-system, "PingFang SC",
    "Microsoft YaHei", sans-serif; background: #f4f6f8; color: #1c2530; }
  @media (prefers-color-scheme: dark) {
    body { background: #10151b; color: #e6ebf0; }
    .card { background: #171e27 !important; border-color: #2a3441 !important; }
    .muted { color: #93a1b0 !important; }
    .scope { background: #1e2733 !important; }
    button.deny { background: #232e3b !important; color: #e6ebf0 !important; }
  }
  .card { width: 100%; max-width: 400px; background: #fff;
    border: 1px solid #dde4ea; border-radius: 16px; padding: 28px 24px; }
  h1 { font-size: 20px; margin: 0 0 6px; }
  .muted { color: #5d6b7a; font-size: 14px; line-height: 1.6; margin: 0; }
  .account { display: flex; align-items: center; gap: 12px; margin: 20px 0; }
  .account img { width: 44px; height: 44px; border-radius: 50%;
    object-fit: cover; }
  .account .avatar-fallback { width: 44px; height: 44px; border-radius: 50%;
    background: #dbe7f3; color: #2563eb; display: grid; place-items: center;
    font-size: 18px; font-weight: 600; }
  .account .name { font-weight: 600; }
  .account .email { font-size: 13px; color: #5d6b7a; word-break: break-all; }
  .scope { background: #f0f4f8; border-radius: 10px; padding: 12px 14px;
    margin: 0 0 10px; font-size: 14px; line-height: 1.55; }
  .scope b { display: block; margin-bottom: 2px; }
  .actions { display: flex; gap: 12px; margin-top: 22px; }
  button { flex: 1; padding: 12px; font-size: 16px; border-radius: 10px;
    border: 0; cursor: pointer; }
  button.approve { background: #2563eb; color: #fff; font-weight: 600; }
  button.deny { background: #e8edf2; color: #1c2530; }
  .error { color: #b3261e; }
</style>
</head>
<body><main class="card">${body}</main></body>
</html>`,
    {
      status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
      },
    },
  );
}

function errorPage(message: string, status = 400): Response {
  return htmlPage(
    "授权失败",
    `<h1>授权失败</h1><p class="muted error">${escapeHtml(message)}</p>`,
    status,
  );
}

const SCOPE_COPY: Record<OAuthScope, { title: string; desc: string }> = {
  ai: {
    title: "使用 AI 额度",
    desc: "在浏览器里使用 AI 时，消耗这个账号的 AI 额度，和在博客网站上共用同一份额度。",
  },
  profile: {
    title: "昵称和头像",
    desc: "读取这个账号的昵称和头像，用于在浏览器里显示登录状态。不包含邮箱。",
  },
};

function consentPage(
  account: AccountState,
  params: AuthorizeParams,
  rawQuery: string,
): Response {
  const scopes = params.scope
    .split(" ")
    .map((scope) => {
      const copy = SCOPE_COPY[scope as OAuthScope];
      return `<div class="scope"><b>${copy.title}</b>${copy.desc}</div>`;
    })
    .join("");
  const avatar =
    account.image && /^https?:\/\//i.test(account.image)
      ? `<img src="${escapeHtml(account.image)}" alt="">`
      : `<div class="avatar-fallback">${escapeHtml(
          account.name.slice(0, 1) || "账",
        )}</div>`;
  // The original query rides in the form action, so the POST re-validates
  // exactly what the user saw; the decision is the only new field.
  return htmlPage(
    `授权${OAUTH_APP_NAME}`,
    `<h1>${OAUTH_APP_NAME}请求授权</h1>
<p class="muted">授权后，${OAUTH_APP_NAME}将以当前账号的身份使用以下权限。随时可以在博客的「我的账号」里撤销。</p>
<div class="account">${avatar}<div><div class="name">${escapeHtml(
      account.name,
    )}</div><div class="email">${escapeHtml(account.email)}</div></div></div>
${scopes}
<form method="post" action="/oauth/authorize?${escapeHtml(rawQuery)}">
<div class="actions">
<button class="deny" type="submit" name="decision" value="deny">拒绝</button>
<button class="approve" type="submit" name="decision" value="approve">授权</button>
</div>
</form>`,
  );
}

function redirectToApp(params: Record<string, string>): Response {
  const url = new URL(OAUTH_REDIRECT_URI);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return new Response(null, {
    status: 302,
    headers: { location: url.toString(), "cache-control": "no-store" },
  });
}

const OWN_HOSTS = new Set(["www.chengbuwan.com", "chengbuwan.com"]);

function isOwnOrigin(origin: string, url: URL): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.origin === url.origin) return true;
    return (
      parsed.protocol === "https:" &&
      OWN_HOSTS.has(parsed.hostname) &&
      (parsed.port === "" || parsed.port === "443")
    );
  } catch {
    return false;
  }
}

function isSameOriginFetch(request: Request): boolean {
  return request.headers.get("sec-fetch-site") === "same-origin";
}

/** GET/POST /oauth/authorize — consent page and code issuance. */
export async function handleOAuthAuthorize(
  request: Request,
  env: Env,
): Promise<Response> {
  const url = new URL(request.url);
  const params = parseAuthorizeParams(url.searchParams);
  if (!params) {
    return errorPage(
      "授权参数不合法（应用、回调地址、权限或 PKCE 参数有误），无法继续。请回到应用里重新发起登录。",
    );
  }
  const account = await sessionAccount(request, env);
  if (!account) {
    if (request.method !== "GET") {
      return errorPage("登录状态已失效，请回到应用里重新发起登录。", 401);
    }
    const back = `/oauth/authorize?${url.searchParams.toString()}`;
    return new Response(null, {
      status: 302,
      headers: {
        location: `/login?redirectTo=${encodeURIComponent(back)}`,
        "cache-control": "no-store",
      },
    });
  }
  if (account.banned) {
    return errorPage(
      `您的账号已被封禁，无法授权。理由：${account.banReason}`,
      403,
    );
  }
  if (request.method === "GET") {
    return consentPage(account, params, url.searchParams.toString());
  }
  if (request.method !== "POST") {
    return errorPage("请求方式不对。", 405);
  }
  // The consent POST must come from this site: the session cookie is
  // SameSite=Lax, and an explicit cross-site Origin is refused outright.
  // Compare parsed origins, not raw strings — real browsers (Via/WebView
  // on the user's phone) send variants the exact match rejected: the
  // apex host, an explicit :443, a trailing slash, or "null" with a
  // same-origin fetch-metadata assertion. Our own two hosts over https
  // (or the request's own origin, for local dev) are the only passes.
  const origin = request.headers.get("origin");
  if (origin && !isOwnOrigin(origin, url) && !isSameOriginFetch(request)) {
    console.warn("oauth consent rejected origin:", origin);
    return errorPage("请求来源不合法。", 403);
  }
  const form = await request.formData().catch(() => null);
  const decision = form?.get("decision");
  const state: Record<string, string> = params.state
    ? { state: params.state }
    : {};
  if (decision === "deny") {
    return redirectToApp({ error: "access_denied", ...state });
  }
  if (decision !== "approve") {
    return errorPage("请求不完整，请重新确认授权。");
  }
  const code = randomToken("");
  const now = Date.now();
  await getDb(env)
    .insert(oauthCode)
    .values({
      codeHash: await sha256Hex(code),
      userId: account.id,
      clientId: OAUTH_CLIENT_ID,
      redirectUri: OAUTH_REDIRECT_URI,
      scope: params.scope,
      codeChallenge: params.codeChallenge,
      expiresAt: new Date(now + CODE_TTL_MS),
      createdAt: new Date(now),
    });
  return redirectToApp({ code, ...state });
}
