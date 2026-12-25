import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { enforceIpRateLimit } from "./rate-limit";
import { enforceTurnstile } from "./turnstile";

// Sending a Sign-in Code or a reset link emails anyone, and a password
// guess is the cheapest attack there is, so all three need a human.
const TURNSTILE_PROTECTED_PATHS = new Set([
  "/api/auth/email-otp/send-verification-otp",
  "/api/auth/sign-in/email",
  "/api/auth/request-password-reset",
]);

// Entering a code or a reset token gets the same per-IP budget as sending
// one, but no Turnstile: the human check already happened when it was sent,
// and the token itself is the secret being presented.
const HOURLY_LIMITED_PATHS = new Set([
  ...TURNSTILE_PROTECTED_PATHS,
  "/api/auth/sign-in/email-otp",
  "/api/auth/reset-password",
]);

export async function handleAuthRequest(
  request: Request,
  env: Env,
  options: { legacyCaptchaVerified?: boolean } = {},
): Promise<Response> {
  const pathname = new URL(request.url).pathname;

  if (request.method === "POST") {
    // The legacy sign-in page cannot run Turnstile; its handler verifies
    // its own captcha first and only then passes this internal flag. It is
    // never read from the request, so visitors cannot set it themselves.
    if (
      TURNSTILE_PROTECTED_PATHS.has(pathname) &&
      !(
        options.legacyCaptchaVerified &&
        pathname === "/api/auth/email-otp/send-verification-otp"
      )
    ) {
      const turnstileResponse = await enforceTurnstile(env, request);
      if (turnstileResponse) return turnstileResponse;
    }

    if (HOURLY_LIMITED_PATHS.has(pathname)) {
      const minuteLimit = await enforceIpRateLimit(request, {
        capacity: 5,
        interval: "1m",
        key: `auth:${pathname}:1m`,
      });
      if (minuteLimit) return minuteLimit;

      const hourlyLimit = await enforceIpRateLimit(request, {
        // Password sign-in is a daily path, not a mail send; a shared
        // address (a school, an office) gets more room, while the
        // per-email budget in the auth hook still caps guesses at one
        // account.
        capacity: pathname === "/api/auth/sign-in/email" ? 30 : 10,
        interval: "1h",
        key: `auth:${pathname}:1h`,
      });
      if (hourlyLimit) return hourlyLimit;
    } else {
      const minuteLimit = await enforceIpRateLimit(request, {
        capacity: 5,
        interval: "1m",
        key: `auth:${pathname}:1m`,
      });
      if (minuteLimit) return minuteLimit;
    }
  }

  const db = getDb(env);
  const auth = getAuth({ db, env });
  return auth.handler(request);
}
