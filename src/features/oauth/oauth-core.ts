/**
 * Pure OAuth constants and validation for the 欲蓝浏览器 client: one
 * public client, one exact redirect URI, PKCE S256, scopes `ai` and
 * `profile`. Kept free of server dependencies so it unit-tests in Node.
 */

export const OAUTH_CLIENT_ID = "yulan-browser";
export const OAUTH_APP_NAME = "欲蓝浏览器";
export const OAUTH_REDIRECT_URI = "yulanbrowser://oauth/callback";
export const ALLOWED_SCOPES = ["ai", "profile"] as const;
export type OAuthScope = (typeof ALLOWED_SCOPES)[number];

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

export function randomToken(prefix: string): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `${prefix}${base64Url(bytes)}`;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** RFC 7636 S256: BASE64URL(SHA256(verifier)) must equal the challenge. */
export async function verifyPkce(
  verifier: string,
  challenge: string,
): Promise<boolean> {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  const computed = base64Url(new Uint8Array(digest));
  if (computed.length !== challenge.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i++) {
    diff |= computed.charCodeAt(i) ^ challenge.charCodeAt(i);
  }
  return diff === 0;
}

/** Parses a scope string; null when empty or holding an unknown scope. */
export function parseScopes(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const scopes = raw.split(" ").filter(Boolean);
  if (scopes.length === 0) return null;
  const unique = [...new Set(scopes)];
  if (
    !unique.every((scope) =>
      (ALLOWED_SCOPES as readonly string[]).includes(scope),
    )
  ) {
    return null;
  }
  // Canonical order, so stored scopes compare equal however they arrived.
  return ALLOWED_SCOPES.filter((scope) => unique.includes(scope)).join(" ");
}

export interface AuthorizeParams {
  scope: string;
  state: string | null;
  codeChallenge: string;
}

/** Validates the authorize query; null means show the error page. */
export function parseAuthorizeParams(
  params: URLSearchParams,
): AuthorizeParams | null {
  if (params.get("response_type") !== "code") return null;
  if (params.get("client_id") !== OAUTH_CLIENT_ID) return null;
  if (params.get("redirect_uri") !== OAUTH_REDIRECT_URI) return null;
  if (params.get("code_challenge_method") !== "S256") return null;
  const codeChallenge = params.get("code_challenge");
  if (!codeChallenge || !/^[A-Za-z0-9\-_]{43,128}$/.test(codeChallenge)) {
    return null;
  }
  const scope = parseScopes(params.get("scope"));
  if (!scope) return null;
  return { scope, state: params.get("state"), codeChallenge };
}
