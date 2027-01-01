import { createAuthMiddleware } from "@better-auth/core/api";
import { APIError } from "@better-auth/core/error";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getSessionFromCtx } from "better-auth/api";
import { betterAuth } from "better-auth/minimal";
import { emailOTP } from "better-auth/plugins";
import { renderToStaticMarkup } from "react-dom/server";
import { resolveSiteConfig } from "@/features/config/config.resolve";
import * as ConfigRepo from "@/features/config/data/config.data";
import { AuthEmail } from "@/features/email/templates/AuthEmail";
import {
  emailSiteOf,
  type EmailSite,
} from "@/features/email/templates/email-theme";
import {
  inspectApiKeyManagementAccess,
  isApiKeyManagementPath,
  sendsApiKey,
} from "@/lib/auth/api-key-guard";
import { createAuthConfig } from "@/lib/auth/auth.config";
import { getRateLimiter } from "@/lib/do/rate-limiter-binding";
import { isTidbConfigured } from "@/lib/db";
import * as sqliteAuthSchema from "@/lib/db/schema/auth.table";
import * as tidbAuthSchema from "@/lib/db/tidb/auth.table";
import { serverEnv } from "@/lib/env/server.env";
import { m } from "@/paraglide/messages";

async function checkEmailRateLimit(
  scope: string,
  email: string,
  capacity = 5,
): Promise<{ allowed: boolean; retryAfterMs: number }> {
  const identifier = `${scope}:${email.toLowerCase().trim()}`;
  const rateLimiter = await getRateLimiter(identifier);
  const { allowed, retryAfterMs } = await rateLimiter.checkLimit({
    capacity,
    interval: "1h",
  });
  return { allowed, retryAfterMs };
}

function rateLimitedError(retryAfterMs: number) {
  return new APIError(
    "TOO_MANY_REQUESTS",
    {
      code: "RATE_LIMITED",
      message: "Too Many Requests",
      retryAfterMs,
    },
    {
      "Retry-After": String(Math.max(1, Math.ceil(retryAfterMs / 1000))),
    },
  );
}

// A password is an optional second way in for a User who already exists
// (ADR 0042): registration stays with the Sign-in Code and GitHub, so
// sign-up and email-verification links stay off, along with the OTP flows
// other than sign-in — the emailOTP plugin's password reset would even
// create a credential account, so it is switched off outright too.
const DISABLED_AUTH_PATHS = [
  "/sign-up/email",
  "/send-verification-email",
  "/verify-email",
  "/email-otp/check-verification-otp",
  "/email-otp/verify-email",
  "/email-otp/request-password-reset",
  "/email-otp/reset-password",
  "/forget-password/email-otp",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
];

