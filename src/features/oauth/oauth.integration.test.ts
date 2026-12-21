import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { createMockAdminSession, seedUser } from "tests/test-utils";
import { describe, expect, it, vi } from "vitest";
import { handleAiQuota } from "@/features/ai/ai.server";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import {
  oauthApp,
  oauthCode,
  user as userTable,
  userPlan,
} from "@/lib/db/schema";
import { OAUTH_REDIRECT_URI, sha256Hex } from "./oauth-core";
import {
  handleAdminOAuthApps,
  handleOAuthAuthorize,
  handleOAuthGrants,
  handleOAuthRevoke,
  handleOAuthToken,
  handleOAuthUserinfo,
  handleUserOAuthApps,
  runOAuthPlanMaintenance,
} from "./oauth.server";

// The 欲蓝浏览器 signs in through /oauth/authorize (code + PKCE) and then
// spends the same AI quota as the website. These tests drive the real
// handlers against the test D1 with a real session cookie.

const db = getDb(env);
const ORIGIN = "http://localhost:3000";

async function signIn(id: string): Promise<string> {
  const email = `${id}@example.com`;
  await seedUser(db, {
    ...createMockAdminSession().user,
    id,
    email,
    name: `用户${id}`,
    role: null,
  });
  const queueSend = vi.spyOn(env.QUEUE, "send").mockResolvedValue({
    metadata: { metrics: { backlogBytes: 0, backlogCount: 0 } },
  });
  const auth = getAuth({ db, env });
  await auth.api.sendVerificationOTP({ body: { email, type: "sign-in" } });
  const message = queueSend.mock.calls.at(-1)?.[0] as {
    data: { html: string };
  };
  const otp = /letter-spacing:8px[^>]*>(\d{6})</.exec(message.data.html)?.[1];
  if (!otp) throw new Error("No Sign-in Code in the queued email");
  const { headers } = await auth.api.signInEmailOTP({
    body: { email, otp },
    returnHeaders: true,
  });
  return headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

async function pkcePair(): Promise<{ verifier: string; challenge: string }> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const verifier = btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  return { verifier, challenge };
}

function authorizeUrl(challenge: string, scope = "ai profile"): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: "yulan-browser",
    redirect_uri: OAUTH_REDIRECT_URI,
    scope,
    state: "state-123",
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `${ORIGIN}/oauth/authorize?${params}`;
}

async function approve(
  cookie: string,
  challenge: string,
  scope = "ai profile",
): Promise<string> {
  const response = await handleOAuthAuthorize(
    new Request(authorizeUrl(challenge, scope), {
      method: "POST",
      headers: {
        cookie,
        origin: ORIGIN,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ decision: "approve" }),
    }),
    env,
  );
  expect(response.status).toBe(302);
  const location = new URL(response.headers.get("location")!);
  expect(location.protocol).toBe("yulanbrowser:");
  expect(location.searchParams.get("state")).toBe("state-123");
  const code = location.searchParams.get("code");
  if (!code) throw new Error("No code in the redirect");
  return code;
}

