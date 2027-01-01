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
  await env.KV.put(`cap:token:${scope ?? ""}:${tokenKey}`, "1", {
    expirationTtl: kvTtlSeconds(expiresMs),
  });
}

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
 * Verify and consume a Cap token (`id:secret` from /cap/redeem) for one
 * scope. Single-use: the stored key is deleted on first presentation.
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
  await env.KV.delete(key);
  return true;
}

/* ------------------------------------------------------------------ */
/* Datacenter-IP detection                                             */
/* ------------------------------------------------------------------ */

/**
 * Known hosting / cloud / CDN ASNs. Residential and mobile carriers are
 * deliberately absent; a visitor on a VPN or proxy exit in one of these
 * networks gets the extra slider, which is the point. False positives
 * (iCloud Private Relay egress, corporate cloud egress) only add the
 * slider, never a block.
 */
const DATACENTER_ASNS = new Set([
  13335, // Cloudflare
  16509,
  14618,
  8987, // Amazon AWS
  15169,
  396982, // Google Cloud
  8075,
  8068,
  8069, // Microsoft Azure
  14061, // DigitalOcean
  16276, // OVH
  24940, // Hetzner
  20473, // Vultr / Choopa
  63949,
  32934, // Linode / Akamai
  20940,
  12222,
  16625, // Akamai
  54113, // Fastly
  60068, // CDN77
  45102,
  37963,
  134963, // Alibaba Cloud
  45090,
  132203,
  133478, // Tencent Cloud
  55990,
  136907, // Huawei Cloud
  31898, // Oracle Cloud
  9009, // M247
  212238, // Datacamp
  53667, // FranTech / BuyVM
  36352, // ColoCrossing
  46562,
  46664, // Total Server Solutions / HostPapa
  47583, // Hostinger
  51167, // Contabo
  12876, // Scaleway
  202053, // UpCloud
  393406, // Kamatera
  55286,
  36351, // ServerMania / SoftLayer (IBM Cloud)
  21859, // Zenlayer
  198610, // Gcore
  200325, // BunnyCDN
  2635, // Automattic (hosting)
  46606, // Unified Layer (Bluehost)
  26496, // GoDaddy
  22612, // Namecheap
  199524, // G-Core Labs
  214789, // RackNerd
  62563, // Bandwagon / IT7
  135377, // UCLOUD
  38365, // Baidu Cloud
  138915, // Volcengine
  131429, // ByteDance cloud ranges
]);

const DATACENTER_ORG_KEYWORDS = [
  "hosting",
  "datacenter",
  "data center",
  "data-center",
  "cloud",
  "server",
  "vps",
  "digitalocean",
  "hetzner",
  "ovh",
  "vultr",
  "linode",
  "amazon",
  "google cloud",
  "microsoft azure",
  "alibaba",
  "tencent cloud",
  "oracle cloud",
  "m247",
  "datacamp",
  "leaseweb",
  "contabo",
  "scaleway",
  "upcloud",
  "kamatera",
  "hostinger",
  "godaddy",
  "bluehost",
  "namecheap",
  "gcore",
  "bunny",
  "cdn77",
  "fastly",
  "akamai",
  "cloudflare",
  "colocrossing",
  "frantech",
  "racknerd",
  "zenlayer",
  "ucloud",
  "volcengine",
  "huawei cloud",
  "baidu cloud",
];

/**
 * Whether an ASN / AS organization looks like a datacenter, hosting,
 * cloud, CDN or proxy-exit network rather than residential/mobile.
 * Pure function of the Cloudflare edge fields (`cf.asn`,
 * `cf.asOrganization`); no external lookup is made.
 */
export function isDatacenterNetwork(
  asn: number | null | undefined,
  asOrganization: string | null | undefined,
): boolean {
  if (typeof asn === "number" && DATACENTER_ASNS.has(asn)) return true;
  const org = (asOrganization ?? "").toLowerCase();
  if (!org) return false;
  return DATACENTER_ORG_KEYWORDS.some((keyword) => org.includes(keyword));
}

/* ------------------------------------------------------------------ */
/* Slider challenge (extra step for datacenter IPs)                    */
/* ------------------------------------------------------------------ */

const SLIDE_CHALLENGE_TTL_MS = 2 * 60 * 1000;
const SLIDE_TOKEN_TTL_MS = TOKEN_TTL_SECONDS * 1000;
/** Final thumb position must land within this fraction of the target. */
export const SLIDE_TOLERANCE = 0.045;

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function hmacHex(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(data),
  );
  return base64Url(new Uint8Array(signature));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

interface SlideChallengePayload {
  id: string;
  /** Target thumb position, 0..1 across the track. */
  target: number;
  scope: string;
  expires: number;
}

