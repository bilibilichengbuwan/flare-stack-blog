import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { hostingMeta } from "@/lib/db/schema/hosting.table";
import { serverEnv } from "@/lib/env/server.env";

/**
 * Public status probe for the free-hosting Europe server
 * (/hosting/status). The Worker calls the origin's token-guarded
 * health action through its registered tunnel and reports only
 * online/offline plus a coarse speed tier. No IP, hostname, port,
 * tunnel URL or error detail ever leaves this module.
 */

export type SpeedTier = "fast" | "normal" | "slow";

export interface HostingStatus {
  online: boolean;
  speed: SpeedTier | null;
  checkedAt: number;
}

export function speedTier(ms: number): SpeedTier {
  if (ms < 800) return "fast";
  if (ms < 2_500) return "normal";
  return "slow";
}

type FetchFn = typeof fetch;

/** Probe the origin health action; any failure reads as offline. */
export async function probeOrigin(
  base: string | null,
  token: string | undefined,
  fetchFn: FetchFn = fetch,
  now: () => number = Date.now,
): Promise<HostingStatus> {
  const started = now();
  if (!base || !token) {
    return { online: false, speed: null, checkedAt: started };
  }
  try {
    const res = await fetchFn(`${base}/__admin/health`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: "{}",
      signal: AbortSignal.timeout(5_000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: unknown;
    };
    const online = res.ok && data.ok === true;
    return {
      online,
      speed: online ? speedTier(now() - started) : null,
      checkedAt: now(),
    };
  } catch {
    return { online: false, speed: null, checkedAt: now() };
  }
}

const CACHE_MS = 30_000;
let cache: { at: number; status: HostingStatus } | null = null;

export async function handleHostingStatus(env: Env): Promise<Response> {
  if (cache && Date.now() - cache.at < CACHE_MS) {
    return statusResponse(cache.status);
  }
  let base: string | null = null;
  try {
    const db = getDb(env);
    const row = await db.query.hostingMeta.findFirst({
      where: eq(hostingMeta.key, "tunnel_url"),
    });
    base = row?.value ?? null;
  } catch {
    base = null;
  }
  const status = await probeOrigin(base, serverEnv(env).AI_STORE_TOKEN);
  cache = { at: Date.now(), status };
  return statusResponse(status);
}

function statusResponse(status: HostingStatus): Response {
  return new Response(JSON.stringify(status), {
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=30",
    },
  });
}