async function tokenRequest(body: Record<string, unknown>): Promise<Response> {
  return handleOAuthToken(
    new Request(`${ORIGIN}/api/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_id: "yulan-browser", ...body }),
    }),
    env,
  );
}

interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  scope: string;
}

async function exchange(
  code: string,
  verifier: string,
): Promise<{ response: Response; tokens: TokenPair }> {
  const response = await tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: OAUTH_REDIRECT_URI,
    code_verifier: verifier,
  });
  return { response, tokens: (await response.json()) as TokenPair };
}

async function fullGrant(
  userId: string,
  scope = "ai profile",
): Promise<{ cookie: string; tokens: TokenPair }> {
  const cookie = await signIn(userId);
  const { verifier, challenge } = await pkcePair();
  const code = await approve(cookie, challenge, scope);
  const { response, tokens } = await exchange(code, verifier);
  expect(response.status).toBe(200);
  return { cookie, tokens };
}

function userinfo(accessToken?: string): Promise<Response> {
  return handleOAuthUserinfo(
    new Request(`${ORIGIN}/api/oauth/userinfo`, {
      headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {},
    }),
    env,
  );
}

describe("authorize endpoint", () => {
  it("sends a signed-out visitor to login and back", async () => {
    const { challenge } = await pkcePair();
    const response = await handleOAuthAuthorize(
      new Request(authorizeUrl(challenge)),
      env,
    );
    expect(response.status).toBe(302);
    const location = response.headers.get("location")!;
    expect(location.startsWith("/login?redirectTo=")).toBe(true);
    const back = decodeURIComponent(location.split("redirectTo=")[1]!);
    expect(back.startsWith("/oauth/authorize?")).toBe(true);
    expect(back).toContain("client_id=yulan-browser");
  });

  it("shows an error page instead of redirecting on bad parameters", async () => {
    const cookie = await signIn("oauth-bad-params");
    const { challenge } = await pkcePair();
    const evil = authorizeUrl(challenge).replace(
      encodeURIComponent(OAUTH_REDIRECT_URI),
      encodeURIComponent("https://evil.example/callback"),
    );
    for (const url of [
      evil,
      authorizeUrl(challenge, "ai admin"),
      authorizeUrl(challenge).replace(
        "code_challenge_method=S256",
        "code_challenge_method=plain",
      ),
      authorizeUrl(challenge).replace(
        "client_id=yulan-browser",
        "client_id=other",
      ),
    ]) {
      const response = await handleOAuthAuthorize(
        new Request(url, { headers: { cookie } }),
        env,
      );
      // Unknown/disabled apps are 403; bad parameters on a real app 400.
      expect([400, 403]).toContain(response.status);
      expect(response.headers.get("location")).toBeNull();
    }
  });

  it("shows the consent page and honours deny", async () => {
    const cookie = await signIn("oauth-consent");
    const { challenge } = await pkcePair();
    const page = await handleOAuthAuthorize(
      new Request(authorizeUrl(challenge), { headers: { cookie } }),
      env,
    );
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("欲蓝浏览器");
    expect(html).toContain("使用 AI 额度");
    expect(html).toContain("昵称和头像");
    expect(html).toContain("oauth-consent@example.com");
    // Chromium enforces form-action against the consent POST's redirect
    // target; the validated redirect scheme/origin must be allowed or
    // the submit is blocked and the user never leaves the consent page.
    expect(page.headers.get("content-security-policy")).toContain(
      "form-action 'self' yulanbrowser:",
    );

    const denied = await handleOAuthAuthorize(
      new Request(authorizeUrl(challenge), {
        method: "POST",
        headers: {
          cookie,
          origin: ORIGIN,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ decision: "deny" }),
      }),
      env,
    );
    expect(denied.status).toBe(302);
    const location = new URL(denied.headers.get("location")!);
    expect(location.searchParams.get("error")).toBe("access_denied");
    expect(location.searchParams.get("state")).toBe("state-123");
    expect(location.searchParams.get("code")).toBeNull();
  });

  it("accepts own-host Origin variants, refuses cross-site", async () => {
    const cookie = await signIn("oauth-origin");
    const { challenge } = await pkcePair();
    const post = (headers: Record<string, string>) =>
      handleOAuthAuthorize(
        new Request(authorizeUrl(challenge), {
          method: "POST",
          headers: {
            cookie,
            "content-type": "application/x-www-form-urlencoded",
            ...headers,
          },
          body: new URLSearchParams({ decision: "deny" }),
        }),
        env,
      );
    // Variants real phone browsers send (Via/WebView): apex host,
    // explicit default port, trailing slash, opaque origin with a
    // same-origin fetch-metadata assertion.
    const accepted: Array<Record<string, string>> = [
      { origin: "https://chengbuwan.com" },
      { origin: "https://www.chengbuwan.com:443" },
      { origin: "https://www.chengbuwan.com/" },
      { origin: "null", "sec-fetch-site": "same-origin" },
    ];
    for (const headers of accepted) {
      expect((await post(headers)).status).toBe(302);
    }
    for (const headers of [
      { origin: "https://evil.example.com" },
      { origin: "null" },
      { origin: "https://www.chengbuwan.com.evil.example.com" },
    ]) {
      expect((await post(headers)).status).toBe(403);
    }
  });
});

describe("token endpoint", () => {
  it("exchanges a code for tokens and serves userinfo without email", async () => {
    const { tokens } = await fullGrant("oauth-happy");
    expect(tokens.token_type).toBe("Bearer");
    expect(tokens.expires_in).toBe(3600);
    expect(tokens.scope).toBe("ai profile");
    expect(tokens.access_token).toBeTruthy();
    expect(tokens.refresh_token).toBeTruthy();

    const info = await userinfo(tokens.access_token);
    expect(info.status).toBe(200);
    const body = (await info.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      id: "oauth-happy",
      name: "用户oauth-happy",
      plan: "free",
    });
    expect(body).not.toHaveProperty("email");
  });

  it("rejects a wrong PKCE verifier and a redirect mismatch", async () => {
    const cookie = await signIn("oauth-pkce");
    const { verifier, challenge } = await pkcePair();
    const code = await approve(cookie, challenge);

    const wrongVerifier = await exchange(code, "a".repeat(43));
    expect(wrongVerifier.response.status).toBe(400);
    expect(wrongVerifier.tokens).toMatchObject({ error: "invalid_grant" });

    const wrongRedirect = await tokenRequest({
      grant_type: "authorization_code",
      code,
      redirect_uri: "yulanbrowser://oauth/other",
      code_verifier: verifier,
    });
    expect(wrongRedirect.status).toBe(400);
    expect(await wrongRedirect.json()).toMatchObject({
      error: "invalid_grant",
    });

    const ok = await exchange(code, verifier);
    expect(ok.response.status).toBe(200);
  });

  it("kills the issued family when a code is replayed", async () => {
    const cookie = await signIn("oauth-code-reuse");
    const { verifier, challenge } = await pkcePair();
    const code = await approve(cookie, challenge);
    const { tokens } = await exchange(code, verifier);
    expect((await userinfo(tokens.access_token)).status).toBe(200);

    const replay = await exchange(code, verifier);
    expect(replay.response.status).toBe(400);
    expect(replay.tokens).toMatchObject({ error: "invalid_grant" });
    expect((await userinfo(tokens.access_token)).status).toBe(401);
  });

  it("rejects an expired code", async () => {
    const cookie = await signIn("oauth-expired");
    const { verifier, challenge } = await pkcePair();
    const code = await approve(cookie, challenge);
    await db
      .update(oauthCode)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(oauthCode.codeHash, await sha256Hex(code)));
    const { response, tokens } = await exchange(code, verifier);
    expect(response.status).toBe(400);
    expect(tokens).toMatchObject({ error: "invalid_grant" });
  });

  it("rotates refresh tokens and revokes the family on replay", async () => {
    const { tokens } = await fullGrant("oauth-rotate");
    const rotated = await tokenRequest({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
    });
    expect(rotated.status).toBe(200);
    const next = (await rotated.json()) as TokenPair;
    expect(next.refresh_token).not.toBe(tokens.refresh_token);
    expect((await userinfo(next.access_token)).status).toBe(200);

    const replay = await tokenRequest({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
    });
    expect(replay.status).toBe(400);
    expect(await replay.json()).toMatchObject({ error: "invalid_grant" });

    // The whole family is dead, including the newest pair.
    expect((await userinfo(next.access_token)).status).toBe(401);
    const deadRefresh = await tokenRequest({
      grant_type: "refresh_token",
      refresh_token: next.refresh_token,
    });
    expect(deadRefresh.status).toBe(400);
  });

  it("rejects bad client and grant types without detail", async () => {
    const badClient = await handleOAuthToken(
      new Request(`${ORIGIN}/api/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          grant_type: "refresh_token",
          refresh_token: "whatever",
          client_id: "other",
        }),
      }),
      env,
    );
    expect(badClient.status).toBe(401);
    const badGrant = await tokenRequest({ grant_type: "password" });
    expect(badGrant.status).toBe(400);
    expect(await badGrant.json()).toMatchObject({
      error: "unsupported_grant_type",
    });
  });
});

