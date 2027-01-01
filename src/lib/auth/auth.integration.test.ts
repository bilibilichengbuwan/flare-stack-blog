import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { createTestContext, seedUser } from "tests/test-utils";
import { describe, expect, it, vi } from "vitest";
import { hashPassword } from "better-auth/crypto";
import { getAuth } from "@/lib/auth/auth.server";
import { account, session, user } from "@/lib/db/schema";
import { handleAuthRequest } from "@/lib/http/handle-auth-request";
import * as AuthService from "@/features/auth/service/auth.service";

vi.mock("@/lib/captcha", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/captcha")>()),
  captchaGate: () => ({
    mode: "enforce",
    secret: "test-secret-at-least-16-bytes",
  }),
  verifyCapToken: vi.fn(() => Promise.resolve(true)),
  verifySlideToken: vi.fn(() => Promise.resolve(true)),
}));

function sendCodeRequest(email: string, ip: string) {
  return new Request(
    "http://localhost:3000/api/auth/email-otp/send-verification-otp",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "cf-connecting-ip": ip,
        "X-Captcha-Token": "test-token",
      },
      body: JSON.stringify({ email, type: "sign-in" }),
    },
  );
}

function spyOnQueue() {
  return vi.spyOn(env.QUEUE, "send").mockResolvedValue({
    metadata: { metrics: { backlogBytes: 0, backlogCount: 0 } },
  });
}

/** Sends a Sign-in Code over HTTP and reads it back from the queued email. */
async function sendCode(email: string, ip = "203.0.113.1") {
  const queueSend = spyOnQueue();
  const res = await handleAuthRequest(sendCodeRequest(email, ip), env);
  expect(res.status).toBe(200);

  const message = queueSend.mock.calls.at(-1)?.[0] as {
    data: { html: string };
  };
  const code = /letter-spacing:8px[^>]*>(\d{6})</.exec(message.data.html)?.[1];
  if (!code) throw new Error("No Sign-in Code in the queued email");
  return code;
}

describe("Sign-in Code", () => {
  it("enqueues an email carrying the code", async () => {
    const queueSend = spyOnQueue();

    const res = await handleAuthRequest(
      sendCodeRequest("reader@example.com", "203.0.113.2"),
      env,
    );

    expect(res.status).toBe(200);
    expect(queueSend).toHaveBeenCalledWith({
      type: "EMAIL",
      data: {
        to: "reader@example.com",
        subject: expect.any(String),
        html: expect.stringMatching(/letter-spacing:8px[^>]*>\d{6}</),
      },
    });
  });

  it("creates a verified User with no name for a new email", async () => {
    const context = createTestContext();
    const auth = getAuth({ db: context.db, env });
    const otp = await sendCode("new@example.com");

    const result = await auth.api.signInEmailOTP({
      body: { email: "new@example.com", otp },
    });

    expect(result.token).toBeTruthy();
    const [created] = await context.db
      .select({ name: user.name, emailVerified: user.emailVerified })
      .from(user)
      .where(eq(user.email, "new@example.com"));
    expect(created).toEqual({ name: "", emailVerified: true });
  });

  it("signs an existing User in to the same account", async () => {
    const context = createTestContext();
    const auth = getAuth({ db: context.db, env });
    await seedUser(context.db, {
      id: "existing-user",
      name: "Existing",
      email: "existing@example.com",
      emailVerified: true,
    });
    const otp = await sendCode("existing@example.com");

    const result = await auth.api.signInEmailOTP({
      body: { email: "existing@example.com", otp },
    });

    expect(result.user.id).toBe("existing-user");
    const users = await context.db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, "existing@example.com"));
    expect(users).toHaveLength(1);
  });

  it("refuses the 6th code for one email within an hour", async () => {
    spyOnQueue();
    const email = "busy@example.com";

    // A fresh IP per request keeps the per-IP limit out of the way.
    for (let i = 0; i < 5; i++) {
      const res = await handleAuthRequest(
        sendCodeRequest(email, `198.51.100.${i}`),
        env,
      );
      expect(res.status).toBe(200);
    }

    const res = await handleAuthRequest(
      sendCodeRequest(email, "198.51.100.99"),
      env,
    );

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      code: "RATE_LIMITED",
      message: "Too Many Requests",
      retryAfterMs: expect.any(Number),
    });
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  });
});

