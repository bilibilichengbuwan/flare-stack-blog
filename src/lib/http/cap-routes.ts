import {
  CAPTCHA_SCOPES,
  captchaGate,
  consumeCapNonce,
  issueSlideChallenge,
  saveCapToken,
  verifySlideSolution,
  type SlideTrajectoryPoint,
} from "@/lib/captcha";
import { enforceIpRateLimit } from "./rate-limit";
import { requestIsDatacenter } from "./request-network";

/**
 * Same-origin Cap endpoints the widget talks to:
 * - POST /cap/challenge?action=<scope>[&wasm=0]
 * - POST /cap/redeem
 * - GET  /cap/risk?action=<scope>   (does this network need the slider?)
 * - POST /cap/slide/challenge       { action }
 * - POST /cap/slide/verify          { action, challenge, finalX, points }
 *
 * Protocol choice: format 2 with HashWX proof-of-work plus
 * instrumentation. capjs-core >= 0.1.27 ships a precompiled HashWX
 * module for workerd (the `workerd` export condition), so verification
 * no longer hits the `WebAssembly.compile` ban that affected 0.1.3;
 * `nodejs_compat` is already enabled in cloudflare.config.ts. Browsers
 * without WebAssembly (`?wasm=0`, sent by the widget) get SHA-256
 * proof-of-work with `noWasm` instrumentation instead.
 */

function scopeOf(value: string | null | undefined): string | null {
  return value && CAPTCHA_SCOPES.has(value) ? value : null;
}

function gateOrError(env: Env): { secret: string } | Response {
  const gate = captchaGate(env);
  if (gate.mode === "enforce") return { secret: gate.secret };
  if (gate.mode === "off") {
    return Response.json(
      { success: false, error: "captcha_disabled" },
      { status: 503 },
    );
  }
  return Response.json(
    { success: false, error: "captcha_misconfigured" },
    { status: 503 },
  );
}

async function rateLimited(
  request: Request,
  key: string,
): Promise<Response | null> {
  return enforceIpRateLimit(request, {
    capacity: 30,
    interval: "1m",
    key: `cap:${key}`,
  });
}

export async function handleCapChallenge(
  request: Request,
  env: Env,
): Promise<Response> {
  const url = new URL(request.url);
  const scope = scopeOf(url.searchParams.get("action"));
  if (!scope) {
    return Response.json({ error: "unknown_action" }, { status: 400 });
  }
  const limited = await rateLimited(request, "challenge");
  if (limited) return limited;
  const gate = gateOrError(env);
  if (gate instanceof Response) return gate;

  const options =
    url.searchParams.get("wasm") === "0"
      ? {
          scope,
          format: 2 as const,
          protocols: ["sha256-pow", "instrumentation"] as Array<
            "sha256-pow" | "instrumentation"
          >,
          instrumentation: { noWasm: true },
        }
      : { scope, instrumentation: true as const };
  try {
    const { generateChallenge } = await import("capjs-core");
    return Response.json(await generateChallenge(gate.secret, options), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "Cap challenge generation failed",
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return Response.json(
      {
        success: false,
        error: "challenge_failed",
        detail:
          error instanceof Error ? error.message.slice(0, 200) : "unknown",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function handleCapRedeem(
  request: Request,
  env: Env,
): Promise<Response> {
  const limited = await rateLimited(request, "redeem");
  if (limited) return limited;
  const gate = gateOrError(env);
  if (gate instanceof Response) return gate;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { success: false, reason: "invalid_body" },
      { status: 400 },
    );
  }

  let result;
  try {
    const { validateChallenge } = await import("capjs-core");
    result = await validateChallenge(
      gate.secret,
      body as Parameters<typeof validateChallenge>[1],
      {
        consumeNonce: (signature, ttlMs) =>
          consumeCapNonce(env, signature, ttlMs),
      },
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "Cap redeem failed",
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return Response.json(
      {
        success: false,
        error: "redeem_failed",
        detail:
          error instanceof Error ? error.message.slice(0, 200) : "unknown",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!result.success) {
    // Only the reason goes to the browser; the checks that caught the
    // visitor stay in the server log.
    console.warn(
      JSON.stringify({ message: "Cap solve failed", reason: result.reason }),
    );
    return Response.json(
      { success: false, reason: result.reason },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!result.scope || !CAPTCHA_SCOPES.has(result.scope)) {
    return Response.json(
      { success: false, reason: "unknown_scope" },
      { status: 403 },
    );
  }
  if (result.tokenKey) {
    await saveCapToken(env, result.scope, result.tokenKey, result.expires);
  }
  return Response.json(
    { success: true, token: result.token, expires: result.expires },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export function handleCapRisk(request: Request, env: Env): Response {
  const gate = captchaGate(env);
  return Response.json(
    {
      enabled: gate.mode === "enforce",
      slideRequired: gate.mode === "enforce" && requestIsDatacenter(request),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

async function readJson(
  request: Request,
): Promise<Record<string, unknown> | null> {
  try {
    const body = (await request.json()) as unknown;
    return body && typeof body === "object"
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function handleSlideChallenge(
  request: Request,
  env: Env,
): Promise<Response> {
  const limited = await rateLimited(request, "slide-challenge");
  if (limited) return limited;
  const gate = gateOrError(env);
  if (gate instanceof Response) return gate;
  const body = await readJson(request);
  const scope = scopeOf(typeof body?.action === "string" ? body.action : null);
  if (!scope) {
    return Response.json({ error: "unknown_action" }, { status: 400 });
  }
  const issued = await issueSlideChallenge(gate.secret, scope);
  return Response.json(issued, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function handleSlideVerify(
  request: Request,
  env: Env,
): Promise<Response> {
  const limited = await rateLimited(request, "slide-verify");
  if (limited) return limited;
  const gate = gateOrError(env);
  if (gate instanceof Response) return gate;
  const body = await readJson(request);
  const scope = scopeOf(typeof body?.action === "string" ? body.action : null);
  if (
    !scope ||
    typeof body?.challenge !== "string" ||
    typeof body?.finalX !== "number" ||
    !Array.isArray(body?.points)
  ) {
    return Response.json(
      { success: false, reason: "invalid_body" },
      { status: 400 },
    );
  }
  const token = await verifySlideSolution(env, gate.secret, {
    challenge: body.challenge,
    scope,
    finalX: body.finalX,
    points: body.points as Array<SlideTrajectoryPoint>,
  });
  if (!token) {
    return Response.json(
      { success: false, reason: "slide_failed" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(
    { success: true, token },
    { headers: { "Cache-Control": "no-store" } },
  );
}