describe("revoke and grants", () => {
  it("revokes by refresh token, idempotently", async () => {
    const { tokens } = await fullGrant("oauth-revoke");
    const revoke = (token: string) =>
      handleOAuthRevoke(
        new Request(`${ORIGIN}/api/oauth/revoke`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token }),
        }),
        env,
      );
    expect((await revoke(tokens.refresh_token)).status).toBe(200);
    expect((await userinfo(tokens.access_token)).status).toBe(401);
    expect((await revoke(tokens.refresh_token)).status).toBe(200);
    expect((await revoke("never-issued")).status).toBe(200);
  });

  it("lists and deletes grants with the session cookie only", async () => {
    const { cookie, tokens } = await fullGrant("oauth-grants");

    const anonymous = await handleOAuthGrants(
      new Request(`${ORIGIN}/api/oauth/grants`, {
        headers: { authorization: `Bearer ${tokens.access_token}` },
      }),
      env,
    );
    expect(anonymous.status).toBe(401);

    const listed = await handleOAuthGrants(
      new Request(`${ORIGIN}/api/oauth/grants`, { headers: { cookie } }),
      env,
    );
    expect(listed.status).toBe(200);
    const { grants } = (await listed.json()) as {
      grants: Array<{ id: string; appName: string; createdAt: string }>;
    };
    expect(grants).toHaveLength(1);
    expect(grants[0]!.appName).toBe("欲蓝浏览器");
    expect(grants[0]!.createdAt).toBeTruthy();

    const deleted = await handleOAuthGrants(
      new Request(`${ORIGIN}/api/oauth/grants?id=${grants[0]!.id}`, {
        method: "DELETE",
        headers: { cookie },
      }),
      env,
    );
    expect(deleted.status).toBe(200);
    expect((await userinfo(tokens.access_token)).status).toBe(401);
  });

  it("keeps one grant per app across repeated logins", async () => {
    const cookie = await signIn("oauth-relogin");
    const listGrants = async () => {
      const listed = await handleOAuthGrants(
        new Request(`${ORIGIN}/api/oauth/grants`, { headers: { cookie } }),
        env,
      );
      expect(listed.status).toBe(200);
      return (
        (await listed.json()) as {
          grants: Array<{ id: string; scope: string; createdAt: string }>;
        }
      ).grants;
    };

    const first = await pkcePair();
    const firstCode = await approve(cookie, first.challenge, "profile");
    expect((await exchange(firstCode, first.verifier)).response.status).toBe(
      200,
    );
    const afterFirst = await listGrants();
    expect(afterFirst).toHaveLength(1);
    expect(afterFirst[0]!.scope).toBe("profile");

    // Logging in again (the 20:29 / 20:32 case) must refresh the same
    // row — same id, updated scope — not stack a second entry.
    const second = await pkcePair();
    const secondCode = await approve(cookie, second.challenge, "ai profile");
    expect((await exchange(secondCode, second.verifier)).response.status).toBe(
      200,
    );
    const afterSecond = await listGrants();
    expect(afterSecond).toHaveLength(1);
    expect(afterSecond[0]!.id).toBe(afterFirst[0]!.id);
    expect(afterSecond[0]!.scope).toBe("ai profile");
    expect(
      new Date(afterSecond[0]!.createdAt).getTime(),
    ).toBeGreaterThanOrEqual(new Date(afterFirst[0]!.createdAt).getTime());
  });
});

