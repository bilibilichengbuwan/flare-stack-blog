/**
 * Buyer/visitor country from Cloudflare request geography.
 *
 * The default fetch handler forwards every request to the cached `App`
 * entrypoint (`ctx.exports.App().fetch(...)`). That hop builds a new
 * request inside `App`, and the original request's `cf` object — the
 * only place `cf.country` lives — does not survive it, so handlers
 * downstream saw no country at all and mainland-China visitors were
 * never region-blocked on /pricing. The entry handler therefore
 * stamps the country into an internal header (overwriting any
 * client-supplied value) before forwarding; headers do survive.
 */
export const REQUEST_COUNTRY_HEADER = "x-request-country";

function normalizeCountry(value: string | null | undefined): string | null {
  if (!value) return null;
  const country = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(country) ? country : null;
}

/**
 * Copy of `request` carrying the edge country in the internal header.
 * Always overwrites/deletes the header, so a client cannot spoof it:
 * the only writer is the entry handler reading `request.cf`.
 */
export function stampRequestCountry(
  request: Request,
  edgeRequest: Request = request,
): Request {
  const cf = (edgeRequest as Request & { cf?: { country?: string } }).cf;
  const country = normalizeCountry(cf?.country);
  const headers = new Headers(request.headers);
  if (country) headers.set(REQUEST_COUNTRY_HEADER, country);
  else headers.delete(REQUEST_COUNTRY_HEADER);
  return new Request(request, { headers });
}

/**
 * Country for a request that reached a handler: the stamped internal
 * header first, then `cf.country` (direct entry, tests), then the
 * `CF-IPCountry` header Cloudflare sets when IP Geolocation is on
 * (it overwrites any client value at the edge).
 */
export function requestCountry(request: Request): string | null {
  const stamped = normalizeCountry(request.headers.get(REQUEST_COUNTRY_HEADER));
  if (stamped) return stamped;
  const cf = (request as Request & { cf?: { country?: string } }).cf;
  return (
    normalizeCountry(cf?.country) ??
    normalizeCountry(request.headers.get("cf-ipcountry"))
  );
}
