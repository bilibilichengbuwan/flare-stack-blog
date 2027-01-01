import { captchaGate, verifyCapToken } from "@/lib/captcha";

/**
 * Enforce the human check on an auth POST: a Cap token in
 * `X-Captcha-Token`, valid for a few submissions within its short
 * lifetime (see `verifyCapToken`). Returns null when the request may
 * proceed.
 */
export async function enforceCaptcha(
  env: Env,
  request: Request,
  scope: string,
): Promise<Response | null> {
  const gate = captchaGate(env);
  if (gate.mode === "off") return null;
  if (gate.mode === "misconfigured") {
    return Response.json(
      {
        code: "CAPTCHA_VERIFICATION_FAILED",
        message: "Captcha is not configured",
      },
      { status: 503 },
    );
  }

  const token = request.headers.get("X-Captcha-Token");
  if (!token) {
    return Response.json(
      { code: "CAPTCHA_MISSING_TOKEN", message: "Missing captcha token" },
      { status: 400 },
    );
  }
  if (!(await verifyCapToken(env, token, scope))) {
    return Response.json(
      {
        code: "CAPTCHA_VERIFICATION_FAILED",
        message: "Captcha verification failed",
      },
      { status: 403 },
    );
  }

  return null;
}
