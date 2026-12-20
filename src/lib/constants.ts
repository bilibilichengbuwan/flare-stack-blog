export const ADMIN_ITEMS_PER_PAGE = 12;

/** The last page number an address or an API input may name. */
export const MAX_PAGE_NUMBER = 1_000_000;

/** The longest search text the Admin's lists and their API inputs take. */
export const SEARCH_TEXT_MAX_LENGTH = 200;

export const CACHE_CONTROL = {
  public: {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
  },
  // Public HTML and site documents. Content changes purge by Cache-Tag, but
  // a deploy does not: it replaces the hashed CSS/JS the HTML points at, so
  // long-lived stale HTML renders unstyled. Keep the edge copy short (5 min
  // fresh, 1 h stale-while-revalidate); hashed assets stay immutable.
  html: {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
  },
  swr: {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": "public, s-maxage=1, stale-while-revalidate=604800",
  },
  // Media keeps its address when its file is replaced, so browsers revalidate
  // every time; the edge keeps a copy until the replace purges it by Cache-Tag.
  media: {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": "public, max-age=31536000",
  },
  immutable: {
    "Cache-Control": "public, max-age=31536000, immutable",
    "CDN-Cache-Control": "public, max-age=31536000, immutable",
  },
  forbidden: {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": "public, s-maxage=3600",
  },
  notFound: {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": "public, s-maxage=10",
  },
  serverError: {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": "public, s-maxage=10",
  },
  private: {
    "Cache-Control": "private, no-store, no-cache, must-revalidate",
    "CDN-Cache-Control": "private, no-store",
  },
} as const;
