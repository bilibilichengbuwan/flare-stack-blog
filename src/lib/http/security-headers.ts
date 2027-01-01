/**
 * The security headers every response from this Worker carries, whatever
 * route produced it. Applied in `src/server.ts` around the app handler (so
 * edge-cached copies carry them too) and to the probe 404.
 *
 * Hosted user sites live on other domains served by other Workers, so
 * nothing here reaches them.
 *
 * Clickjacking is enforced, not just reported: an enforcing
 * `Content-Security-Policy` carrying only `frame-ancestors`. A route that
 * already sets its own CSP (the OAuth authorize page pins
 * `frame-ancestors 'none'`, media pins a sandbox) keeps it; a CSP without
 * `frame-ancestors` gets one appended rather than replaced.
 *
 * The rest of the policy ships as `Content-Security-Policy-Report-Only`
 * first, fitted to what the site actually loads, so violations can be
 * reviewed before anything is enforced:
 * - TanStack Start hydrates from inline scripts and the theme inlines
 *   styles, hence `'unsafe-inline'` for both until nonce plumbing exists.
 * - Umami is proxied same-origin (`/stats.js`, beacons to `/api/send`).
 * - The Cap captcha widget, its WASM and its endpoints are same-origin.
 * - Post and Moment content embeds Bilibili / YouTube players, external
 *   images and direct-video files, hence `https:` for img/media.
 * - The API reference page loads Scalar from jsDelivr (admin-only, pinned
 *   with SRI in the OpenAPI document plugin).
 * - Adsterra ad units load their script and iframe from bauval.org.
 */

const HSTS = "max-age=86400";
const REFERRER_POLICY = "strict-origin-when-cross-origin";

// Pages that must never be framed at all, not even by this origin. The
// OAuth authorize page already pins this in its own CSP; naming it here
// keeps the guarantee if that header ever goes missing.
const NEVER_FRAMED_PATHS = new Set(["/oauth/authorize"]);

function frameAncestorsFor(pathname: string): string {
  const path =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  return NEVER_FRAMED_PATHS.has(path)
    ? "frame-ancestors 'none'"
    : "frame-ancestors 'self'";
}

function reportOnlyPolicy(pathname: string): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.jsdelivr.net https://bauval.org",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://bauval.org",
    "frame-src 'self' https://player.bilibili.com https://www.youtube-nocookie.com https://www.youtube.com https://bauval.org",
    "media-src 'self' blob: https:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    frameAncestorsFor(pathname),
  ].join("; ");
}

function isHtml(response: Response): boolean {
  return (response.headers.get("Content-Type") ?? "").includes("text/html");
}

export function applySecurityHeaders(
  request: Request,
  response: Response,
): Response {
  const url = new URL(request.url);
  const headers = new Headers(response.headers);

  // Browsers ignore HSTS over plain HTTP, and pinning it on a local dev
  // origin would be a nuisance; production is HTTPS-only. No
  // includeSubDomains/preload: subdomains host other services.
  if (url.protocol === "https:") {
    headers.set("Strict-Transport-Security", HSTS);
  }
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", REFERRER_POLICY);

  if (isHtml(response)) {
    const existing = headers.get("Content-Security-Policy");
    if (!existing) {
      headers.set("Content-Security-Policy", frameAncestorsFor(url.pathname));
    } else if (!/(^|;)\s*frame-ancestors\b/.test(existing)) {
      headers.set(
        "Content-Security-Policy",
        `${existing.replace(/;\s*$/, "")}; ${frameAncestorsFor(url.pathname)}`,
      );
    }
    if (!headers.has("Content-Security-Policy-Report-Only")) {
      headers.set(
        "Content-Security-Policy-Report-Only",
        reportOnlyPolicy(url.pathname),
      );
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