describe("scope enforcement on the AI API", () => {
  it("refuses a profile-only token and a missing token", async () => {
    const { tokens } = await fullGrant("oauth-scope", "profile");
    const quota = await handleAiQuota(
      new Request(`${ORIGIN}/api/ai/quota`, {
        headers: { authorization: `Bearer ${tokens.access_token}` },
      }),
      env,
    );
    expect(quota.status).toBe(403);
    expect(await quota.json()).toMatchObject({
      error: "insufficient_scope",
    });

    const anonymous = await handleAiQuota(
      new Request(`${ORIGIN}/api/ai/quota`, {
        headers: { authorization: "Bearer not-a-token" },
      }),
      env,
    );
    expect(anonymous.status).toBe(401);

    expect((await userinfo()).status).toBe(401);
  });

  it("accepts an ai-scope token for quota", async () => {
    const { tokens } = await fullGrant("oauth-ai-quota", "ai");
    const quota = await handleAiQuota(
      new Request(`${ORIGIN}/api/ai/quota`, {
        headers: { authorization: `Bearer ${tokens.access_token}` },
      }),
      env,
    );
    expect(quota.status).toBe(200);
    const body = (await quota.json()) as { quota: { plan: string } };
    expect(body.quota.plan).toBe("free");

    // ...but that token has no profile scope.
    expect((await userinfo(tokens.access_token)).status).toBe(403);
  });
});

