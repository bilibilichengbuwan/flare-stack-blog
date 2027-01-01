import { and, desc, eq, isNull } from "drizzle-orm";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { user as userTable } from "@/lib/db/schema/auth.table";
import {
  oauthApp,
  oauthCode,
  oauthGrant,
  oauthToken,
} from "@/lib/db/schema/oauth.table";
import {
  OAUTH_CLIENT_ID,
  OAUTH_SCOPES,
  appUsable,
  parseAuthorizeParams,
  parseScopes,
  randomToken,
  sha256Hex,
  validateRedirectUri,
  verifyPkce,
  type AuthorizeParams,
  type OAuthAppConfig,
  type OAuthScope,
} from "./oauth-core";

/**
 * OAuth 2.0 authorization server: registered applications (oauth_app,
 * managed in the admin; 欲蓝浏览器 is the seeded first one) sign users
 * in with the blog account and share its AI quota.
 *
 * Authorization code + PKCE S256 always; confidential clients must
 * also present their secret at the token endpoint. Redirect URIs match
 * exactly against the app's list, scopes stay within the app's
 * allowance, and a disabled or unapproved app is refused at authorize,
 * token and Bearer time alike. Access tokens live 1 hour; refresh
 * tokens 30 days and rotate on every use — replaying a rotated refresh
 * token revokes the whole grant family. Codes, tokens and client
 * secrets are stored as SHA-256 hashes and never logged.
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
  role: string | null;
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
      role: true,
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
    role: row.role,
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

type OAuthAppRow = typeof oauthApp.$inferSelect;

function appConfig(row: OAuthAppRow): OAuthAppConfig {
  let redirectUris: Array<string> = [];
  try {
    const parsed = JSON.parse(row.redirectUris) as unknown;
    if (Array.isArray(parsed)) {
      redirectUris = parsed.filter((v): v is string => typeof v === "string");
    }
  } catch {
    redirectUris = [];
  }
  return {
    clientId: row.clientId,
    name: row.name,
    iconUrl: row.iconUrl,
    redirectUris,
    scopes: row.scopes,
    isPublic: row.isPublic,
    status: row.status,
    disabled: row.disabled,
  };
}

async function loadApp(
  db: DB,
  clientId: string | null,
): Promise<OAuthAppRow | null> {
  if (!clientId) return null;
  const row = await db.query.oauthApp.findFirst({
    where: eq(oauthApp.clientId, clientId),
  });
  return row ?? null;
}

/**
 * Subscription reclaim (owner decision 2026-12-20: "pro/plus 到期
 * oauth 要收回"). A user-created app only works while its owner's
 * plan covers it: free covers 0, Plus the earliest 2, Pro unlimited
 * (allowances admin-editable in billing settings). The plan in force
 * already includes the 7-day grace after expiry, so reclaim lands
 * when the grace ends; a downgrade suspends the newest apps beyond
 * the allowance and keeps the earliest ones. Renewal/upgrade covers
 * the app again and it revives on its own — grants and unexpired
 * tokens are suspended, not revoked, so nothing needs re-authorizing
 * unless the refresh token itself expired meanwhile.
 *
 * Exempt: ownerless apps (the built-in 欲蓝浏览器 and admin-created
 * ones) and apps owned by an admin account.
 *
 * Judged live on every authorize/token/Bearer request so a lapse
 * takes effect at once, and synced into `plan_suspended` here and by
 * the daily maintenance run so the account/admin pages show it.
 */
async function ownerAllowance(
  env: Env,
  ownerUserId: string,
): Promise<number | null> {
  const { resolvePlanBenefits } =
    await import("@/features/billing/billing.server");
  const benefits = await resolvePlanBenefits(env, ownerUserId);
  return benefits.oauthApps;
}

/** Which of one owner's apps the allowance leaves uncovered. */
function suspendedClientIds(
  apps: Array<OAuthAppRow>,
  allowance: number | null,
): Set<string> {
  if (allowance === null) return new Set();
  const counted = apps
    .filter((app) => app.status !== "rejected")
    .sort(
      (a, b) =>
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.clientId.localeCompare(b.clientId),
    );
  return new Set(counted.slice(allowance).map((app) => app.clientId));
}

