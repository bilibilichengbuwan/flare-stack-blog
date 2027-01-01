import { eq } from "drizzle-orm";
import { getDb, isTidbConfigured, tidbRawQuery } from "@/lib/db";
import { hostingMeta } from "@/lib/db/tidb/hosting.table";

/**
 * Abuse guards for free hosting: owner-domain blacklist, capped JSON
 * body reads, publish content hashing, slug cooldown, short-lived
 * publish locks and token-bucket rate charges.
 *
 * No new tables: small records (cooldown / staged publish / ssl
 * backoff / locks) live in hosting_meta as JSON values. Locks are
 * acquired with a single conditional upsert, so two concurrent
 * requests cannot both win — D1 executes each statement atomically.
 */

/**
 * Every domain the site owner controls (all Cloudflare zones plus the
 * EdgeOne zone). Users must never bind these or any subdomain of
 * them as a "custom domain": that would let a hosted site squat
 * owner hostnames and burn the owner's CA quota. Other people's
 * subdomains of the same free providers (someone-else.de5.net) are
 * NOT blocked — only the owner's own names are.
 */
export const OWNER_DOMAINS = [
  "chengbuwan.com",
  "chengbuwan.ink",
  "chengbuwan.xyz",
  "chengbuwan.de5.net",
  "chengbuwan.dpdns.org",
  "lsywang.top",
  "yulancloud.us.ci",
  "yulankeji.cn",
] as const;

export function isOwnerDomain(domain: string): boolean {
  const d = domain.toLowerCase().trim().replace(/\.$/, "");
  return OWNER_DOMAINS.some((owner) => d === owner || d.endsWith(`.${owner}`));
}

/**
 * Largest publish JSON body worth reading for a plan: the zip cap is
 * fileBytes + 3MB of archive overhead, base64 inflates by 4/3, plus
 * slack for the JSON envelope. Anything bigger cannot become a valid
 * publish, so it is refused before parsing / decompression.
 */
export function publishBodyCap(fileBytes: number): number {
  return Math.ceil(((fileBytes + 3 * 1024 * 1024) * 4) / 3) + 128 * 1024;
}

/** Small control-plane bodies (delete / domain / ssl / settings). */
export const SMALL_BODY_CAP = 64 * 1024;

export type CappedJson =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; status: number; message: string };

/**
 * Read a JSON body with a hard byte cap enforced on Content-Length
 * first and on the actual streamed bytes second (a lying or absent
 * Content-Length cannot smuggle an unbounded body into JSON.parse).
 */
export async function readJsonCapped(
  request: Request,
  cap: number,
): Promise<CappedJson> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > cap) {
    return { ok: false, status: 413, message: "请求内容太大了。" };
  }
  let text: string;
  try {
    if (!request.body) {
      text = await request.text();
      if (new TextEncoder().encode(text).length > cap) {
        return { ok: false, status: 413, message: "请求内容太大了。" };
      }
    } else {
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > cap) {
          await reader.cancel().catch(() => undefined);
          return { ok: false, status: 413, message: "请求内容太大了。" };
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(total);
      let off = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, off);
        off += chunk.length;
      }
      text = new TextDecoder().decode(bytes);
    }
  } catch {
    return { ok: false, status: 400, message: "请求格式不对。" };
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, status: 400, message: "请求格式不对。" };
    }
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, message: "请求格式不对。" };
  }
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data as BufferSource);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface ManifestEntry {
  path: string;
  sha256: string;
  size: number;
}

/**
 * Content hash binding a moderation verdict to exact bytes: SHA-256
 * over the sorted manifest of per-file hashes. The publish id +
 * this hash travel to the origin with the files and again with any
 * later review decision, so a verdict can only ever apply to the
 * staging tree it judged (origin enforcement needs the matching
 * origin deploy; older origins ignore the extra fields).
 */
export async function contentManifest(
  files: Array<{ path: string; data: Uint8Array }>,
): Promise<{ contentHash: string; manifest: ManifestEntry[] }> {
  const manifest: ManifestEntry[] = [];
  for (const file of files) {
    manifest.push({
      path: file.path,
      sha256: await sha256Hex(file.data),
      size: file.data.length,
    });
  }
  manifest.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const canonical = manifest
    .map((m) => `${m.path}\0${m.size}\0${m.sha256}`)
    .join("\n");
  return {
    contentHash: await sha256Hex(new TextEncoder().encode(canonical)),
    manifest,
  };
}

