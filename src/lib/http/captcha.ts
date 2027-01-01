import { captchaGate, verifyCapToken, verifySlideToken } from "@/lib/captcha";
import { requestIsDatacenter } from "./request-network";

/**
 * Enforce the human check on an auth POST: a single-use Cap token in
 * `X-Captcha-Token`, plus — only when the visitor's network looks like
 * a datacenter / proxy exit — a single-use slider token in
 * `X-Slide-Token`. Returns null when the request may proceed.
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

  if (requestIsDatacenter(request)) {
    const slideToken = request.headers.get("X-Slide-Token");
    if (!slideToken || !(await verifySlideToken(env, slideToken, scope))) {
      return Response.json(
        {
          code: "CAPTCHA_VERIFICATION_FAILED",
          message: "Slider verification required",
          detail: "SLIDE_REQUIRED",
        },
        { status: 403 },
      );
    }
  }

  return null;
}