describe("banned accounts", () => {
  it("blocks authorize, token, refresh and Bearer AI use with the reason", async () => {
    const { cookie, tokens } = await fullGrant("oauth-banned");
    const { verifier, challenge } = await pkcePair();
    const pendingCode = await approve(cookie, challenge);

    await db
      .update(userTable)
      .set({ banned: true, banReason: "刷额度" })
      .where(eq(userTable.id, "oauth-banned"));

    const page = await handleOAuthAuthorize(
      new Request(authorizeUrl(challenge), { headers: { cookie } }),
      env,
    );
    expect(page.status).toBe(403);
    expect(await page.text()).toContain("刷额度");

    const exchangeAfterBan = await exchange(pendingCode, verifier);
    expect(exchangeAfterBan.response.status).toBe(403);
    expect(exchangeAfterBan.tokens).toMatchObject({
      error: "access_denied",
      code: "BANNED_USER",
    });

    const refresh = await tokenRequest({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
    });
    expect(refresh.status).toBe(403);
    expect(await refresh.json()).toMatchObject({ code: "BANNED_USER" });

    const quota = await handleAiQuota(
      new Request(`${ORIGIN}/api/ai/quota`, {
        headers: { authorization: `Bearer ${tokens.access_token}` },
      }),
      env,
    );
    expect(quota.status).toBe(403);
    expect(await quota.json()).toMatchObject({ code: "BANNED_USER" });
  });
});