// ---------------------------------------------------------- hosting_meta
export async function metaGet<T>(env: Env, key: string): Promise<T | null> {
  try {
    const db = getDb(env);
    const row = await db.query.hostingMeta.findFirst({
      where: eq(hostingMeta.key, key),
    });
    if (!row) return null;
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

export async function metaSet(
  env: Env,
  key: string,
  value: unknown,
): Promise<void> {
  const db = getDb(env);
  const text = JSON.stringify(value);
  await db
    .insert(hostingMeta)
    .values({ key, value: text, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: hostingMeta.key,
      set: { value: text, updatedAt: new Date() },
    });
}

export async function metaDelete(env: Env, key: string): Promise<void> {
  const db = getDb(env);
  await db.delete(hostingMeta).where(eq(hostingMeta.key, key));
}

// ---------------------------------------------------------- slug cooldown
/** A deleted slug stays unregistrable by anyone else for this long. */
export const SLUG_COOLDOWN_MS = 7 * 24 * 3600_000;

export interface SlugCooldown {
  until: number;
  ownerId: string;
  at: number;
}

export function cooldownBlocks(
  cooldown: SlugCooldown | null,
  userId: string,
  now: number,
): boolean {
  // The previous owner may reclaim their own slug at once (accidental
  // delete); everyone else waits out the cooldown so a deleted site's
  // address cannot be instantly re-registered for impersonation.
  return Boolean(
    cooldown && cooldown.until > now && cooldown.ownerId !== userId,
  );
}

export async function slugCooldown(
  env: Env,
  slug: string,
): Promise<SlugCooldown | null> {
  return metaGet<SlugCooldown>(env, `slug_cooldown:${slug}`);
}

export async function recordSlugCooldown(
  env: Env,
  slug: string,
  ownerId: string,
): Promise<void> {
  const now = Date.now();
  await metaSet(env, `slug_cooldown:${slug}`, {
    until: now + SLUG_COOLDOWN_MS,
    ownerId,
    at: now,
  } satisfies SlugCooldown);
}

// ---------------------------------------------------------- publish locks
/**
 * Short-lived advisory locks in hosting_meta, acquired by one
 * conditional upsert (compare-and-swap on expiry). They serialize
 * publishes per user (quota / site-count checks) and per slug
 * (staging tree, review, delete, disable) on the blog side. The
 * origin still isolates staging per publish id; these locks stop
 * the blog from ever issuing overlapping operations for one slug.
 */
export async function acquireLock(
  env: Env,
  key: string,
  holderId: string,
  ttlMs: number,
): Promise<boolean> {
  const now = Date.now();
  const value = JSON.stringify({ id: holderId, expiresAt: now + ttlMs });
  try {
    if (isTidbConfigured(env)) {
      // The same conditional upsert in MySQL: take the lock only when the
      // stored one has expired (or is unreadable). The winner is read
      // back rather than judged by affectedRows, whose meaning shifts
      // with the pool's FOUND_ROWS flag.
      await tidbRawQuery(
        env,
        `INSERT INTO hosting_meta (\`key\`, value, updated_at) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           value = IF(
             JSON_UNQUOTE(JSON_EXTRACT(value, '$.expiresAt')) IS NULL
               OR CAST(JSON_UNQUOTE(JSON_EXTRACT(value, '$.expiresAt')) AS SIGNED) < ?,
             VALUES(value), value),
           updated_at = IF(
             JSON_UNQUOTE(JSON_EXTRACT(value, '$.expiresAt')) IS NULL
               OR CAST(JSON_UNQUOTE(JSON_EXTRACT(value, '$.expiresAt')) AS SIGNED) < ?,
             VALUES(updated_at), updated_at)`,
        [key, value, now, now, now],
      );
      const { rows } = await tidbRawQuery<{ value: string }>(
        env,
        "SELECT value FROM hosting_meta WHERE `key` = ?",
        [key],
      );
      return rows[0]?.value === value;
    }
    const row = await env.DB.prepare(
      `INSERT INTO hosting_meta (key, value, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value,
         updated_at = excluded.updated_at
       WHERE json_extract(hosting_meta.value, '$.expiresAt') IS NULL
          OR CAST(json_extract(hosting_meta.value, '$.expiresAt') AS INTEGER) < ?3
       RETURNING value`,
    )
      .bind(key, value, now)
      .first<{ value: string }>();
    return row?.value === value;
  } catch (error) {
    console.log(
      `hosting lock acquire failed key=${key} err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return false;
  }
}

export async function releaseLock(
  env: Env,
  key: string,
  holderId: string,
): Promise<void> {
  try {
    if (isTidbConfigured(env)) {
      await tidbRawQuery(
        env,
        `DELETE FROM hosting_meta WHERE \`key\` = ?
           AND JSON_UNQUOTE(JSON_EXTRACT(value, '$.id')) = ?`,
        [key, holderId],
      );
      return;
    }
    await env.DB.prepare(
      `DELETE FROM hosting_meta WHERE key = ?1
         AND json_extract(value, '$.id') = ?2`,
    )
      .bind(key, holderId)
      .run();
  } catch {
    // Lock expiry is the backstop; a failed release is not fatal.
  }
}

// ---------------------------------------------------------- rate charges
export interface RateCharge {
  allowed: boolean;
  retryAfterMs: number;
  /** True when the limiter itself was unreachable (caller decides). */
  unavailable: boolean;
}

/**
 * Charge one token from a per-name Durable Object bucket. The DO
 * serializes calls, so the check-and-charge is atomic — unlike a
 * count-then-insert against D1. Charged BEFORE the expensive work
 * (body parse / unzip / CA order) so abuse pays up front.
 */
export async function chargeRate(
  name: string,
  capacity: number,
  interval: "1h" | "24h",
): Promise<RateCharge> {
  try {
    const { getRateLimiter } = await import("@/lib/do/rate-limiter-binding");
    const limiter = await getRateLimiter(name);
    const result = await limiter.checkLimit({ capacity, interval });
    return {
      allowed: result.allowed,
      retryAfterMs: result.retryAfterMs,
      unavailable: false,
    };
  } catch (error) {
    console.log(
      `hosting rate charge failed name=${name} err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return { allowed: false, retryAfterMs: 0, unavailable: true };
  }
}

// ---------------------------------------------------------- runtime choice
/** PHP versions a site may run; the origin keeps one FPM pool each. */
export const PHP_VERSIONS = ["8.1", "8.2", "8.3", "8.4", "8.5"] as const;
export type PhpVersion = (typeof PHP_VERSIONS)[number];
export const DEFAULT_PHP_VERSION: PhpVersion = "8.4";

/** The one database on offer: MariaDB 11.8 (MySQL-compatible). */
export const MYSQL_VERSIONS = ["mariadb-11.8"] as const;
export type MysqlVersion = (typeof MYSQL_VERSIONS)[number];
export const DEFAULT_MYSQL_VERSION: MysqlVersion = "mariadb-11.8";
export const MYSQL_VERSION_LABEL = "MariaDB 11.8";

/**
 * Patch versions the origin runs, as a static fallback for when its
 * stats call is unreachable; live values come from origin stats.
 */
export const PHP_VERSION_PATCHES: Record<PhpVersion, string> = {
  "8.1": "8.1.34",
  "8.2": "8.2.37",
  "8.3": "8.3.38",
  "8.4": "8.4.29",
  "8.5": "8.5.14",
};

/** A whitelisted PHP version, or null for anything else. */
export function parsePhpVersion(value: unknown): PhpVersion | null {
  return typeof value === "string" &&
    (PHP_VERSIONS as readonly string[]).includes(value)
    ? (value as PhpVersion)
    : null;
}

/** A whitelisted database version, or null for anything else. */
export function parseMysqlVersion(value: unknown): MysqlVersion | null {
  return typeof value === "string" &&
    (MYSQL_VERSIONS as readonly string[]).includes(value)
    ? (value as MysqlVersion)
    : null;
}

/**
 * A site-relative file path safe to hand the origin for preview:
 * non-empty, bounded, no absolute path, no ".." segment, no
 * backslash (Windows-style traversal), no control bytes. The origin
 * re-checks against the site root; this keeps junk out early.
 */
export function parsePreviewPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path || path.length > 512) return null;
  if (path.startsWith("/") || path.includes("\\")) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(path)) return null;
  const parts = path.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  return path;
}

/**
 * Does a moderation-log detail bind its verdict to this exact
 * content hash? Publish/manual rows record `hash=<first 16 hex>`.
 * A human decision on identical bytes is reused on republish —
 * models that answered unsure once answer unsure again, so without
 * this the same approved site re-enters the manual queue forever
 * (wsx, 2026-12-23..25). Keyword/credential prescreen still runs
 * on the origin either way.
 */
export function moderationDetailCoversHash(
  detail: string | null,
  contentHash: string,
): boolean {
  if (!detail || !/^[0-9a-f]{16,}$/i.test(contentHash)) return false;
  return detail.includes(`hash=${contentHash.slice(0, 16)}]`);
}

// ---------------------------------------------------------- ssl backoff
/** Failure backoff for CA orders: 15m, 30m, 1h, 2h, ... capped 24h. */
export function sslBackoffMs(fails: number): number {
  if (fails <= 0) return 0;
  return Math.min(15 * 60_000 * 2 ** (fails - 1), 24 * 3600_000);
}
