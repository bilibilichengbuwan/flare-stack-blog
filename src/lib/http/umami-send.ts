/**
 * The request the `/api/send` proxy forwards to Umami, or the refusal.
 *
 * This is a public endpoint, so it is not an open relay into the Umami
 * instance: only POST, a capped body, and the event must name this site's
 * configured website id. The visitor's credentials never leave the site:
 * `cookie` and `authorization` are stripped, as are client-supplied
 * forwarding headers (`x-forwarded-for` and friends) that could otherwise
 * spoof the visitor IP Umami derives the location from.
 *
 * The body is forwarded byte for byte. Umami reads the visitor's IP from the
 * `cf-connecting-ip` header and the location from the `cf-ipcountry` /
 * `cf-region-code` / `cf-ipcity` headers, all of which Cloudflare sets on the
 * inbound request and the proxy passes through.
 *
 * Do not put the IP into the event payload: with `payload.ip` set, Umami
 * skips the provider headers and does a MaxMind database lookup instead, but
 * the Vercel build skips the geo setup (`build-geo.js` exits early on
 * Vercel), so the database file is absent, the lookup throws, and every
 * collected event answers 500. A client-supplied `payload.ip` is refused
 * for the same reason (and because it would spoof the location where a
 * GeoIP database does exist); the tracker never sends one.
 */

/** A pageview event is a few hundred bytes; 16 KiB leaves ample headroom. */
export const UMAMI_SEND_MAX_BODY_BYTES = 16 * 1024;

const STRIPPED_HEADERS = [
  "cookie",
  "authorization",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-real-ip",
  "true-client-ip",
  "forwarded",
  "content-length",
];

export async function umamiSendRequest(
  request: Request,
  sendUrl: string,
  websiteId: string,
): Promise<Request | Response> {
  if (request.method !== "POST") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "POST" },
    });
  }

  const body = await readBodyCapped(request, UMAMI_SEND_MAX_BODY_BYTES);
  if (body === null) {
    return new Response("Payload Too Large", { status: 413 });
  }

  let event: unknown;
  try {
    event = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return new Response("Bad Request", { status: 400 });
  }
  const payload =
    event !== null && typeof event === "object"
      ? (event as { payload?: unknown }).payload
      : null;
  if (payload === null || typeof payload !== "object") {
    return new Response("Bad Request", { status: 400 });
  }
  if ((payload as { website?: unknown }).website !== websiteId) {
    return new Response("Bad Request", { status: 400 });
  }
  if ("ip" in payload) {
    return new Response("Bad Request", { status: 400 });
  }

  const headers = new Headers(request.headers);
  for (const name of STRIPPED_HEADERS) headers.delete(name);

  return new Request(sendUrl, {
    method: "POST",
    headers,
    body: body.buffer.slice(
      body.byteOffset,
      body.byteOffset + body.byteLength,
    ) as ArrayBuffer,
  });
}

/** The request body, or null once it grows past `maxBytes`. */
async function readBodyCapped(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!request.body) return new Uint8Array();

  const reader = request.body.getReader();
  const chunks: Array<Uint8Array> = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
