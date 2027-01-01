import { isNotInProduction, serverEnv } from "@/lib/env/server.env";

/**
 * Human check, self-hosted: Cap (capjs-core, Apache-2.0) runs inside this
 * Worker; the widget talks to same-origin `/cap/challenge` + `/cap/redeem`
 * (see `src/routes/cap.*`). No third-party verification node is contacted,
 * so mainland visitors no longer depend on an overseas siteverify call.
 *
 * Gate semantics:
 * - `enforce`: CAP_SECRET configured (>= 16 bytes); tokens are verified.
 * - `off`: no secret outside production, or `CAP_ENFORCE=off` (emergency
 *   switch if the widget breaks and sign-in must not stay locked; logged).
 * - `misconfigured`: production (or `CAP_ENFORCE=on`) without a usable
 *   secret. Callers fail closed.
 *
 * Rollout where CAP_SECRET does not exist yet, so sign-in never locks:
 * (1) set `CAP_ENFORCE=off`; (2) deploy this code; (3) set the
 * `CAP_SECRET` Worker secret (32+ random bytes); (4) remove
 * `CAP_ENFORCE` and sign in once to prove it. Never deploy to production
 * with neither the secret nor the `off` switch (it fails closed).
 */
export type CaptchaGate =
  | { mode: "enforce"; secret: string }
  | { mode: "off" }
  | { mode: "misconfigured" };

let loggedGateProblem = false;

function logGateProblem(message: string) {
  if (loggedGateProblem) return;
  loggedGateProblem = true;
  console.error(JSON.stringify({ message }));
}

export function captchaGate(env: Env): CaptchaGate {
  const raw = (env as unknown as Record<string, unknown>).CAP_ENFORCE;
  const enforce = (typeof raw === "string" ? raw : "").trim().toLowerCase();
  if (enforce === "off" || enforce === "0" || enforce === "false") {
    logGateProblem(
      "Captcha enforcement disabled by CAP_ENFORCE=off; human check is not running",
    );
    return { mode: "off" };
  }

  const secret = serverEnv(env).CAP_SECRET;
  if (secret && new TextEncoder().encode(secret).length >= 16) {
    return { mode: "enforce", secret };
  }
  if (secret) {
    logGateProblem("CAP_SECRET is shorter than 16 bytes; failing closed");
    return { mode: "misconfigured" };
  }

  const required =
    enforce === "on" ||
    enforce === "1" ||
    enforce === "true" ||
    !isNotInProduction(env);
  if (required) {
    logGateProblem(
      "CAP_SECRET is not configured in production; failing closed",
    );
    return { mode: "misconfigured" };
  }
  return { mode: "off" };
}

/** Scopes a Cap token can be minted for; one per protected form. */
export const CAPTCHA_SCOPES = new Set([
  "login",
  "forgot-password",
  "comment",
  "friend-link",
]);

const TOKEN_TTL_SECONDS = 20 * 60;

function kvTtlSeconds(expiresMs: number): number {
  // KV requires expirationTtl >= 60.
  return Math.max(60, Math.ceil((expiresMs - Date.now()) / 1000));
}

/**
 * One-time stores in KV. KV has no atomic set-if-missing, so two requests
 * racing with the same token could both pass; the window is the KV
 * propagation delay and the token still needed a solved Cap challenge, so
 * this is accepted over adding a D1 migration for captcha state.
 */
export async function consumeCapNonce(
  env: Env,
  signature: string,
  ttlMs: number,
): Promise<boolean> {
  const key = `cap:nonce:${signature}`;
  if (await env.KV.get(key)) return false;
  await env.KV.put(key, "1", {
    expirationTtl: kvTtlSeconds(Date.now() + ttlMs),
  });
  return true;
}

export async function saveCapToken(
  env: Env,
  scope: string | null,
  tokenKey: string,
  expiresMs: number,
): Promise<void> {
  await env.KV.put(
    `cap:token:${scope ?? ""}:${tokenKey}`,
    JSON.stringify({ uses: 0, expires: expiresMs }),
    { expirationTtl: kvTtlSeconds(expiresMs) },
  );
}

/**
 * How many submissions one solved token may cover. A single-use token
 * forced a fresh solve after every wrong password, resent sign-in code
 * or corrected form — the visitor had already proved themselves. A
 * small cap keeps that proof from becoming an open-ended pass: after
 * this many presentations (or the token lifetime) a new solve is due.
 */
export const CAP_TOKEN_MAX_USES = 5;

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Verify a Cap token (`id:secret` from /cap/redeem) for one scope.
 * The token stays usable for up to `CAP_TOKEN_MAX_USES` submissions
 * within its lifetime, so one solve covers the submit, a correction
 * and a resend; the stored key is deleted once the cap is reached.
 */
export async function verifyCapToken(
  env: Env,
  token: string,
  scope: string,
): Promise<boolean> {
  const [id, secret, ...rest] = token.split(":");
  if (!id || !secret || rest.length > 0) return false;
  const key = `cap:token:${scope}:${id}:${await sha256Hex(secret)}`;
  const stored = await env.KV.get(key);
  if (!stored) return false;
  let uses = 0;
  let expires = Date.now() + TOKEN_TTL_SECONDS * 1000;
  try {
    const parsed = JSON.parse(stored) as { uses?: unknown; expires?: unknown };
    if (typeof parsed.uses === "number") uses = parsed.uses;
    if (typeof parsed.expires === "number") expires = parsed.expires;
  } catch {
    // Tokens minted before use-counting stored "1"; treat as unused.
  }
  if (expires < Date.now() || uses >= CAP_TOKEN_MAX_USES) {
    await env.KV.delete(key);
    return false;
  }
  if (uses + 1 >= CAP_TOKEN_MAX_USES) {
    await env.KV.delete(key);
  } else {
    await env.KV.put(key, JSON.stringify({ uses: uses + 1, expires }), {
      expirationTtl: kvTtlSeconds(expires),
    });
  }
  return true;
}
