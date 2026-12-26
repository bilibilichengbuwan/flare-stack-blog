import type { PageKind } from "../theme-shell";

/** Pages inside the public site that show only their own content. */
const FOCUSED_PATHS = new Set(["/submit-friend-link", "/profile"]);

/** A Post's page, `/post/$slug`; any other address under it is not found. */
const POST_PATH_PREFIX = "/post/";

/**
 * A route error or not found makes any page focused, the home page and a
 * missing Post included. Sign-in pages are the routes under `/_auth`.
 */
export function resolvePageKind({
  pathname,
  isAuthRoute,
  hasRouteError,
}: {
  pathname: string;
  isAuthRoute: boolean;
  hasRouteError: boolean;
}): PageKind {
  if (hasRouteError || isAuthRoute || FOCUSED_PATHS.has(pathname)) {
    return "focused";
  }
  // The portal front page shows only its own content; the blog section
  // at /blog keeps the old home layout (hero, ticker, cards).
  if (pathname === "/") return "focused";
  if (pathname === "/blog") return "home";
  return pathname.startsWith(POST_PATH_PREFIX) ? "post" : "inner";
}
