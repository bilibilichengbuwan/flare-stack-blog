/**
 * Friend-link URLs are rendered as `href`/`src` on public pages, so only
 * http(s) may pass: a stored `javascript:` (or `data:`, `vbscript:`…) URL
 * would run in the blog's origin for whoever clicks the card. The input
 * schemas refuse such URLs on create and update; the render side checks
 * again so a row stored before the rule (or written around the API) is
 * shown without a live link instead of executing.
 */
export function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** The URL when it is http(s), else undefined: render no link/image for it. */
export function safeHttpUrl(
  value: string | null | undefined,
): string | undefined {
  return value && isHttpUrl(value) ? value : undefined;
}
