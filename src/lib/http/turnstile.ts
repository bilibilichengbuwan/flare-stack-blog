import { serverEnv } from "@/lib/env/server.env";
import { turnstileGate, verifyTurnstileToken } from "@/lib/turnstile";

export async function enforceTurnstile(
  env: Env,
  request: Request,
): Promise<Response | null> {
  const gate = turnstileGate(env);
  if (gate.mode === "off") return null;
  if (gate.mode === "misconfigured") {
    // Fail closed, but answer with the code the sign-in form already
    // knows how to show; the cause is in the server log.
    return Response.json(
      {
        code: "TURNSTILE_VERIFICATION_FAILED",
        message: "Turnstile is not configured",
      },
      { status: 503 },
    );
  }

  const token = request.headers.get("X-Turnstile-Token");
  if (!token) {
    return Response.json(
      {
        code: "TURNSTILE_MISSING_TOKEN",
        message: "Missing Turnstile token",
      },
      { status: 400 },
    );
  }

  const result = await verifyTurnstileToken({
    secretKey: gate.secretKey,
    token,
    remoteIp: request.headers.get("cf-connecting-ip"),
    expectedHostnames: [new URL(request.url).hostname, serverEnv(env).DOMAIN],
  });
  if (result.success) return null;

  return Response.json(
    {
      code: "TURNSTILE_VERIFICATION_FAILED",
      message: "Turnstile verification failed",
    },
    { status: 403 },
  );
}