describe("password sign-in", () => {
  function passwordRequest(
    path: string,
    body: Record<string, unknown>,
    ip: string,
    headers: Record<string, string> = {},
  ) {
    return new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "cf-connecting-ip": ip,
        "X-Captcha-Token": "test-token",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  }

  async function seedPasswordUser(
    context: ReturnType<typeof createTestContext>,
    id: string,
    email: string,
    extra: { banned?: boolean } = {},
  ) {
    await seedUser(context.db, {
      id,
      name: "Password",
      email,
      emailVerified: true,
      ...extra,
    });
    await context.db.insert(account).values({
      id: `${id}-account`,
      accountId: id,
      providerId: "credential",
      userId: id,
      password: await hashPassword("correct-horse-1"),
    });
  }

  it("signs a User in with the right password", async () => {
    const context = createTestContext();
    await seedPasswordUser(context, "pw-user", "pw@example.com");

    const res = await handleAuthRequest(
      passwordRequest(
        "/sign-in/email",
        { email: "pw@example.com", password: "correct-horse-1" },
        "203.0.113.10",
      ),
      env,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeTruthy();
  });

  it("keeps registration by password switched off", async () => {
    const res = await handleAuthRequest(
      passwordRequest(
        "/sign-up/email",
        {
          email: "new-pw@example.com",
          password: "correct-horse-1",
          name: "New",
        },
        "203.0.113.31",
      ),
      env,
    );

    expect(res.status).toBe(404);
  });

  it("sets a first password from a signed-in session, then signs in with it", async () => {
    const context = createTestContext();
    const otp = await sendCode("setter@example.com", "203.0.113.32");
    const signIn = await handleAuthRequest(
      passwordRequest(
        "/sign-in/email-otp",
        { email: "setter@example.com", otp },
        "203.0.113.32",
      ),
      env,
    );
    expect(signIn.status).toBe(200);
    const cookie = signIn.headers.get("set-cookie") ?? "";
    const auth = getAuth({ db: context.db, env });
    const session = await auth.api.getSession({
      headers: new Headers({ cookie }),
    });
    if (!session) throw new Error("No session after code sign-in");

    const serviceContext = {
      db: context.db,
      env,
      getAuth: async () => auth,
      session,
      headers: new Headers({ cookie }),
    };
    expect(await AuthService.getPasswordStatus(serviceContext)).toEqual({
      hasPassword: false,
    });
    const set = await AuthService.setInitialPassword(serviceContext, {
      newPassword: "brand-new-pass-1",
    });
    expect(set.error).toBeNull();
    expect(await AuthService.getPasswordStatus(serviceContext)).toEqual({
      hasPassword: true,
    });

    const res = await handleAuthRequest(
      passwordRequest(
        "/sign-in/email",
        { email: "setter@example.com", password: "brand-new-pass-1" },
        "203.0.113.33",
      ),
      env,
    );
    expect(res.status).toBe(200);
  });

  it("resets a forgotten password by emailed link and revokes sessions", async () => {
    const context = createTestContext();
    await seedPasswordUser(context, "pw-reset", "pw-reset@example.com");

    const signIn = await handleAuthRequest(
      passwordRequest(
        "/sign-in/email",
        { email: "pw-reset@example.com", password: "correct-horse-1" },
        "203.0.113.40",
      ),
      env,
    );
    expect(signIn.status).toBe(200);
    const oldCookie = signIn.headers.get("set-cookie") ?? "";

    const queueSend = spyOnQueue();
    const request = await handleAuthRequest(
      passwordRequest(
        "/request-password-reset",
        { email: "pw-reset@example.com", redirectTo: "/reset-password" },
        "203.0.113.41",
      ),
      env,
    );
    expect(request.status).toBe(200);
    const message = queueSend.mock.calls.at(-1)?.[0] as {
      data: { to: string; html: string };
    };
    expect(message.data.to).toBe("pw-reset@example.com");
    const token = /reset-password\/([A-Za-z0-9_-]+)/.exec(
      message.data.html,
    )?.[1];
    if (!token) throw new Error("No reset token in the queued email");

    const reset = await handleAuthRequest(
      passwordRequest(
        "/reset-password",
        { token, newPassword: "reset-pass-123" },
        "203.0.113.42",
      ),
      env,
    );
    expect(reset.status).toBe(200);

    const auth = getAuth({ db: context.db, env });
    const oldSession = await auth.api.getSession({
      headers: new Headers({ cookie: oldCookie }),
      query: { disableCookieCache: true },
    });
    expect(oldSession).toBeNull();

    const res = await handleAuthRequest(
      passwordRequest(
        "/sign-in/email",
        { email: "pw-reset@example.com", password: "reset-pass-123" },
        "203.0.113.43",
      ),
      env,
    );
    expect(res.status).toBe(200);
  });

  it("sends no reset mail for an unknown email but answers the same", async () => {
    const queueSend = spyOnQueue();
    const res = await handleAuthRequest(
      passwordRequest(
        "/request-password-reset",
        { email: "ghost@example.com", redirectTo: "/reset-password" },
        "203.0.113.44",
      ),
      env,
    );

    expect(res.status).toBe(200);
    expect(queueSend).not.toHaveBeenCalled();
  });
});

describe("first User is Admin", () => {
  it("grants Admin to nobody while the bootstrap switch is off", async () => {
    const context = createTestContext();
    const auth = getAuth({ db: context.db, env });

    const otp = await sendCode("first-off@example.com");
    await auth.api.signInEmailOTP({
      body: { email: "first-off@example.com", otp },
    });

    const [first] = await context.db
      .select({ role: user.role })
      .from(user)
      .where(eq(user.email, "first-off@example.com"))
      .limit(1);
    expect(first?.role).not.toBe("admin");
  });

  it("assigns admin to the first created User only when opted in", async () => {
    const context = createTestContext();
    const auth = getAuth({
      db: context.db,
      env: { ...env, ALLOW_FIRST_USER_ADMIN: "true" } as Env,
    });

    const firstOtp = await sendCode("first@example.com");
    await auth.api.signInEmailOTP({
      body: { email: "first@example.com", otp: firstOtp },
    });

    const [first] = await context.db
      .select({ role: user.role })
      .from(user)
      .where(eq(user.email, "first@example.com"))
      .limit(1);
    expect(first?.role).toBe("admin");

    const secondOtp = await sendCode("second@example.com");
    await auth.api.signInEmailOTP({
      body: { email: "second@example.com", otp: secondOtp },
    });

    const [second] = await context.db
      .select({ role: user.role })
      .from(user)
      .where(eq(user.email, "second@example.com"))
      .limit(1);
    expect(second?.role).not.toBe("admin");
  });
});

describe("admin plugin HTTP endpoints", () => {
  const adminPaths = [
    "/admin/create-user",
    "/admin/list-users",
    "/admin/get-user",
    "/admin/update-user",
    "/admin/remove-user",
    "/admin/set-role",
    "/admin/set-user-password",
    "/admin/ban-user",
    "/admin/unban-user",
    "/admin/list-user-sessions",
    "/admin/revoke-user-session",
    "/admin/revoke-user-sessions",
    "/admin/impersonate-user",
    "/admin/stop-impersonating",
    "/admin/has-permission",
  ];

  it("answers 404 for every one of them over HTTP", async () => {
    for (const [index, path] of adminPaths.entries()) {
      const res = await handleAuthRequest(
        new Request(`http://localhost:3000/api/auth${path}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            // A fresh IP per path keeps the per-IP auth limit out of the way.
            "cf-connecting-ip": `203.0.114.${index}`,
          },
          body: JSON.stringify({}),
        }),
        env,
      );
      expect(res.status, path).toBe(404);
    }
  });

  it("leaves internal auth.api calls working", async () => {
    const context = createTestContext();
    const auth = getAuth({ db: context.db, env });

    const created = await auth.api.createUser({
      body: {
        email: "internal@example.com",
        password: "a-long-enough-password",
        name: "Internal",
      },
    });
    expect(created.user.email).toBe("internal@example.com");
  });
});

describe("list-sessions", () => {
  it("lists devices for a session older than a day", async () => {
    const context = createTestContext();
    const otp = await sendCode("devices@example.com", "203.0.113.40");
    const signIn = await handleAuthRequest(
      new Request("http://localhost:3000/api/auth/sign-in/email-otp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "203.0.113.40",
        },
        body: JSON.stringify({ email: "devices@example.com", otp }),
      }),
      env,
    );
    expect(signIn.status).toBe(200);
    const cookie = (signIn.headers.get("set-cookie") ?? "")
      .split(";")
      .find((part) => part.includes("better-auth.session_token="))
      ?.trim();
    expect(cookie).toBeTruthy();

    // Age the session past Better Auth's default 24h freshAge: the
    // account page's 登录设备 tab must still load for a returning reader.
    await context.db
      .update(session)
      .set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) });

    const res = await handleAuthRequest(
      new Request("http://localhost:3000/api/auth/list-sessions", {
        headers: { cookie: cookie! },
      }),
      env,
    );
    expect(res.status).toBe(200);
    const rows = (await res.json()) as unknown[];
    expect(rows).toHaveLength(1);
  });
});