async function syncPlanSuspended(
  db: DB,
  app: OAuthAppRow,
  suspended: boolean,
): Promise<void> {
  if (app.planSuspended === suspended) return;
  await db
    .update(oauthApp)
    .set({ planSuspended: suspended })
    .where(eq(oauthApp.clientId, app.clientId));
  app.planSuspended = suspended;
}

/** Live reclaim check for one app; also persists the flag. */
async function appPlanSuspended(
  env: Env,
  db: DB,
  app: OAuthAppRow,
): Promise<boolean> {
  if (!app.ownerUserId) return false;
  const owner = await loadAccount(db, app.ownerUserId);
  // Owner deleted (row gone) or banned: the app stops working at
  // authorize/token/Bearer time, admin-owned or not. Note the FK is
  // ON DELETE SET NULL, so a deleted owner whose id was nulled is
  // indistinguishable from an admin-created app here — closing that
  // hole needs the schema change flagged to the parent batch.
  if (!owner || owner.banned) {
    await syncPlanSuspended(db, app, true);
    return true;
  }
  if (owner.role === "admin") {
    await syncPlanSuspended(db, app, false);
    return false;
  }
  const allowance = await ownerAllowance(env, app.ownerUserId);
  const siblings = await db.query.oauthApp.findMany({
    where: eq(oauthApp.ownerUserId, app.ownerUserId),
  });
  const suspended = suspendedClientIds(siblings, allowance).has(app.clientId);
  await syncPlanSuspended(db, app, suspended);
  return suspended;
}

/**
 * Daily reclaim sweep (scheduled handler): syncs `plan_suspended`
 * for every user-owned app so lapses/downgrades/renewals show up in
 * the account and admin pages even if nobody touches the app.
 * Enforcement itself is live in appPlanSuspended, so this is about
 * visibility, not about catching what requests would miss.
 */
export async function runOAuthPlanMaintenance(env: Env): Promise<void> {
  const db = getDb(env);
  const apps = await db.query.oauthApp.findMany();
  const byOwner = new Map<string, Array<OAuthAppRow>>();
  for (const app of apps) {
    if (!app.ownerUserId) continue;
    const list = byOwner.get(app.ownerUserId) ?? [];
    list.push(app);
    byOwner.set(app.ownerUserId, list);
  }
  for (const [ownerUserId, owned] of byOwner) {
    const owner = await loadAccount(db, ownerUserId);
    if (!owner || owner.banned) {
      for (const app of owned) await syncPlanSuspended(db, app, true);
      continue;
    }
    const allowance =
      owner.role === "admin" ? null : await ownerAllowance(env, ownerUserId);
    const suspended = suspendedClientIds(owned, allowance);
    for (const app of owned) {
      await syncPlanSuspended(db, app, suspended.has(app.clientId));
    }
  }
}

