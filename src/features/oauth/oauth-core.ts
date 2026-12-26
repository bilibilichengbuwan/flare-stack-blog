/**
 * Pure OAuth constants and validation. Applications are registered rows
 * (oauth_app) the admin manages; this module holds the scope registry
 * every app picks from and the pure request validation. Kept free of
 * server dependencies so it unit-tests in Node.
 */

/** The seeded first-party app; also the fallback display name. */
export const OAUTH_CLIENT_ID = "yulan-browser";
export const OAUTH_APP_NAME = "欲蓝浏览器";
export const OAUTH_REDIRECT_URI = "yulanbrowser://oauth/callback";

/** Every scope an app may request, with consent-page copy. */
export const OAUTH_SCOPES = {
  ai: {
    title: "使用 AI 额度",
    desc: "使用 AI 时消耗这个账号的 AI 额度，和在博客网站上共用同一份额度。",
  },
  profile: {
    title: "昵称和头像",
    desc: "读取这个账号的昵称和头像，用于显示登录状态。不包含邮箱。",
  },
  ssl: {
    title: "我的证书列表",
    desc: "只读查看这个账号的免费 SSL 证书列表（域名、状态、到期时间）。不能申请、下载或删除证书。",
  },
} as const;
export const ALLOWED_SCOPES = Object.keys(OAUTH_SCOPES) as Array<
  keyof typeof OAUTH_SCOPES
>;
export type OAuthScope = keyof typeof OAUTH_SCOPES;

/** A registered application, as validation needs it. */
export interface OAuthAppConfig {
  clientId: string;
  name: string;
  iconUrl: string | null;
  redirectUris: Array<string>;
  scopes: string;
  isPublic: boolean;
  status: "pending" | "approved" | "rejected";
  disabled: boolean;
}

export function appUsable(app: OAuthAppConfig): boolean {
  return app.status === "approved" && !app.disabled;
}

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

/**
 * Schemes that must never receive an authorization code: script /
 * document / browser-internal schemes turn the redirect into XSS or
 * local-file access, and network/system schemes hand the code to
 * whatever handler claims them.
 */
const DANGEROUS_REDIRECT_SCHEMES = new Set([
  "javascript",
  "data",
  "vbscript",
  "file",
  "blob",
  "about",
  "chrome",
  "chrome-extension",
  "moz-extension",
  "view-source",
  "ws",
  "wss",
  "ftp",
  "intent",
  "market",
  "tel",
  "sms",
  "mailto",
  "ssh",
  "git",
]);

/**
 * A redirect URI an app may register (and the authorize endpoint
 * will honour): https anywhere, http only on loopback, or a custom
 * app scheme of at least 3 chars. Dangerous schemes and lookalikes
 * of http/https (httpsx, http-foo, …) are refused, as are embedded
 * credentials, fragments, whitespace/control characters and
 * backslashes (parser-differential tricks).
 */
export function validateRedirectUri(uri: string): boolean {
  if (!uri || uri.length > 2048) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\s\\\u0000-\u001f\u007f]/.test(uri)) return false;
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return false;
  }
  if (parsed.hash || parsed.username || parsed.password) return false;
  const scheme = parsed.protocol.slice(0, -1).toLowerCase();
  if (DANGEROUS_REDIRECT_SCHEMES.has(scheme)) return false;
  if (scheme === "https") return !!parsed.hostname;
  if (scheme === "http") {
    return ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  }
  // Custom app scheme (e.g. yulanbrowser://oauth/callback).
  if (!/^[a-z][a-z0-9+.-]{2,}$/.test(scheme)) return false;
  if (scheme.startsWith("http")) return false; // http lookalike
  return uri.slice(scheme.length + 1).length > 0;
}

export interface AuthorizeParams {
  clientId: string;
  redirectUri: string;
  scope: string;
  state: string | null;
  codeChallenge: string;
}

/**
 * Validates the authorize query against a registered app: exact
 * redirect URI from the app's list, scopes within the app's allowance,
 * PKCE S256 always. Null means show the error page.
 */
export function parseAuthorizeParams(
  params: URLSearchParams,
  app: OAuthAppConfig,
): AuthorizeParams | null {
  if (params.get("response_type") !== "code") return null;
  if (params.get("client_id") !== app.clientId) return null;
  const redirectUri = params.get("redirect_uri");
  if (!redirectUri || !app.redirectUris.includes(redirectUri)) return null;
  // Re-check at authorize time too: rows registered before the
  // scheme rules existed must not keep a dangerous redirect alive.
  if (!validateRedirectUri(redirectUri)) return null;
  if (params.get("code_challenge_method") !== "S256") return null;
  const codeChallenge = params.get("code_challenge");
  if (!codeChallenge || !/^[A-Za-z0-9\-_]{43,128}$/.test(codeChallenge)) {
    return null;
  }
  const scope = parseScopes(params.get("scope"));
  if (!scope) return null;
  const allowed = app.scopes.split(" ").filter(Boolean);
  if (!scope.split(" ").every((s) => allowed.includes(s))) return null;
  return {
    clientId: app.clientId,
    redirectUri,
    scope,
    state: params.get("state"),
    codeChallenge,
  };
}
