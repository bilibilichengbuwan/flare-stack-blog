import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { enforceIpRateLimit } from "./rate-limit";
import { enforceCaptcha } from "./captcha";
import { checkIpBan, recordIpSignal } from "@/features/risk/risk.server";

// Sending a Sign-in Code or a reset link emails anyone, and a password
// guess is the cheapest attack there is, so all three need a human.
const CAPTCHA_PROTECTED_PATHS = new Map([
  ["/api/auth/email-otp/send-verification-otp", "login"],
  ["/api/auth/sign-in/email", "login"],
  ["/api/auth/request-password-reset", "forgot-password"],
]);

// Entering a code or a reset token gets the same per-IP budget as sending
// one, but no captcha: the human check already happened when it was sent,
// and the token itself is the secret being presented.
const HOURLY_LIMITED_PATHS = new Set([
  ...CAPTCHA_PROTECTED_PATHS.keys(),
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
    // 风控：IP 已被自动封禁的，登录相关写接口直接拒绝。
    const banned = await checkIpBan(request, env);
    if (banned) return banned;
    // The legacy sign-in page cannot run the captcha widget; its handler verifies
    // its own captcha first and only then passes this internal flag. It is
    // never read from the request, so visitors cannot set it themselves.
    if (
      CAPTCHA_PROTECTED_PATHS.has(pathname) &&
      !(
        options.legacyCaptchaVerified &&
        pathname === "/api/auth/email-otp/send-verification-otp"
      )
    ) {
      const captchaResponse = await enforceCaptcha(
        env,
        request,
        CAPTCHA_PROTECTED_PATHS.get(pathname) ?? "login",
      );
      if (captchaResponse) {
        await recordIpSignal(env, request, "captcha-failure");
        return captchaResponse;
      }
    }

    if (HOURLY_LIMITED_PATHS.has(pathname)) {
      const minuteLimit = await enforceIpRateLimit(request, {
        capacity: 5,
        interval: "1m",
        key: `auth:${pathname}:1m`,
      });
      if (minuteLimit) {
        await recordIpSignal(env, request, "rate-limit-hit");
        return minuteLimit;
      }

      const hourlyLimit = await enforceIpRateLimit(request, {
        // Password sign-in is a daily path, not a mail send; a shared
        // address (a school, an office) gets more room, while the
        // per-email budget in the auth hook still caps guesses at one
        // account.
        capacity: pathname === "/api/auth/sign-in/email" ? 30 : 10,
        interval: "1h",
        key: `auth:${pathname}:1h`,
      });
      if (hourlyLimit) {
        await recordIpSignal(env, request, "rate-limit-hit");
        return hourlyLimit;
      }
    } else {
      const minuteLimit = await enforceIpRateLimit(request, {
        capacity: 5,
        interval: "1m",
        key: `auth:${pathname}:1m`,
      });
      if (minuteLimit) {
        await recordIpSignal(env, request, "rate-limit-hit");
        return minuteLimit;
      }
    }
  }

  const db = getDb(env);
  const auth = getAuth({ db, env });
  const response = await auth.handler(request);
  // 风控：密码/验证码登录失败计数，1 小时 20 次自动封 IP。
  if (
    request.method === "POST" &&
    (pathname === "/api/auth/sign-in/email" ||
      pathname === "/api/auth/sign-in/email-otp") &&
    (response.status === 401 || response.status === 400)
  ) {
    await recordIpSignal(env, request, "login-failure");
  }
  return response;
}