export async function issueSlideChallenge(
  secret: string,
  scope: string,
): Promise<{ challenge: string; target: number; expires: number }> {
  const payload: SlideChallengePayload = {
    id: crypto.randomUUID(),
    // Keep the target away from both ends so a resting thumb never passes.
    target:
      0.35 + (crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * 0.55,
    scope,
    expires: Date.now() + SLIDE_CHALLENGE_TTL_MS,
  };
  const encoded = base64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await hmacHex(secret, `slide-challenge:${encoded}`);
  return {
    challenge: `${encoded}.${signature}`,
    target: payload.target,
    expires: payload.expires,
  };
}

export interface SlideTrajectoryPoint {
  /** Thumb position 0..1. */
  x: number;
  /** Milliseconds since drag start. */
  t: number;
}

/**
 * Trajectory sanity: a real drag takes some time, moves through several
 * positions, and does not teleport straight to the target. This raises
 * the cost for scripted clients; it is not a proof of humanity on its
 * own (the Cap proof-of-work remains the main check).
 */
export function slideTrajectoryPlausible(
  points: Array<SlideTrajectoryPoint>,
): boolean {
  if (!Array.isArray(points) || points.length < 5) return false;
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return false;
  const duration = last.t - first.t;
  if (duration < 250 || duration > 30_000) return false;
  let previousT = -Infinity;
  let maxJump = 0;
  let directionChanges = 0;
  let previousDirection = 0;
  for (let i = 0; i < points.length; i++) {
    const point = points[i];
    if (
      !point ||
      typeof point.x !== "number" ||
      typeof point.t !== "number" ||
      point.x < -0.05 ||
      point.x > 1.05 ||
      point.t < previousT
    ) {
      return false;
    }
    previousT = point.t;
    if (i > 0) {
      const delta = point.x - (points[i - 1]?.x ?? point.x);
      maxJump = Math.max(maxJump, Math.abs(delta));
      const direction = Math.sign(delta);
      if (
        direction !== 0 &&
        previousDirection !== 0 &&
        direction !== previousDirection
      ) {
        directionChanges++;
      }
      if (direction !== 0) previousDirection = direction;
    }
  }
  // A single jump covering most of the track is a script setting the
  // final position, not a finger or mouse drag.
  if (maxJump > 0.45) return false;
  void directionChanges;
  return true;
}

export async function verifySlideSolution(
  env: Env,
  secret: string,
  input: {
    challenge: string;
    scope: string;
    finalX: number;
    points: Array<SlideTrajectoryPoint>;
  },
): Promise<string | null> {
  const [encoded, signature, ...rest] = input.challenge.split(".");
  if (!encoded || !signature || rest.length > 0) return null;
  const expected = await hmacHex(secret, `slide-challenge:${encoded}`);
  if (!timingSafeEqual(signature, expected)) return null;

  let payload: SlideChallengePayload;
  try {
    const json = atob(encoded.replaceAll("-", "+").replaceAll("_", "/"));
    payload = JSON.parse(json) as SlideChallengePayload;
  } catch {
    return null;
  }
  if (
    payload.scope !== input.scope ||
    typeof payload.expires !== "number" ||
    payload.expires < Date.now() ||
    typeof payload.target !== "number"
  ) {
    return null;
  }
  if (Math.abs(input.finalX - payload.target) > SLIDE_TOLERANCE) return null;
  if (!slideTrajectoryPlausible(input.points)) return null;

  // One attempt per challenge, pass or fail is decided above; consuming
  // here means a solved challenge cannot be replayed for another token.
  const usedKey = `cap:slide-used:${payload.id}`;
  if (await env.KV.get(usedKey)) return null;
  await env.KV.put(usedKey, "1", {
    expirationTtl: kvTtlSeconds(payload.expires),
  });

  const tokenId = crypto.randomUUID();
  const tokenSecret = base64Url(crypto.getRandomValues(new Uint8Array(24)));
  await env.KV.put(
    `cap:slide-token:${input.scope}:${tokenId}:${await sha256Hex(tokenSecret)}`,
    "1",
    { expirationTtl: kvTtlSeconds(Date.now() + SLIDE_TOKEN_TTL_MS) },
  );
  return `${tokenId}:${tokenSecret}`;
}

/** Verify and consume a slider token for one scope. Single-use. */
export async function verifySlideToken(
  env: Env,
  token: string,
  scope: string,
): Promise<boolean> {
  const [id, secret, ...rest] = token.split(":");
  if (!id || !secret || rest.length > 0) return false;
  const key = `cap:slide-token:${scope}:${id}:${await sha256Hex(secret)}`;
  const stored = await env.KV.get(key);
  if (!stored) return false;
  await env.KV.delete(key);
  return true;
}
