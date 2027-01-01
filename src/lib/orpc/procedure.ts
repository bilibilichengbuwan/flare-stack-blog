import type { AnyContractProcedure } from "@orpc/contract";
import { ORPCError, os } from "@orpc/server";
import { z } from "zod";
import { sendsApiKey } from "@/lib/auth/api-key-guard";
import type { RateLimitOptions } from "@/lib/do/rate-limiter";
import { getRateLimiter } from "@/lib/do/rate-limiter-binding";
import { rateLimitKeyFromIp } from "@/lib/http/rate-limit-key";
import { captchaGate, verifyCapToken, verifySlideToken } from "@/lib/captcha";
import { headersAreDatacenter } from "@/lib/http/request-network";
import type { ApiContext, AuthedApiContext } from "./context";

/**
 * Reads the caller's session. `authoritative` bypasses Better Auth's
 * 5-minute cookie cache and reads the session and User from the database,
 * so a ban (which deletes sessions) or a role change takes effect on the
 * next request instead of when the cached cookie expires. It costs one
 * D1 read per call; anonymous and API-Key callers are unaffected (no
 * cookie cache to bypass, and a key is already verified against the
 * database). Non-authoritative reads keep the cache: they only
 * personalize public content or pick a rate-limit bucket.
 */
async function readSession(context: ApiContext, authoritative = false) {
  try {
    const auth = await context.getAuth();
    return await auth.api.getSession({
      headers: context.headers,
      ...(authoritative ? { query: { disableCookieCache: true } } : {}),
    });
  } catch (error) {
    // Imported here so better-auth stays out of the public procedures' module
    // graph; getAuth has already loaded it by the time getSession throws.
    const { isAPIError } = await import("better-auth/api");
    if (
      isAPIError(error) &&
      (error.statusCode === 401 || error.statusCode === 403)
    ) {
      // The API Key plugin answers 403 for a key too short to be one
      // (`notakey`, a truncated paste) but 401 for a well-formed wrong key;
      // every invalid key is the caller failing to authenticate.
      const invalidKey = error.body?.code === "INVALID_API_KEY";
      throw new ORPCError(
        error.statusCode === 401 || invalidKey ? "UNAUTHORIZED" : "FORBIDDEN",
        {
          cause: error,
        },
      );
    }
    throw error;
  }
}

/**
 * Only an operation that runs `withRateLimit` or `captchaMiddleware` can
 * answer these, so it declares them itself with `.errors(...)` before `.use`;
 * the middleware is typed to need the declaration.
 */
export const rateLimitErrors = {
  RATE_LIMITED: {
    status: 429,
    message: "Too many requests.",
    data: z.object({ retryAfterMs: z.number() }),
  },
} as const;

export const captchaErrors = {
  CAPTCHA_FAILED: {
    status: 400,
    message: "Captcha verification failed.",
    data: z.object({
      detail: z.enum(["MISSING_TOKEN", "VERIFY_FAILED"]).optional(),
    }),
  },
} as const;

const accessErrors = {
  UNAUTHORIZED: {
    status: 401,
    message: "Authentication is required.",
  },
  FORBIDDEN: {
    status: 403,
    message: "Permission denied.",
  },
} as const;

export const publicProcedure = os.$context<ApiContext>().errors(accessErrors);

export const optionalSessionProcedure = publicProcedure.use(
  async ({ context, next }) => {
    const session = await readSession(context);

    return next({
      context: {
        session,
      },
    });
  },
);

/**
 * Every signed-in operation reads the session authoritatively (see
 * `readSession`): these are the writes, plus the Admin reads built on top,
 * and neither a fresh ban nor a demotion may ride the cookie cache. A
 * banned User whose session row still exists (banned outside the flow
 * that deletes sessions) is refused here too.
 */
export const authProcedure = publicProcedure.use(
  async ({ context, errors, next }) => {
    const session = await readSession(context, true);

    if (!session) {
      throw errors.UNAUTHORIZED();
    }

    const { banned, banExpires } = session.user;
    if (
      banned &&
      !(banExpires && new Date(banExpires).getTime() <= Date.now())
    ) {
      throw errors.FORBIDDEN({ message: "This account has been banned." });
    }

    return next({
      context: {
        session,
      } satisfies Pick<AuthedApiContext, "session">,
    });
  },
);

export const adminProcedure = authProcedure.use(
  async ({ context, errors, next }) => {
    if (context.session.user.role !== "admin") {
      throw errors.FORBIDDEN();
    }

    return next();
  },
);

