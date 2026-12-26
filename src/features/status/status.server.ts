import { eq } from "drizzle-orm";
import { probeOrigin } from "@/features/hosting/hosting-status.server";
import { getDb } from "@/lib/db";
import { hostingMeta } from "@/lib/db/schema/hosting.table";
import { serverEnv } from "@/lib/env/server.env";

/**
 * Public status API for /status, status-page style: frontend fetches
 * JSON, server probes. Only two monitors by owner's choice: the blog
 * itself and the free-hosting server (via its token-guarded health
 * action). Only name / online / latency tier leaves this module —
 * no IP, hostname, port or tunnel URL.
 */
export interface StatusItem {
  id: "blog" | "hosting-server";
  online: boolean;
  latencyMs: number | null;
}
export interface StatusPayload {
  ok: boolean;
  checkedAt: number;
  items: StatusItem[];
}

async function probeBlog(): Promise<StatusItem> {
  const started = Date.now();
  try {
    const res = await fetch("https://www.chengbuwan.com/", {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(6_000),
      headers: { "user-agent": "chengbuwan-status/1.0" },
    });
    const online = res.status < 500;
    return {
      id: "blog",
      online,
      latencyMs: online ? Date.now() - started : null,
    };
  } catch {
    return { id: "blog", online: false, latencyMs: null };
  }
}

async function probeHosting(env: Env): Promise<StatusItem> {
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
  const started = Date.now();
  const status = await probeOrigin(base, serverEnv(env).AI_STORE_TOKEN);
  return {
    id: "hosting-server",
    online: status.online,
    latencyMs: status.online ? Date.now() - started : null,
  };
}

const CACHE_MS = 30_000;
let cache: { at: number; payload: StatusPayload } | null = null;

export async function handleStatus(env: Env): Promise<Response> {
  if (!cache || Date.now() - cache.at >= CACHE_MS) {
    const items = await Promise.all([probeBlog(), probeHosting(env)]);
    cache = {
      at: Date.now(),
      payload: {
        ok: items.every((i) => i.online),
        checkedAt: Date.now(),
        items,
      },
    };
  }
  return new Response(JSON.stringify(cache.payload), {
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=30",
    },
  });
}