// The admin plugin is kept for its schema fields (role/banned), the ban
// refusal at session creation, and `bannedUserMessage` — but none of its
// HTTP endpoints are used: the frontend never calls `authClient.admin`,
// and banning runs through the blog's own oRPC service straight against
// the database. `disabledPaths` only gates the HTTP handler, so internal
// `auth.api` calls stay available if server code ever needs one. Leaving
// these reachable would expose create-user/set-role/impersonate to any
// Admin session (or stolen cookie) for no product reason.
const DISABLED_ADMIN_PATHS = [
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

async function getEmailSite(db: DB): Promise<EmailSite> {
  return emailSiteOf(resolveSiteConfig(await ConfigRepo.getSystemConfig(db)));
}

export function getAuth({ db, env }: { db: DB; env: Env }) {
  const {
    BETTER_AUTH_SECRET,
    BETTER_AUTH_URL,
    LOCALE,
    GITHUB_CLIENT_ID,
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GITHUB_CLIENT_SECRET,
    ALLOW_FIRST_USER_ADMIN,
  } = serverEnv(env);
  const config = createAuthConfig();

  return betterAuth({
    ...config,
    socialProviders: {
      github: {
        clientId: GITHUB_CLIENT_ID,
        clientSecret: GITHUB_CLIENT_SECRET,
      },
      // Google appears only once its OAuth client exists in the Worker
      // secrets; until then sign-in and linking simply do not offer it.
      ...(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
        ? {
            google: {
              clientId: GOOGLE_CLIENT_ID,
              clientSecret: GOOGLE_CLIENT_SECRET,
            },
          }
        : {}),
    },
    account: {
      accountLinking: {
        enabled: true,
        // GitHub/Google prove the inbox they carry; a User may link one
        // whose email differs from the account email.
        trustedProviders: ["github", "google"],
        allowDifferentEmails: true,
      },
    },
    emailAndPassword: {
      enabled: true,
      // No registration by password: a User arrives through a Sign-in Code
      // or GitHub, then may set a password in account settings. That keeps
      // every password attached to an email already proven to its owner.
      disableSignUp: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      // Better Auth hashes with scrypt (N=16384, r=16, p=1, 64-byte key,
      // random 16-byte salt) into account.password; nothing is stored in
      // plain text and no migration is needed, the column already exists.
      resetPasswordTokenExpiresIn: 60 * 60,
      // A reset means the old password may be in the wrong hands, so every
      // session goes; signing in again is the price.
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        const emailHtml = renderToStaticMarkup(
          AuthEmail({
            locale: LOCALE,
            site: await getEmailSite(db),
            type: "reset-password",
            url,
          }),
        );

        await env.QUEUE.send({
          type: "EMAIL",
          data: {
            to: user.email,
            subject: m.email_auth_reset_password_subject(
              {},
              { locale: LOCALE },
            ),
            html: emailHtml,
          },
        });
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const emailLimits: Record<string, { scope: string; capacity: number }> =
          {
            // 5 Sign-in Codes per hour for one email. A code creates a User
            // for any email, so refusing openly reveals nothing about Users.
            "/email-otp/send-verification-otp": {
              scope: "sign-in-code",
              capacity: 5,
            },
            // Password guesses against one account, across every IP. The
            // budget is generous so an attacker cannot easily lock the owner
            // out of password sign-in; Captcha and the per-IP limits in
            // handleAuthRequest carry the rest.
            "/sign-in/email": { scope: "password-sign-in", capacity: 20 },
            // Reset mail is sent only when the email exists, but the answer
            // is the same either way; the limit keeps it from becoming a
            // mail cannon aimed at one inbox.
            "/request-password-reset": {
              scope: "password-reset",
              capacity: 5,
            },
          };
        const emailLimit = emailLimits[ctx.path];
        if (emailLimit) {
          const email =
            typeof ctx.body?.email === "string" ? ctx.body.email.trim() : "";
          if (!email) return;

          const limit = await checkEmailRateLimit(
            emailLimit.scope,
            email,
            emailLimit.capacity,
          );
          if (limit.allowed) return;

          throw rateLimitedError(limit.retryAfterMs);
        }

        if (!isApiKeyManagementPath(ctx.path)) return;

        const headers = ctx.headers ?? ctx.request?.headers ?? null;
        const hasApiKeyHeader = sendsApiKey(headers);
        let role: string | null = null;
        if (ctx.request && !hasApiKeyHeader) {
          const session = await getSessionFromCtx(ctx);
          const user = session?.user as { role?: string | null } | undefined;
          role = user?.role ?? null;
        }
        const denial = inspectApiKeyManagementAccess({
          path: ctx.path,
          headers,
          isHttpRequest: Boolean(ctx.request),
          role,
        });
        if (!denial.denied) return;

        throw APIError.from("FORBIDDEN", {
          code: denial.code,
          message:
            denial.code === "API_KEY_CANNOT_MANAGE_API_KEYS"
              ? "API keys cannot manage API keys"
              : "Only an Admin can manage API keys",
        });
      }),
    },
    plugins: [
      ...config.plugins,
      emailOTP({
        otpLength: 6,
        expiresIn: 10 * 60,
        allowedAttempts: 3,
        storeOTP: "hashed",
        sendVerificationOTP: async ({ email, otp, type }) => {
          // Only Sign-in Codes are emailed; the other OTP types belong to
          // flows this blog does not offer.
          if (type !== "sign-in") return;

          const emailHtml = renderToStaticMarkup(
            AuthEmail({
              locale: LOCALE,
              site: await getEmailSite(db),
              type: "sign-in-code",
              code: otp,
            }),
          );

          await env.QUEUE.send({
            type: "EMAIL",
            data: {
              to: email,
              subject: m.email_auth_sign_in_code_subject(
                {},
                { locale: LOCALE },
              ),
              html: emailHtml,
            },
          });
        },
      }),
    ],
    disabledPaths: [...DISABLED_AUTH_PATHS, ...DISABLED_ADMIN_PATHS],
    // handleAuthRequest rate limits auth POSTs through the RateLimiter Durable
    // Object; Better Auth's per-isolate limiter would answer the Sign-in Code
    // paths first, with a different 429 shape.
    rateLimit: { enabled: false },
    // Auth tables live in TiDB once it is configured, on D1 until then;
    // the proxy `db` routes by table object either way, so only the
    // adapter's dialect and schema switch.
    database: drizzleAdapter(db as never, {
      provider: isTidbConfigured(env) ? "mysql" : "sqlite",
      schema: isTidbConfigured(env) ? tidbAuthSchema : sqliteAuthSchema,
    }),
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            // Bootstrap only, and only when the deployer opted in with
            // ALLOW_FIRST_USER_ADMIN=true (see server.env.ts): with the
            // switch off, an empty user table grants Admin to nobody.
            if (ALLOW_FIRST_USER_ADMIN !== "true") {
              return { data: user };
            }
            const existing = await db.query.user.findFirst({
              columns: { id: true },
            });
            if (!existing) {
              return { data: { ...user, role: "admin" } };
            }
            return { data: user };
          },
        },
      },
    },
    secret: BETTER_AUTH_SECRET,
    baseURL: BETTER_AUTH_URL,
  });
}

export type Auth = ReturnType<typeof getAuth>;
export type Session = Auth["$Infer"]["Session"];

// Building an instance costs milliseconds of CPU, and SSR evaluates a fresh
// oRPC context for every procedure call, so instances are keyed by the
// request's ExecutionContext: each Worker invocation gets its own, and every
// context and the session query within it share it. An instance never
// outlives its request, since its hooks hold that request's env and db.
const authByRequest = new WeakMap<ExecutionContext<unknown>, Auth>();

/** The request's Better Auth instance, built on first use. */
export function getRequestAuth({
  db,
  env,
  executionCtx,
}: {
  db: DB;
  env: Env;
  executionCtx: ExecutionContext<unknown>;
}): Auth {
  let auth = authByRequest.get(executionCtx);
  if (!auth) {
    auth = getAuth({ db, env });
    authByRequest.set(executionCtx, auth);
  }
  return auth;
}
