import { isNotInProduction, serverEnv } from "@/lib/env/server.env";

const TURNSTILE_VERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export interface TurnstileResult {
  success: boolean;
  "error-codes"?: Array<string>;
  challenge_ts?: string;
  hostname?: string;
  action?: string;
}

/**
 * Whether Turnstile guards a request, decided from configuration alone:
 *
 * - `enforce`: a secret is configured; tokens are verified.
 * - `off`: no secret outside production (dev/test), or an operator set
 *   `TURNSTILE_ENFORCE=off` — the emergency switch if the widget breaks
 *   and sign-in must not stay locked. Setting it is a deliberate act and
 *   is logged.
 * - `misconfigured`: production (or `TURNSTILE_ENFORCE=on`) without a
 *   secret. Callers fail closed: a missing secret must never silently
 *   drop the human check.
 *
 * Rollout where no secret exists yet, in this order so sign-in never
 * locks: (1) ship a build whose bundle carries the sitekey and see the
 * widget render; (2) set `TURNSTILE_ENFORCE=off`; (3) deploy this code
 * (gate `off`, sign-in unaffected); (4) set `TURNSTILE_SECRET_KEY`;
 * (5) remove `TURNSTILE_ENFORCE` — the gate turns `enforce` — and sign
 * in once to prove it. Never set the secret before the sitekey build is
 * live (old code would demand tokens the page cannot mint), and never
 * deploy this code to production without either the secret or the
 * `off` switch (it would fail closed). Where the secret and sitekey
 * are already live, deploy directly and touch neither.
 *
 * `TURNSTILE_ENFORCE` is read from the raw env until the env schema grows
 * the field; unknown keys are stripped by the schema parser.
 */
export type TurnstileGate =
  | { mode: "enforce"; secretKey: string }
  | { mode: "off" }
  | { mode: "misconfigured" };

let loggedGateProblem = false;

function logGateProblem(message: string) {
  if (loggedGateProblem) return;
  loggedGateProblem = true;
  console.error(JSON.stringify({ message }));
}

export function turnstileGate(env: Env): TurnstileGate {
  const rawEnforce = (env as unknown as Record<string, unknown>)
    .TURNSTILE_ENFORCE;
  const enforce = (typeof rawEnforce === "string" ? rawEnforce : "")
    .trim()
    .toLowerCase();
  if (enforce === "off" || enforce === "0" || enforce === "false") {
    logGateProblem(
      "Turnstile enforcement disabled by TURNSTILE_ENFORCE=off; human check is not running",
    );
    return { mode: "off" };
  }

  const secretKey = serverEnv(env).TURNSTILE_SECRET_KEY;
  if (secretKey) return { mode: "enforce", secretKey };

  const required =
    enforce === "on" ||
    enforce === "1" ||
    enforce === "true" ||
    !isNotInProduction(env);
  if (required) {
    logGateProblem(
      "TURNSTILE_SECRET_KEY is not configured in production; failing closed",
    );
    return { mode: "misconfigured" };
  }
  return { mode: "off" };
}

export async function verifyTurnstileToken({
  secretKey,
  token,
  remoteIp,
  expectedHostnames,
}: {
  secretKey: string;
  token: string;
  remoteIp?: string | null;
  /**
   * Hostnames the widget may have been rendered on (the request host and
   * the configured DOMAIN). A token minted for another site that shares
   * the secret must not pass here. Empty/omitted skips the check.
   */
  expectedHostnames?: Array<string | undefined>;
}): Promise<TurnstileResult> {
  let result: TurnstileResult;
  try {
    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: secretKey,
        response: token,
        ...(remoteIp ? { remoteip: remoteIp } : {}),
      }),
    });
    result = (await res.json()) as TurnstileResult;
  } catch {
    // A siteverify outage or a malformed answer fails closed, like a
    // rejected token, instead of surfacing as a 500.
    return { success: false, "error-codes": ["siteverify-unreachable"] };
  }

  if (!result.success) return result;

  const expected = (expectedHostnames ?? [])
    .filter((hostname): hostname is string => Boolean(hostname))
    .map((hostname) => hostname.toLowerCase());
  if (
    expected.length > 0 &&
    (!result.hostname || !expected.includes(result.hostname.toLowerCase()))
  ) {
    return {
      ...result,
      success: false,
      "error-codes": [...(result["error-codes"] ?? []), "hostname-mismatch"],
    };
  }
  return result;
}
