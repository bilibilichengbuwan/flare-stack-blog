import { isDatacenterNetwork } from "@/lib/captcha";

/**
 * Whether the visitor's network looks like a datacenter / hosting /
 * proxy exit, from Cloudflare edge fields (`cf.asn`,
 * `cf.asOrganization`). Like the country, `request.cf` does not survive
 * the hop into the App entrypoint, so the entry handler stamps the
 * verdict into an internal header (overwriting any client-supplied
 * value) before forwarding. See `request-country.ts`.
 */
export const REQUEST_DATACENTER_HEADER = "x-request-datacenter";

interface EdgeCf {
  asn?: number;
  asOrganization?: string;
}

export function stampRequestNetwork(
  request: Request,
  edgeRequest: Request = request,
): Request {
  const cf = (edgeRequest as Request & { cf?: EdgeCf }).cf;
  const headers = new Headers(request.headers);
  if (cf && (cf.asn !== undefined || cf.asOrganization)) {
    headers.set(
      REQUEST_DATACENTER_HEADER,
      isDatacenterNetwork(cf.asn, cf.asOrganization) ? "1" : "0",
    );
  } else {
    headers.delete(REQUEST_DATACENTER_HEADER);
  }
  return new Request(request, { headers });
}

/**
 * Datacenter verdict for a request that reached a handler: the stamped
 * internal header first, then `cf` directly (direct entry, tests).
 * Unknown (local dev, no edge fields) counts as residential, so the
 * slider is only ever added on positive evidence.
 */
export function requestIsDatacenter(request: Request): boolean {
  const stamped = request.headers.get(REQUEST_DATACENTER_HEADER);
  if (stamped === "1") return true;
  if (stamped === "0") return false;
  const cf = (request as Request & { cf?: EdgeCf }).cf;
  if (!cf) return false;
  return isDatacenterNetwork(cf.asn, cf.asOrganization);
}

export function headersAreDatacenter(headers: Headers): boolean {
  return headers.get(REQUEST_DATACENTER_HEADER) === "1";
}