describe("admin oauth apps", () => {
  async function adminCookie(id: string): Promise<string> {
    const cookie = await signIn(id);
    await db
      .update(userTable)
      .set({ role: "admin" })
      .where(eq(userTable.id, id));
    return cookie;
  }

  function adminRequest(
    cookie: string,
    method: string,
    body?: Record<string, unknown>,
  ): Promise<Response> {
    return handleAdminOAuthApps(
      new Request(`${ORIGIN}/api/admin/oauth-apps`, {
        method,
        headers: { cookie, "content-type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      }),
      env,
    );
  }

  it("creates, disables and deletes an app; non-admins are refused", async () => {
    const userCookie = await signIn("oauth-apps-user");
    expect((await adminRequest(userCookie, "GET")).status).toBe(403);

    const cookie = await adminCookie("oauth-apps-admin");
    const list = await adminRequest(cookie, "GET");
    expect(list.status).toBe(200);
    const listed = (await list.json()) as {
      apps: Array<{ clientId: string }>;
      userCreationOpen: boolean;
    };
    expect(listed.apps.map((a) => a.clientId)).toContain("yulan-browser");
    expect(listed.userCreationOpen).toBe(true);

    const created = await adminRequest(cookie, "POST", {
      clientId: "test-app",
      name: "测试应用",
      redirectUris: ["https://example.com/callback"],
      scopes: ["profile"],
      isPublic: false,
    });
    expect(created.status).toBe(200);
    const createdBody = (await created.json()) as {
      clientSecret?: string;
      app: { status: string; ownerUserId: string | null };
    };
    expect(createdBody.clientSecret).toBeTruthy();
    expect(createdBody.app.status).toBe("approved");
    expect(createdBody.app.ownerUserId).toBeNull();

    // Disabled app is refused at authorize time.
    await adminRequest(cookie, "PATCH", {
      clientId: "test-app",
      disabled: true,
    });
    const { challenge } = await pkcePair();
    const params = new URLSearchParams({
      response_type: "code",
      client_id: "test-app",
      redirect_uri: "https://example.com/callback",
      scope: "profile",
      state: "s",
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    const refused = await handleOAuthAuthorize(
      new Request(`${ORIGIN}/oauth/authorize?${params}`, {
        headers: { cookie: userCookie },
      }),
      env,
    );
    expect(refused.status).toBe(403);

    // The seeded browser app cannot be deleted; the test app can.
    expect(
      (await adminRequest(cookie, "DELETE", { clientId: "yulan-browser" }))
        .status,
    ).toBe(400);
    expect(
      (await adminRequest(cookie, "DELETE", { clientId: "test-app" })).status,
    ).toBe(200);
  });
});

describe("subscription reclaim of OAuth apps", () => {
  const DAY = 24 * 3600_000;

  async function seedOwnedApp(
    ownerId: string,
    clientId: string,
    createdDaysAgo: number,
  ): Promise<void> {
    const at = new Date(Date.now() - createdDaysAgo * DAY);
    await db.insert(oauthApp).values({
      clientId,
      name: clientId,
      redirectUris: JSON.stringify(["https://example.com/callback"]),
      scopes: "profile",
      isPublic: true,
      ownerUserId: ownerId,
      status: "approved",
      disabled: false,
      createdAt: at,
      updatedAt: at,
    });
  }

  async function setPlan(
    userId: string,
    plan: "plus" | "pro",
    expiresAt: number,
  ): Promise<void> {
    const values = {
      userId,
      plan,
      expiresAt: new Date(expiresAt),
      updatedAt: new Date(),
    };
    await db
      .insert(userPlan)
      .values(values)
      .onConflictDoUpdate({ target: userPlan.userId, set: values });
  }

  async function authorizeGet(
    cookie: string,
    clientId: string,
  ): Promise<Response> {
    const { challenge } = await pkcePair();
    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: "https://example.com/callback",
      scope: "profile",
      state: "s",
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    return handleOAuthAuthorize(
      new Request(`${ORIGIN}/oauth/authorize?${params}`, {
        headers: { cookie },
      }),
      env,
    );
  }

  async function grantFor(
    cookie: string,
    clientId: string,
  ): Promise<TokenPair> {
    const { verifier, challenge } = await pkcePair();
    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: "https://example.com/callback",
      scope: "profile",
      state: "s",
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    const approved = await handleOAuthAuthorize(
      new Request(`${ORIGIN}/oauth/authorize?${params}`, {
        method: "POST",
        headers: {
          cookie,
          origin: ORIGIN,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ decision: "approve" }),
      }),
      env,
    );
    expect(approved.status).toBe(302);
    const code = new URL(approved.headers.get("location")!).searchParams.get(
      "code",
    )!;
    const exchanged = await handleOAuthToken(
      new Request(`${ORIGIN}/api/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_id: clientId,
          grant_type: "authorization_code",
          code,
          redirect_uri: "https://example.com/callback",
          code_verifier: verifier,
        }),
      }),
      env,
    );
    expect(exchanged.status).toBe(200);
    return (await exchanged.json()) as TokenPair;
  }

  function refresh(clientId: string, refreshToken: string): Promise<Response> {
    return handleOAuthToken(
      new Request(`${ORIGIN}/api/oauth/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_id: clientId,
          grant_type: "refresh_token",
          refresh_token: refreshToken,
        }),
      }),
      env,
    );
  }

  it("lapse past grace suspends authorize/token/Bearer; renewal restores", async () => {
    const owner = "oauth-reclaim-owner";
    const cookie = await signIn(owner);
    await setPlan(owner, "plus", Date.now() + 30 * DAY);
    await seedOwnedApp(owner, "reclaim-app", 1);
    const tokens = await grantFor(cookie, "reclaim-app");
    expect((await userinfo(tokens.access_token)).status).toBe(200);

    // Inside the 7-day grace the app still works.
    await setPlan(owner, "plus", Date.now() - 3 * DAY);
    expect((await authorizeGet(cookie, "reclaim-app")).status).toBe(200);

    // Past the grace: authorize refused, Bearer dead, refresh refused.
    await setPlan(owner, "plus", Date.now() - 8 * DAY);
    expect((await authorizeGet(cookie, "reclaim-app")).status).toBe(403);
    expect((await userinfo(tokens.access_token)).status).toBe(401);
    const refused = await refresh("reclaim-app", tokens.refresh_token);
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { code: string }).code).toBe(
      "OAUTH_APP_PLAN_EXPIRED",
    );
    const row = await db.query.oauthApp.findFirst({
      where: eq(oauthApp.clientId, "reclaim-app"),
    });
    expect(row?.planSuspended).toBe(true);
    expect(row?.disabled).toBe(false);

    // The account page shows the suspension.
    const mine = await handleUserOAuthApps(
      new Request(`${ORIGIN}/api/oauth/apps`, { headers: { cookie } }),
      env,
    );
    const mineBody = (await mine.json()) as {
      apps: Array<{ clientId: string; planSuspended: boolean }>;
    };
    expect(
      mineBody.apps.find((a) => a.clientId === "reclaim-app")?.planSuspended,
    ).toBe(true);

    // Renewal restores everything, including the paused refresh token.
    await setPlan(owner, "plus", Date.now() + 365 * DAY);
    expect((await authorizeGet(cookie, "reclaim-app")).status).toBe(200);
    const revived = await refresh("reclaim-app", tokens.refresh_token);
    expect(revived.status).toBe(200);
    const revivedTokens = (await revived.json()) as TokenPair;
    expect((await userinfo(revivedTokens.access_token)).status).toBe(200);
    const after = await db.query.oauthApp.findFirst({
      where: eq(oauthApp.clientId, "reclaim-app"),
    });
    expect(after?.planSuspended).toBe(false);
  });

  it("downgrade Pro -> Plus suspends only the newest apps beyond 2", async () => {
    const owner = "oauth-downgrade-owner";
    const cookie = await signIn(owner);
    await setPlan(owner, "pro", Date.now() + 30 * DAY);
    await seedOwnedApp(owner, "down-app-1", 3);
    await seedOwnedApp(owner, "down-app-2", 2);
    await seedOwnedApp(owner, "down-app-3", 1);
    for (const id of ["down-app-1", "down-app-2", "down-app-3"]) {
      expect((await authorizeGet(cookie, id)).status).toBe(200);
    }

    await setPlan(owner, "plus", Date.now() + 30 * DAY);
    await runOAuthPlanMaintenance(env);
    expect((await authorizeGet(cookie, "down-app-1")).status).toBe(200);
    expect((await authorizeGet(cookie, "down-app-2")).status).toBe(200);
    expect((await authorizeGet(cookie, "down-app-3")).status).toBe(403);
    const third = await db.query.oauthApp.findFirst({
      where: eq(oauthApp.clientId, "down-app-3"),
    });
    expect(third?.planSuspended).toBe(true);

    // Upgrading back revives the suspended app.
    await setPlan(owner, "pro", Date.now() + 30 * DAY);
    expect((await authorizeGet(cookie, "down-app-3")).status).toBe(200);
  });

  it("admin-owned and ownerless apps are exempt", async () => {
    const admin = "oauth-reclaim-admin";
    const cookie = await signIn(admin);
    await db
      .update(userTable)
      .set({ role: "admin" })
      .where(eq(userTable.id, admin));
    // No plan row at all: an ordinary account would be free (0 apps).
    await seedOwnedApp(admin, "admin-owned-app", 1);
    expect((await authorizeGet(cookie, "admin-owned-app")).status).toBe(200);
    // The built-in ownerless browser app keeps working.
    const { challenge } = await pkcePair();
    const builtin = await handleOAuthAuthorize(
      new Request(authorizeUrl(challenge, "profile"), {
        headers: { cookie },
      }),
      env,
    );
    expect(builtin.status).toBe(200);
  });
});