function planSuspendedResponse(): Response {
  return json(
    {
      error: "invalid_grant",
      error_description:
        "应用所属账号的订阅已到期，应用已被停用；续费后自动恢复。",
      code: "OAUTH_APP_PLAN_EXPIRED",
    },
    403,
  );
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
  grant: { id: string; userId: string; clientId: string; scope: string },
): Promise<{ accessToken: string; refreshToken: string }> {
  const now = Date.now();
  const accessToken = randomToken("yulan_at_");
  const refreshToken = randomToken("yulan_rt_");
  await db.insert(oauthToken).values([
    {
      tokenHash: await sha256Hex(accessToken),
      grantId: grant.id,
      userId: grant.userId,
      clientId: grant.clientId,
      kind: "access",
      scope: grant.scope,
      expiresAt: new Date(now + ACCESS_TTL_MS),
      createdAt: new Date(now),
    },
    {
      tokenHash: await sha256Hex(refreshToken),
      grantId: grant.id,
      userId: grant.userId,
      clientId: grant.clientId,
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
  const db = getDb(env);
  const app = await loadApp(db, stringField(body, "client_id"));
  if (!app || !appUsable(appConfig(app))) {
    return oauthError("invalid_client", 401);
  }
  if (await appPlanSuspended(env, db, app)) {
    return planSuspendedResponse();
  }
  if (!app.isPublic && !(await clientSecretOk(request, body, app))) {
    return oauthError("invalid_client", 401);
  }
  const grantType = stringField(body, "grant_type");
  if (grantType === "authorization_code") {
    return exchangeCode(db, app, body);
  }
  if (grantType === "refresh_token") {
    return rotateRefreshToken(db, app, body);
  }
  return oauthError("unsupported_grant_type");
}

/** Confidential clients prove themselves with the secret (body or Basic). */
async function clientSecretOk(
  request: Request,
  body: Record<string, unknown>,
  app: OAuthAppRow,
): Promise<boolean> {
  if (!app.clientSecretHash) return false;
  let presented = stringField(body, "client_secret");
  if (!presented) {
    const basic = /^Basic\s+(.+)$/i.exec(
      request.headers.get("authorization") ?? "",
    );
    if (basic) {
      try {
        const decoded = atob(basic[1]);
        const sep = decoded.indexOf(":");
        if (sep > 0 && decoded.slice(0, sep) === app.clientId) {
          presented = decoded.slice(sep + 1);
        }
      } catch {
        presented = null;
      }
    }
  }
  if (!presented) return false;
  return (await sha256Hex(presented)) === app.clientSecretHash;
}

async function exchangeCode(
  db: DB,
  app: OAuthAppRow,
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
    row.clientId !== app.clientId ||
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

  // One active grant per user+app: re-authorizing (every login) refreshes
  // the existing row's scope and authorization time instead of stacking a
  // new entry in the authorized-apps list. The partial unique index
  // (migration 0045) is the backstop; a concurrent first authorize that
  // loses the insert race re-reads the winner's row.
  const now = new Date();
  const findActiveGrant = () =>
    db.query.oauthGrant.findFirst({
      where: and(
        eq(oauthGrant.userId, row.userId),
        eq(oauthGrant.clientId, app.clientId),
        isNull(oauthGrant.revokedAt),
      ),
      orderBy: [desc(oauthGrant.createdAt)],
    });
  let grant = await findActiveGrant();
  if (grant) {
    await db
      .update(oauthGrant)
      .set({ scope: row.scope, createdAt: now })
      .where(eq(oauthGrant.id, grant.id));
  } else {
    const grantId = crypto.randomUUID();
    try {
      await db.insert(oauthGrant).values({
        id: grantId,
        userId: row.userId,
        clientId: app.clientId,
        scope: row.scope,
        createdAt: now,
      });
      grant = await db.query.oauthGrant.findFirst({
        where: eq(oauthGrant.id, grantId),
      });
    } catch {
      grant = await findActiveGrant();
      if (grant) {
        await db
          .update(oauthGrant)
          .set({ scope: row.scope, createdAt: now })
          .where(eq(oauthGrant.id, grant.id));
      }
    }
  }
  if (!grant) return oauthError("invalid_grant");
  const grantId = grant.id;
  await db
    .update(oauthCode)
    .set({ grantId })
    .where(eq(oauthCode.codeHash, row.codeHash));
  const tokens = await issueTokens(db, {
    id: grantId,
    userId: row.userId,
    clientId: app.clientId,
    scope: row.scope,
  });
  return tokenResponse(tokens, row.scope);
}

async function rotateRefreshToken(
  db: DB,
  app: OAuthAppRow,
  body: Record<string, unknown>,
): Promise<Response> {
  const presented = stringField(body, "refresh_token");
  if (!presented) return oauthError("invalid_request");
  const row = await db.query.oauthToken.findFirst({
    where: eq(oauthToken.tokenHash, await sha256Hex(presented)),
  });
  if (!row || row.kind !== "refresh" || row.clientId !== app.clientId) {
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
    clientId: app.clientId,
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
  const app = await loadApp(db, row.clientId);
  if (!app || !appUsable(appConfig(app))) {
    return { response: invalidToken() };
  }
  if (await appPlanSuspended(env, db, app)) {
    return { response: invalidToken() };
  }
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
  // Plan in force right now from user_plan (expired paid plans read as
  // free), so clients like 欲蓝浏览器 show the real subscription.
  const { resolvePlanBenefits } =
    await import("@/features/billing/billing.server");
  const benefits = await resolvePlanBenefits(env, auth.userId);
  return json({
    id: account.id,
    name: account.name,
    image: account.image,
    plan: benefits.plan,
    planExpiresAt: benefits.expiresAt,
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
    const apps = await db.query.oauthApp.findMany();
    const names = new Map(apps.map((a) => [a.clientId, a.name]));
    const icons = new Map(apps.map((a) => [a.clientId, a.iconUrl]));
    return json({
      grants: rows.map((row) => ({
        id: row.id,
        clientId: row.clientId,
        appName: names.get(row.clientId) ?? row.clientId,
        appIconUrl: icons.get(row.clientId) ?? null,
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

function htmlPage(
  title: string,
  body: string,
  status = 200,
  formAction = "'self'",
): Response {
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
        // Clickjacking: the consent page must never render framed.
        "x-frame-options": "DENY",
        "content-security-policy":
          `default-src 'none'; style-src 'unsafe-inline'; img-src https:; form-action ${formAction}; frame-ancestors 'none'; base-uri 'none'`,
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

function consentPage(
  account: AccountState,
  app: OAuthAppConfig,
  params: AuthorizeParams,
  rawQuery: string,
): Response {
  const scopes = params.scope
    .split(" ")
    .map((scope) => {
      const copy = OAUTH_SCOPES[scope as OAuthScope];
      return `<div class="scope"><b>${copy.title}</b>${copy.desc}</div>`;
    })
    .join("");
  const appIcon =
    app.iconUrl && /^https:\/\//i.test(app.iconUrl)
      ? `<img src="${escapeHtml(app.iconUrl)}" alt="" style="width:44px;height:44px;border-radius:10px;object-fit:cover">`
      : "";
  const avatar =
    account.image && /^https?:\/\//i.test(account.image)
      ? `<img src="${escapeHtml(account.image)}" alt="">`
      : `<div class="avatar-fallback">${escapeHtml(
          account.name.slice(0, 1) || "账",
        )}</div>`;
  // The original query rides in the form action, so the POST re-validates
  // exactly what the user saw; the decision is the only new field.
  // Chromium enforces form-action against the POST's redirect target too:
  // with only 'self' the consent submit is blocked outright when the
  // app's redirect_uri is cross-origin (shop.chengbuwan.com, 2026-12-21)
  // or a custom scheme, and the user stays on the consent page. Allow
  // exactly the validated redirect target: its origin for http(s), the
  // scheme source for app schemes (yulanbrowser:).
  const redirect = new URL(params.redirectUri);
  const formAction =
    redirect.protocol === "https:" || redirect.protocol === "http:"
      ? `'self' ${redirect.origin}`
      : `'self' ${redirect.protocol}`;
  return htmlPage(
    `授权${app.name}`,
    `<div class="account" style="margin:0 0 14px">${appIcon}<h1 style="margin:0">${escapeHtml(app.name)}请求授权</h1></div>
<p class="muted">授权后，${escapeHtml(app.name)}将以当前账号的身份使用以下权限。随时可以在博客的「我的账号 - 账号授权」里撤销。</p>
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
    200,
    formAction,
  );
}

function redirectToApp(
  redirectUri: string,
  params: Record<string, string>,
): Response {
  if (!validateRedirectUri(redirectUri)) {
    return errorPage("回调地址不合法，无法继续。");
  }
  const url = new URL(redirectUri);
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
  const db = getDb(env);
  const appRow = await loadApp(db, url.searchParams.get("client_id"));
  if (!appRow || !appUsable(appConfig(appRow))) {
    return errorPage("应用不存在或已停用，无法授权。", 403);
  }
  if (await appPlanSuspended(env, db, appRow)) {
    return errorPage(
      "这个应用已被停用（所属账号订阅到期或账号状态异常）。恢复后会自动可用，请稍后再试。",
      403,
    );
  }
  const app = appConfig(appRow);
  const params = parseAuthorizeParams(url.searchParams, app);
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
    return consentPage(account, app, params, url.searchParams.toString());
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
    return redirectToApp(params.redirectUri, {
      error: "access_denied",
      ...state,
    });
  }
  if (decision !== "approve") {
    return errorPage("请求不完整，请重新确认授权。");
  }
  const code = randomToken("");
  const now = Date.now();
  await db.insert(oauthCode).values({
    codeHash: await sha256Hex(code),
    userId: account.id,
    clientId: params.clientId,
    redirectUri: params.redirectUri,
    scope: params.scope,
    codeChallenge: params.codeChallenge,
    expiresAt: new Date(now + CODE_TTL_MS),
    createdAt: new Date(now),
  });
  return redirectToApp(params.redirectUri, { code, ...state });
}

// ---------------------------------------------------------------------------
// Admin: OAuth application registry
// ---------------------------------------------------------------------------

/**
 * Regular users create apps from their account page, within their
 * subscription allowance (see handleUserOAuthApps); new apps start
 * pending admin review.
 */
export const USER_APP_CREATION_OPEN = true;

function adminAppView(
  row: OAuthAppRow,
  grantUsers: number,
  planSuspended = row.planSuspended,
) {
  const config = appConfig(row);
  return {
    clientId: row.clientId,
    name: row.name,
    iconUrl: row.iconUrl,
    description: row.description,
    redirectUris: config.redirectUris,
    scopes: row.scopes,
    isPublic: row.isPublic,
    hasSecret: Boolean(row.clientSecretHash),
    ownerUserId: row.ownerUserId,
    status: row.status,
    disabled: row.disabled,
    planSuspended,
    grantUsers,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

interface AppInput {
  name: string;
  iconUrl: string | null;
  description: string | null;
  redirectUris: Array<string>;
  scopes: string;
  isPublic: boolean;
  status: "pending" | "approved" | "rejected";
  disabled: boolean;
}

/** Validates admin app fields; returns an error message or the input. */
function parseAppInput(
  body: Record<string, unknown>,
  partial: boolean,
): AppInput | string {
  const name = stringField(body, "name")?.trim() ?? "";
  if (!partial && (!name || name.length > 60))
    return "应用名称必填（60 字内）。";
  if (name.length > 60) return "应用名称 60 字内。";
  const iconRaw = body.iconUrl;
  const iconUrl =
    typeof iconRaw === "string" && iconRaw.trim() ? iconRaw.trim() : null;
  if (iconUrl && !/^https:\/\/[^\s]+$/i.test(iconUrl)) {
    return "图标必须是 https 链接。";
  }
  const descRaw = body.description;
  const description =
    typeof descRaw === "string" && descRaw.trim()
      ? descRaw.trim().slice(0, 300)
      : null;
  const urisRaw = body.redirectUris;
  const redirectUris = Array.isArray(urisRaw)
    ? urisRaw
        .filter((v): v is string => typeof v === "string" && !!v.trim())
        .map((v) => v.trim())
    : [];
  if (!partial && (redirectUris.length < 1 || redirectUris.length > 10)) {
    return "回调地址填 1–10 个。";
  }
  for (const uri of redirectUris) {
    if (!validateRedirectUri(uri)) {
      return `回调地址不合法（https、localhost http 或应用 scheme；javascript:/data: 等危险 scheme 与 http 仿冒 scheme 不允许）：${uri}`;
    }
  }
  const scopesRaw = body.scopes;
  const scopes = parseScopes(
    Array.isArray(scopesRaw)
      ? scopesRaw.join(" ")
      : stringField(body, "scopes"),
  );
  if (!partial && !scopes) return "至少选一个已定义的权限。";
  if (body.scopes !== undefined && !scopes) return "权限不合法。";
  const statusRaw = body.status;
  const status =
    statusRaw === "pending" || statusRaw === "rejected"
      ? statusRaw
      : "approved";
  return {
    name,
    iconUrl,
    description,
    redirectUris,
    scopes: scopes ?? "",
    isPublic: body.isPublic !== false,
    status,
    disabled: body.disabled === true,
  };
}

/**
 * GET/POST/PATCH/DELETE /api/admin/oauth-apps — admin session only.
 * The client secret is returned exactly once (create / rotate) and
 * stored only as a hash. Deleting an app revokes every grant and
 * token it holds; the seeded 欲蓝浏览器 app can be edited/disabled
 * but not deleted.
 */
export async function handleAdminOAuthApps(
  request: Request,
  env: Env,
): Promise<Response> {
  const account = await sessionAccount(request, env);
  if (!account)
    return json({ error: "请先登录。", code: "LOGIN_REQUIRED" }, 401);
  if (account.role !== "admin") {
    return json({ error: "需要管理员权限。", code: "FORBIDDEN" }, 403);
  }
  const db = getDb(env);
  const url = new URL(request.url);

  if (request.method === "GET") {
    await runOAuthPlanMaintenance(env);
    const apps = await db.query.oauthApp.findMany({
      orderBy: [oauthApp.createdAt],
    });
    const grants = await db.query.oauthGrant.findMany({
      where: isNull(oauthGrant.revokedAt),
    });
    const usersByClient = new Map<string, Set<string>>();
    for (const grant of grants) {
      const set = usersByClient.get(grant.clientId) ?? new Set();
      set.add(grant.userId);
      usersByClient.set(grant.clientId, set);
    }
    return json({
      apps: apps.map((row) =>
        adminAppView(row, usersByClient.get(row.clientId)?.size ?? 0),
      ),
      availableScopes: Object.entries(OAUTH_SCOPES).map(([id, copy]) => ({
        id,
        title: copy.title,
        desc: copy.desc,
      })),
      userCreationOpen: USER_APP_CREATION_OPEN,
    });
  }

  const body = await readJsonBody(request);
  if (!body) return oauthError("invalid_request");

  if (request.method === "POST") {
    const clientId = stringField(body, "clientId")?.trim() ?? "";
    if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(clientId)) {
      return json(
        { error: "client_id 用小写字母、数字和连字符，3–64 位。" },
        400,
      );
    }
    const input = parseAppInput(body, false);
    if (typeof input === "string") return json({ error: input }, 400);
    if (await loadApp(db, clientId)) {
      return json({ error: "这个 client_id 已存在。" }, 409);
    }
    const secret = input.isPublic ? null : randomToken("yulan_secret_");
    const now = new Date();
    await db.insert(oauthApp).values({
      clientId,
      name: input.name,
      iconUrl: input.iconUrl,
      description: input.description,
      redirectUris: JSON.stringify(input.redirectUris),
      scopes: input.scopes,
      isPublic: input.isPublic,
      clientSecretHash: secret ? await sha256Hex(secret) : null,
      ownerUserId: null,
      status: input.status,
      disabled: input.disabled,
      createdAt: now,
      updatedAt: now,
    });
    const row = await loadApp(db, clientId);
    return json({
      app: adminAppView(row!, 0),
      ...(secret ? { clientSecret: secret } : {}),
    });
  }

  const clientId =
    url.searchParams.get("clientId") ?? stringField(body, "clientId");
  const existing = await loadApp(db, clientId);
  if (!existing) return json({ error: "应用不存在。" }, 404);

  if (request.method === "PATCH") {
    const input = parseAppInput(body, true);
    if (typeof input === "string") return json({ error: input }, 400);
    const patch: Partial<OAuthAppRow> = { updatedAt: new Date() };
    if (body.name !== undefined) patch.name = input.name || existing.name;
    if (body.iconUrl !== undefined) patch.iconUrl = input.iconUrl;
    if (body.description !== undefined) patch.description = input.description;
    if (body.redirectUris !== undefined) {
      if (input.redirectUris.length < 1) {
        return json({ error: "回调地址至少留一个。" }, 400);
      }
      patch.redirectUris = JSON.stringify(input.redirectUris);
    }
    if (body.scopes !== undefined) patch.scopes = input.scopes;
    if (body.status !== undefined) patch.status = input.status;
    if (body.disabled !== undefined) patch.disabled = input.disabled;
    let secret: string | null = null;
    if (body.isPublic !== undefined) patch.isPublic = input.isPublic;
    const becomesConfidential = patch.isPublic === false && existing.isPublic;
    if (body.rotateSecret === true || becomesConfidential) {
      if (patch.isPublic ?? existing.isPublic) {
        return json(
          { error: "公开客户端没有 secret，先改成机密客户端。" },
          400,
        );
      }
      secret = randomToken("yulan_secret_");
      patch.clientSecretHash = await sha256Hex(secret);
    }
    if (patch.isPublic === true) patch.clientSecretHash = null;
    await db
      .update(oauthApp)
      .set(patch)
      .where(eq(oauthApp.clientId, existing.clientId));
    const row = await loadApp(db, existing.clientId);
    const grants = await db.query.oauthGrant.findMany({
      where: and(
        eq(oauthGrant.clientId, existing.clientId),
        isNull(oauthGrant.revokedAt),
      ),
    });
    return json({
      app: adminAppView(row!, new Set(grants.map((g) => g.userId)).size),
      ...(secret ? { clientSecret: secret } : {}),
    });
  }

  if (request.method === "DELETE") {
    if (existing.clientId === OAUTH_CLIENT_ID) {
      return json({ error: "欲蓝浏览器是内置应用，不能删除，可以禁用。" }, 400);
    }
    const now = new Date();
    await db
      .update(oauthGrant)
      .set({ revokedAt: now })
      .where(
        and(
          eq(oauthGrant.clientId, existing.clientId),
          isNull(oauthGrant.revokedAt),
        ),
      );
    await db
      .update(oauthToken)
      .set({ revokedAt: now })
      .where(
        and(
          eq(oauthToken.clientId, existing.clientId),
          isNull(oauthToken.revokedAt),
        ),
      );
    await db.delete(oauthCode).where(eq(oauthCode.clientId, existing.clientId));
    await db.delete(oauthApp).where(eq(oauthApp.clientId, existing.clientId));
    return json({ ok: true });
  }

  return oauthError("invalid_request", 405);
}

// ---------------------------------------------------------------------------
// User-created OAuth applications (subscription benefit)
// ---------------------------------------------------------------------------

/**
 * GET/POST/PATCH/DELETE /api/oauth/apps — the signed-in user's own
 * apps. Allowance comes from the subscription plan (free 0, Plus 2,
 * Pro unlimited; admin-editable in billing settings). New apps start
 * `pending`: a paid account must not be able to put a lookalike
 * consent screen in front of other users before the admin has seen
 * it, and authorize already refuses unapproved apps. Editing an
 * approved app's name, icon, description, redirect URIs or scopes
 * sends it back to pending (the consent page shows the identity
 * fields, so rebranding must be re-reviewed). Admin disable/delete rules are
 * unchanged, and owners may disable or delete their own apps (delete
 * revokes every grant and token, same as the admin path).
 */
export async function handleUserOAuthApps(
  request: Request,
  env: Env,
): Promise<Response> {
  const account = await sessionAccount(request, env);
  if (!account)
    return json({ error: "请先登录。", code: "LOGIN_REQUIRED" }, 401);
  if (account.banned)
    return bannedResponse(account.banReason ?? "违反服务条款");
  const db = getDb(env);
  const url = new URL(request.url);
  const { resolvePlanBenefits } =
    await import("@/features/billing/billing.server");
  const benefits = await resolvePlanBenefits(env, account.id);
  const allowance = account.role === "admin" ? null : benefits.oauthApps;

  const mine = () =>
    db.query.oauthApp.findMany({
      where: eq(oauthApp.ownerUserId, account.id),
      orderBy: [oauthApp.createdAt],
    });
  // Rejected apps do not consume the allowance.
  const usedCount = (apps: Array<OAuthAppRow>) =>
    apps.filter((app) => app.status !== "rejected").length;

  if (request.method === "GET") {
    const apps = await mine();
    const suspended =
      account.role === "admin"
        ? new Set<string>()
        : suspendedClientIds(apps, allowance);
    for (const row of apps) {
      await syncPlanSuspended(db, row, suspended.has(row.clientId));
    }
    return json({
      apps: apps.map((row) =>
        adminAppView(row, 0, suspended.has(row.clientId)),
      ),
      plan: benefits.plan,
      allowance,
      used: usedCount(apps),
      availableScopes: Object.entries(OAUTH_SCOPES).map(([id, copy]) => ({
        id,
        title: copy.title,
        desc: copy.desc,
      })),
    });
  }

  const body = await readJsonBody(request);
  if (!body) return oauthError("invalid_request");

  if (request.method === "POST") {
    const apps = await mine();
    if (allowance !== null && usedCount(apps) >= allowance) {
      return json(
        {
          error:
            allowance === 0
              ? "免费版不能创建 OAuth 应用，升级 Plus（2 个）或 Pro（不限）后可创建。"
              : `当前套餐最多创建 ${allowance} 个 OAuth 应用，已用满。`,
          code: "OAUTH_APP_LIMIT",
        },
        403,
      );
    }
    const clientId = stringField(body, "clientId")?.trim() ?? "";
    if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(clientId)) {
      return json(
        { error: "client_id 用小写字母、数字和连字符，3–64 位。" },
        400,
      );
    }
    const input = parseAppInput(body, false);
    if (typeof input === "string") return json({ error: input }, 400);
    if (await loadApp(db, clientId)) {
      return json({ error: "这个 client_id 已存在。" }, 409);
    }
    const secret = input.isPublic ? null : randomToken("yulan_secret_");
    const now = new Date();
    await db.insert(oauthApp).values({
      clientId,
      name: input.name,
      iconUrl: input.iconUrl,
      description: input.description,
      redirectUris: JSON.stringify(input.redirectUris),
      scopes: input.scopes,
      isPublic: input.isPublic,
      clientSecretHash: secret ? await sha256Hex(secret) : null,
      ownerUserId: account.id,
      status: "pending",
      disabled: false,
      createdAt: now,
      updatedAt: now,
    });
    const row = await loadApp(db, clientId);
    return json({
      app: adminAppView(row!, 0),
      ...(secret ? { clientSecret: secret } : {}),
    });
  }

  const clientId =
    url.searchParams.get("clientId") ?? stringField(body, "clientId");
  const existing = await loadApp(db, clientId);
  if (!existing || existing.ownerUserId !== account.id) {
    return json({ error: "应用不存在。" }, 404);
  }

  if (request.method === "PATCH") {
    const input = parseAppInput(body, true);
    if (typeof input === "string") return json({ error: input }, 400);
    const patch: Partial<OAuthAppRow> = { updatedAt: new Date() };
    if (body.name !== undefined) patch.name = input.name || existing.name;
    if (body.iconUrl !== undefined) patch.iconUrl = input.iconUrl;
    if (body.description !== undefined) patch.description = input.description;
    // Name/icon/description are what the consent page shows: an
    // approved app that changes any of them goes back to pending,
    // so a reviewed app cannot rebrand into a lookalike unreviewed.
    let sensitiveChange =
      (patch.name !== undefined && patch.name !== existing.name) ||
      (patch.iconUrl !== undefined && patch.iconUrl !== existing.iconUrl) ||
      (patch.description !== undefined &&
        patch.description !== existing.description);
    if (body.redirectUris !== undefined) {
      if (input.redirectUris.length < 1) {
        return json({ error: "回调地址至少留一个。" }, 400);
      }
      patch.redirectUris = JSON.stringify(input.redirectUris);
      sensitiveChange =
        patch.redirectUris !== existing.redirectUris || sensitiveChange;
    }
    if (body.scopes !== undefined) {
      patch.scopes = input.scopes;
      sensitiveChange = input.scopes !== existing.scopes || sensitiveChange;
    }
    if (body.disabled !== undefined) patch.disabled = input.disabled;
    // Identity/redirect/scope changes on an approved app need a fresh look.
    if (sensitiveChange && existing.status === "approved")
      patch.status = "pending";
    let secret: string | null = null;
    if (body.isPublic !== undefined) patch.isPublic = input.isPublic;
    const becomesConfidential = patch.isPublic === false && existing.isPublic;
    if (body.rotateSecret === true || becomesConfidential) {
      if (patch.isPublic ?? existing.isPublic) {
        return json(
          { error: "公开客户端没有 secret，先改成机密客户端。" },
          400,
        );
      }
      secret = randomToken("yulan_secret_");
      patch.clientSecretHash = await sha256Hex(secret);
    }
    if (patch.isPublic === true) patch.clientSecretHash = null;
    await db
      .update(oauthApp)
      .set(patch)
      .where(eq(oauthApp.clientId, existing.clientId));
    const row = await loadApp(db, existing.clientId);
    return json({
      app: adminAppView(row!, 0),
      ...(secret ? { clientSecret: secret } : {}),
    });
  }

  if (request.method === "DELETE") {
    const now = new Date();
    await db
      .update(oauthGrant)
      .set({ revokedAt: now })
      .where(
        and(
          eq(oauthGrant.clientId, existing.clientId),
          isNull(oauthGrant.revokedAt),
        ),
      );
    await db
      .update(oauthToken)
      .set({ revokedAt: now })
      .where(
        and(
          eq(oauthToken.clientId, existing.clientId),
          isNull(oauthToken.revokedAt),
        ),
      );
    await db.delete(oauthCode).where(eq(oauthCode.clientId, existing.clientId));
    await db.delete(oauthApp).where(eq(oauthApp.clientId, existing.clientId));
    return json({ ok: true });
  }

  return oauthError("invalid_request", 405);
}