const refuseApiKey = os
  .$context<ApiContext>()
  .errors({ FORBIDDEN: accessErrors.FORBIDDEN })
  .middleware(async ({ context, errors, next }) => {
    if (sendsApiKey(context.headers)) {
      throw errors.FORBIDDEN({
        message: "Only a browser session can do this, not an API Key.",
      });
    }
    return next();
  });

/**
 * An Admin operation of the admin UI that an API Key cannot call, such as
 * generating a Pairing Code: a key must not mint keys. The API document leaves
 * these operations out (`isBrowserSessionOnly`), since an agent cannot use them.
 */
export const browserAdminProcedure = adminProcedure.use(refuseApiKey);

/**
 * A signed-in User's own browser-session operation that an API Key cannot
 * call, such as setting the account password: a leaked key must not become
 * a password. The API document leaves these out the same way.
 */
export const browserAuthProcedure = authProcedure.use(refuseApiKey);

export function isBrowserSessionOnly(procedure: AnyContractProcedure) {
  const { middlewares } = procedure["~orpc"] as {
    middlewares?: ReadonlyArray<unknown>;
  };
  return middlewares?.includes(refuseApiKey) ?? false;
}

// A signed-in User gets a bucket of their own; the IP bucket behind it only
// caps what one network can do through many accounts.
const IP_BACKSTOP: RateLimitOptions = { capacity: 30, interval: "1m" };

export function withRateLimit(options: RateLimitOptions & { key?: string }) {
  return os
    .$context<ApiContext>()
    .errors(rateLimitErrors)
    .middleware(async ({ context, errors, next }) => {
      const session = await readSession(context);
      const scope = options.key || "default";
      const ip = rateLimitKeyFromIp(context.headers.get("cf-connecting-ip"));

      const buckets = session
        ? [
            { name: `user:${session.user.id}:${scope}`, limit: options },
            { name: `${ip}:${scope}:backstop`, limit: IP_BACKSTOP },
          ]
        : [{ name: `${ip}:${scope}`, limit: options }];

      for (const bucket of buckets) {
        const rateLimiter = await getRateLimiter(bucket.name);
        const result = await rateLimiter.checkLimit(bucket.limit);
        if (!result.allowed) {
          throw errors.RATE_LIMITED({
            data: { retryAfterMs: result.retryAfterMs },
          });
        }
      }

      return next();
    });
}

function captcha(scope: string, options: { unlessAdmin?: boolean } = {}) {
  return os
    .$context<ApiContext>()
    .errors(captchaErrors)
    .middleware(async ({ context, errors, next }) => {
      const gate = captchaGate(context.env);
      if (gate.mode === "off") return next();
      if (gate.mode === "misconfigured") {
        // Production without a secret fails closed; the cause is logged
        // by the gate, the client only sees a failed check.
        throw errors.CAPTCHA_FAILED({
          data: { detail: "VERIFY_FAILED" },
        });
      }

      if (options.unlessAdmin) {
        // The Admin exemption is a role decision, so it reads past the
        // cookie cache like `authProcedure` does.
        const session = await readSession(context, true);
        if (session?.user.role === "admin") return next();
      }

      const token = context.headers.get("X-Captcha-Token");
      if (!token) {
        throw errors.CAPTCHA_FAILED({
          data: { detail: "MISSING_TOKEN" },
        });
      }

      if (!(await verifyCapToken(context.env, token, scope))) {
        throw errors.CAPTCHA_FAILED({
          data: { detail: "VERIFY_FAILED" },
        });
      }

      // Datacenter / proxy-exit networks also solve the slider.
      if (headersAreDatacenter(context.headers)) {
        const slideToken = context.headers.get("X-Slide-Token");
        if (
          !slideToken ||
          !(await verifySlideToken(context.env, slideToken, scope))
        ) {
          throw errors.CAPTCHA_FAILED({
            data: { detail: "VERIFY_FAILED" },
          });
        }
      }

      return next();
    });
}

/** The caller proves it is a person, wherever captcha is configured. */
export const captchaMiddleware = (scope: string) => captcha(scope);

/**
 * As `captchaMiddleware`, for an operation Users and the Admin both call:
 * an Admin is signed in and runs the site, so they are not challenged.
 */
export const captchaUnlessAdmin = (scope: string) =>
  captcha(scope, { unlessAdmin: true });
