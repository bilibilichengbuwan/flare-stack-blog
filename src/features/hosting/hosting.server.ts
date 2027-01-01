import { and, desc, eq, gte, inArray, ne } from "drizzle-orm";
import { Unzip, UnzipInflate, UnzipPassThrough } from "fflate";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb, isTidbConfigured, tidbRawQuery } from "@/lib/db";
import { user as userTable } from "@/lib/db/tidb/auth.table";
import {
  hostedSite,
  hostedSiteCert,
  hostingMeta,
  moderationLog,
} from "@/lib/db/tidb/hosting.table";
import {
  decryptText,
  getCert,
  pollSslIssuance,
  sslPayload,
  startSslIssuance,
} from "./hosting-ssl.server";
import { serverEnv } from "@/lib/env/server.env";
import { edgeOnePurgeHost } from "./hosting-edgeone.server";
import { applyFileEdit, parseEditablePath } from "./hosting-edit";
import { parseWpInstall } from "./hosting-wordpress";
import { userReviewReason } from "./hosting-review-reason";
import {
  acquireLock,
  chargeRate,
  contentManifest,
  cooldownBlocks,
  DEFAULT_MYSQL_VERSION,
  DEFAULT_PHP_VERSION,
  isOwnerDomain,
  metaDelete,
  metaGet,
  metaSet,
  moderationDetailCoversHash,
  MYSQL_VERSION_LABEL,
  parseMysqlVersion,
  parsePhpVersion,
  parsePreviewPath,
  PHP_VERSION_PATCHES,
  PHP_VERSIONS,
  publishBodyCap,
  readJsonCapped,
  recordSlugCooldown,
  releaseLock,
  slugCooldown,
  SMALL_BODY_CAP,
  type MysqlVersion,
  type PhpVersion,
} from "./hosting-guard.server";

export {
  DEFAULT_MYSQL_VERSION,
  DEFAULT_PHP_VERSION,
  MYSQL_VERSION_LABEL,
  MYSQL_VERSIONS,
  parseMysqlVersion,
  parsePhpVersion,
  parsePreviewPath,
  PHP_VERSION_PATCHES,
  PHP_VERSIONS,
  type MysqlVersion,
  type PhpVersion,
} from "./hosting-guard.server";

/**
 * Free PHP hosting (/hosting). Metadata in D1; files, PHP-FPM pools and
 * MySQL live on the Europe server (Altare). The sandbox maps no inbound
 * HTTP port, so the origin registers its Cloudflare tunnel URL here
 * (hosting_meta) and this Worker calls its token-guarded admin API
 * through the tunnel. Public site traffic goes through the thin
 * distribution Worker on chengbuwan.de5.net to the same origin.
 *
 * Publishing requires a signed-in, non-banned account. Every publish /
 * update is moderated on Altare (keyword prescreen + local model)
 * before the new version goes live; rejects keep the old version up.
 */

export const HOSTING_DOMAIN = "chengbuwan.de5.net";
/** Free subdomain per site: <slug>.host.chengbuwan.xyz (EdgeOne wildcard). */
export const HOSTING_FREE_DOMAIN = "host.chengbuwan.xyz";

/** Primary free address per site; the other address stays reachable. */
export type PrimaryDomain = "xyz" | "de5" | "dpdns";

export function xyzUrl(slug: string): string {
  return `https://${slug}.${HOSTING_FREE_DOMAIN}/`;
}

export function de5Url(slug: string): string {
  return `https://${HOSTING_DOMAIN}/${slug}/`;
}

export const HOSTING_DPDNS_DOMAIN = "chengbuwan.dpdns.org";

export function dpdnsUrl(slug: string): string {
  return `https://${slug}.${HOSTING_DPDNS_DOMAIN}/`;
}

export function primaryUrl(slug: string, primary: PrimaryDomain): string {
  if (primary === "de5") return de5Url(slug);
  if (primary === "dpdns") return dpdnsUrl(slug);
  return xyzUrl(slug);
}

function parsePrimaryDomain(value: unknown): PrimaryDomain {
  return value === "de5" || value === "dpdns" ? value : "xyz";
}
/** Free-plan defaults; live limits come from subscription settings. */
export const MAX_SITES = 2;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_DB_BYTES = 5 * 1024 * 1024;

interface HostingBenefits {
  plan: "free" | "go" | "plus" | "pro";
  expiresAt: number | null;
  hosting: { sites: number; fileBytes: number; dbBytes: number };
  fastModeration: boolean;
}

/**
 * The caller's plan limits right now. This Worker is the authority:
 * it passes the caps to the origin on every publish/db call, and the
 * origin enforces what it is told (its admin API is token-guarded).
 * An expired plan reads as free here, so over-limit sites/data stay
 * put but cannot grow until renewal.
 */
async function planBenefits(
  env: Env,
  userId: string,
): Promise<HostingBenefits> {
  const { resolvePlanBenefits } =
    await import("@/features/billing/billing.server");
  return resolvePlanBenefits(env, userId);
}

function mb(bytes: number): string {
  const value = bytes / (1024 * 1024);
  return `${Number.isInteger(value) ? value : value.toFixed(1)}MB`;
}
const MAX_FILES = 200;
const PUBLISH_PER_HOUR = 10;

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const RESERVED = new Set([
  "admin",
  "api",
  "assets",
  "favicon.ico",
  "robots.txt",
  "www",
  "mail",
  "hosting",
  "login",
  "register",
  "terms",
  "privacy",
  "ai",
  "posts",
  "post",
  "moments",
  "search",
  "friend-links",
  "__admin",
  "__purge",
  "sitemap.xml",
  "health",
  "static",
  "cdn",
  "ftp",
  "mysql",
  "phpmyadmin",
  "chengbuwan",
  "support",
  "help",
  "official",
]);
const SENSITIVE = [
  "porn",
  "sex",
  "casino",
  "bet365",
  "gambling",
  "phishing",
  "login-verify",
  "bank-login",
  "free-money",
  "色情",
  "赌博",
  "博彩",
];
// No extension restrictions (user decision 2026-12-20): any suffix may
// publish. Content moderation judges every text file; the origin only
// executes a final .php from the publish manifest, serves the rest
// static with nosniff, and never serves dotfiles. Only the origin's
// own runtime dirs are refused as paths.
const INTERNAL_NAMES = new Set([".tmp", ".sessions", ".php-errors.log"]);

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function fail(message: string, status = 400): Response {
  return json({ error: message }, status);
}

interface SessionUser {
  id: string;
  role: string | null;
  email: string;
}

/** Signed-in non-banned user, or the refusal Response. Ban read from DB. */
async function requireUser(
  request: Request,
  env: Env,
): Promise<SessionUser | Response> {
  try {
    const db = getDb(env);
    const auth = getAuth({ db, env });
    const session = await auth.api.getSession({ headers: request.headers });
    const userId = session?.user?.id;
    if (!userId) {
      return json(
        { error: "请先登录再使用免费主机。", code: "LOGIN_REQUIRED" },
        401,
      );
    }
    const row = await db.query.user.findFirst({
      where: eq(userTable.id, userId),
      columns: { role: true, banned: true, banReason: true, banExpires: true },
    });
    if (
      row?.banned &&
      !(row.banExpires && row.banExpires.getTime() < Date.now())
    ) {
      const reason = row.banReason?.trim() || "违反服务条款";
      return json(
        { error: `您的账号已被封禁。理由：${reason}`, code: "BANNED_USER" },
        403,
      );
    }
    return {
      id: userId,
      role: row?.role ?? null,
      email: session?.user?.email ?? "",
    };
  } catch {
    return json(
      { error: "请先登录再使用免费主机。", code: "LOGIN_REQUIRED" },
      401,
    );
  }
}

async function originUrl(env: Env): Promise<string | null> {
  const db = getDb(env);
  const row = await db.query.hostingMeta.findFirst({
    where: eq(hostingMeta.key, "tunnel_url"),
  });
  return row?.value ?? null;
}

/** Call the Altare origin admin API through its tunnel. */
async function originCall(
  env: Env,
  action: string,
  body: unknown = {},
  timeoutMs = 30_000,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const base = await originUrl(env);
  const token = serverEnv(env).AI_STORE_TOKEN;
  if (!base || !token) {
    return { status: 503, data: { error: "欧洲服务器暂时连不上，稍后再试。" } };
  }
  try {
    const res = await fetch(`${base}/__admin/${action}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    return { status: res.status, data };
  } catch (error) {
    console.log(
      `hosting origin ${action} failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return { status: 503, data: { error: "欧洲服务器暂时连不上，稍后再试。" } };
  }
}

/** Register/clear the ACME verification file on the origin site. */
export async function originChallenge(
  env: Env,
  slug: string,
  token: string,
  content: string,
): Promise<boolean> {
  const res = await originCall(env, "acme-challenge", { slug, token, content });
  return res.status === 200;
}

/**
 * Drop every distribution cache for a slug: the de5 Worker's entry
 * page cache and the EdgeOne host cache for <slug>.host...xyz.
 * Called on publish-pass, delete, disable/enable and review, so a
 * taken-down site does not linger in cache. Best-effort throughout.
 */
export async function purgeDistribution(env: Env, slug: string): Promise<void> {
  const token = serverEnv(env).AI_STORE_TOKEN;
  const jobs: Promise<unknown>[] = [
    edgeOnePurgeHost(env, `${slug}.${HOSTING_FREE_DOMAIN}`).catch(
      () => undefined,
    ),
  ];
  if (token) {
    jobs.push(
      fetch(`https://${HOSTING_DOMAIN}/__purge/${slug}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5_000),
      }).catch(() => undefined),
    );
  }
  await Promise.all(jobs);
}

interface StagedPublish {
  publishId: string;
  contentHash: string;
  ownerId: string;
  at: number;
}

/** The publish currently staged at the origin for manual review. */
async function stagedPublish(
  env: Env,
  slug: string,
): Promise<StagedPublish | null> {
  return metaGet<StagedPublish>(env, `staged:${slug}`);
}

/**
 * Ban linkage: disable every site the banned account owns (origin +
 * DB + cache purge + staged verdict dropped). Exported for the ban
 * entry point in ai-users (banUser in
 * src/features/ai-users/service/ai-users.service.ts should call this
 * right after setBanned/deleteUserSessions); until that wiring
 * lands, the admin site list also runs it lazily for banned owners.
 * Unbanning deliberately does NOT re-enable sites — an admin turns
 * them back on one by one after looking.
 */
export async function disableSitesForBannedUser(
  env: Env,
  ownerId: string,
): Promise<number> {
  const db = getDb(env);
  const rows = await db.query.hostedSite.findMany({
    where: eq(hostedSite.ownerId, ownerId),
  });
  let disabled = 0;
  for (const row of rows) {
    if (row.status === "disabled" || row.status === "rejected") continue;
    await originCall(env, "set-status", { slug: row.slug, status: "disabled" });
    await db
      .update(hostedSite)
      .set({ status: "disabled", updatedAt: new Date() })
      .where(eq(hostedSite.id, row.id));
    await metaDelete(env, `staged:${row.slug}`).catch(() => undefined);
    await purgeDistribution(env, row.slug);
    disabled += 1;
  }
  return disabled;
}

function slugError(slug: string, allowUnderscore = false): string | null {
  if (!SLUG_RE.test(slug)) {
    return "前缀只能用小写字母、数字和连字符，1-32 个字符，且以字母或数字开头。";
  }
  // The free address is a subdomain label, which cannot contain "_".
  // Existing underscore sites keep working on the legacy de5 address.
  if (!allowUnderscore && slug.includes("_")) {
    return "前缀不能带下划线（免费域名是子域名），换成连字符吧。";
  }
  if (RESERVED.has(slug)) return "这个前缀是系统保留字，换一个吧。";
  if (SENSITIVE.some((w) => slug.includes(w))) {
    return "这个前缀包含敏感词，换一个吧。";
  }
  return null;
}

function sitePayload(
  row: typeof hostedSite.$inferSelect,
  cert?: typeof hostedSiteCert.$inferSelect | null,
) {
  const primary = parsePrimaryDomain(row.primaryDomain);
  return {
    slug: row.slug,
    primaryDomain: primary,
    phpVersion: parsePhpVersion(row.phpVersion) ?? DEFAULT_PHP_VERSION,
    mysqlVersion: parseMysqlVersion(row.mysqlVersion) ?? DEFAULT_MYSQL_VERSION,
    url: primaryUrl(row.slug, primary),
    status: row.status,
    reviewReason: row.reviewReason,
    sizeBytes: row.sizeBytes,
    fileCount: row.fileCount,
    views: row.views,
    customDomain: row.customDomain,
    domainStatus: row.domainStatus,
    ...sslPayload(cert),
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

async function handleMe(user: SessionUser, env: Env): Promise<Response> {
  const db = getDb(env);
  // Best-effort view-count sync from the origin.
  const stats = await originCall(env, "stats", {}, 8_000);
  const originSites = (stats.data.sites ?? {}) as Record<
    string,
    {
      views?: number;
      app?: string | null;
      appVersion?: string | null;
      rootDir?: string;
      extensions?: string[];
      phpVersion?: string;
    }
  >;
  // Patch versions per PHP line from the origin; static fallback when
  // it is unreachable or reports nothing usable.
  const originPatches = (stats.data.phpVersions ?? {}) as Record<
    string,
    unknown
  >;
  const phpVersions: Record<PhpVersion, string> = { ...PHP_VERSION_PATCHES };
  for (const version of PHP_VERSIONS) {
    const patch = originPatches[version];
    if (typeof patch === "string" && patch) phpVersions[version] = patch;
  }
  const rows = await db.query.hostedSite.findMany({
    where: eq(hostedSite.ownerId, user.id),
    orderBy: desc(hostedSite.createdAt),
  });
  for (const row of rows) {
    const views = originSites[row.slug]?.views;
    if (typeof views === "number" && views !== row.views) {
      row.views = views;
      await db
        .update(hostedSite)
        .set({ views })
        .where(eq(hostedSite.id, row.id));
    }
  }
  const benefits = await planBenefits(env, user.id);
  const dbInfo = await originCall(
    env,
    "db-info",
    {
      ownerId: user.id,
      dbQuotaBytes: benefits.hosting.dbBytes,
      planExpiresAt: benefits.expiresAt,
    },
    8_000,
  );
  const health = await originCall(env, "health", {}, 8_000);
  const certs = await db.query.hostedSiteCert.findMany();
  const certBySite = new Map(certs.map((c) => [c.siteId, c]));
  return json({
    sites: rows.map((r) => ({
      ...sitePayload(r, certBySite.get(r.id)),
      // DB is the record; when the origin reports a version for the
      // site, display calibrates to what actually runs there.
      phpVersion:
        parsePhpVersion(originSites[r.slug]?.phpVersion) ??
        parsePhpVersion(r.phpVersion) ??
        DEFAULT_PHP_VERSION,
      app: originSites[r.slug]?.app ?? null,
      appVersion: originSites[r.slug]?.appVersion ?? null,
      rootDir: originSites[r.slug]?.rootDir ?? "",
      extensions: originSites[r.slug]?.extensions ?? [],
    })),
    phpVersions,
    mysqlVersionLabel:
      typeof stats.data.mysqlVersion === "string" && stats.data.mysqlVersion
        ? stats.data.mysqlVersion
        : MYSQL_VERSION_LABEL,
    extCatalog: Array.isArray(stats.data.extCatalog)
      ? stats.data.extCatalog
      : [],
    extCatalogByVersion:
      stats.data.extCatalogByVersion &&
      typeof stats.data.extCatalogByVersion === "object" &&
      !Array.isArray(stats.data.extCatalogByVersion)
        ? stats.data.extCatalogByVersion
        : {},
    plan: benefits.plan,
    planExpiresAt: benefits.expiresAt,
    usage: {
      sites: rows.length,
      maxSites: benefits.hosting.sites,
      fileBytes: rows.reduce((sum, r) => sum + r.sizeBytes, 0),
      maxFileBytes: benefits.hosting.fileBytes,
      dbBytes: typeof dbInfo.data.size === "number" ? dbInfo.data.size : 0,
      maxDbBytes: benefits.hosting.dbBytes,
      dbReadonly: dbInfo.data.readonly === true,
    },
    database: dbInfo.data.exists
      ? {
          host: "127.0.0.1",
          port: 3307,
          name: dbInfo.data.db,
          user: dbInfo.data.user,
        }
      : null,
    phpVersion: typeof health.data.php === "string" ? health.data.php : null,
    originOk: stats.status === 200,
  });
}

async function handleCheckSlug(
  user: SessionUser,
  env: Env,
  url: URL,
): Promise<Response> {
  const slug = (url.searchParams.get("slug") ?? "").toLowerCase();
  const primary = parsePrimaryDomain(url.searchParams.get("domain"));
  const db = getDb(env);
  const existing = await db.query.hostedSite.findFirst({
    where: eq(hostedSite.slug, slug),
  });
  const err = slugError(
    slug,
    primary === "de5" || Boolean(existing && existing.ownerId === user.id),
  );
  if (err) return json({ available: false, reason: err });
  if (existing && existing.ownerId !== user.id) {
    return json({ available: false, reason: "这个前缀已被占用。" });
  }
  if (
    !existing &&
    cooldownBlocks(await slugCooldown(env, slug), user.id, Date.now())
  ) {
    return json({
      available: false,
      reason: "这个前缀刚被删除，冷却期内不能重新注册，换一个吧。",
    });
  }
  return json({
    available: true,
    mine: Boolean(existing),
    reason: existing ? "这是你已有的站点，发布会更新它。" : "可用",
  });
}

interface PublishFile {
  path: string;
  data: Uint8Array;
}

function base64ToBytes(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

const ZIP_JUNK = new Set([".ds_store", "thumbs.db", "desktop.ini"]);

/**
 * Streaming unzip with hard caps enforced DURING decompression, so a
 * zip bomb (or a header lying about originalSize) cannot blow Worker
 * memory before validation runs: entry count, per-file and total
 * decompressed bytes are all bounded, duplicates are rejected, and
 * OS junk files are skipped. Symlink entries become plain files with
 * the target path as content (fflate exposes no unix mode, and the
 * origin writes regular files only), then face the same validation.
 */
function unzipCapped(
  bytes: Uint8Array,
  maxBytes: number,
): PublishFile[] | string {
  const files: PublishFile[] = [];
  const seen = new Set<string>();
  let entries = 0;
  let declaredTotal = 0;
  let actualTotal = 0;
  let junkTotal = 0;
  let failure: string | null = null;
  const unzip = new Unzip((file) => {
    if (failure) return;
    entries += 1;
    if (entries > 300) {
      failure = "zip 里文件太多了。";
      return;
    }
    const path = file.name.replace(/\\/g, "/").replace(/^\.\//, "");
    const base = (path.split("/").pop() ?? "").toLowerCase();
    if (
      !path ||
      path.endsWith("/") ||
      path.includes("__MACOSX/") ||
      ZIP_JUNK.has(base)
    ) {
      // Skipped, but still counted if the stream runs: junk must not
      // be a free decompression bomb either.
      file.ondata = (_err, chunk) => {
        junkTotal += chunk.length;
        if (junkTotal > 1024 * 1024) failure = "zip 解压失败，确认文件没损坏。";
      };
      return;
    }
    if (seen.has(path.toLowerCase())) {
      failure = `zip 里文件名重复：${path}`;
      return;
    }
    seen.add(path.toLowerCase());
    if (file.originalSize !== undefined) {
      declaredTotal += file.originalSize;
      if (file.originalSize > maxBytes || declaredTotal > maxBytes) {
        failure = `站点文件总大小超过 ${mb(maxBytes)}。`;
        return;
      }
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    file.ondata = (err, chunk, final) => {
      if (failure) return;
      if (err) {
        failure = "zip 解压失败，确认文件没损坏。";
        return;
      }
      size += chunk.length;
      actualTotal += chunk.length;
      if (size > maxBytes || actualTotal > maxBytes) {
        failure = `站点文件总大小超过 ${mb(maxBytes)}。`;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
      if (final) {
        const data = new Uint8Array(size);
        let off = 0;
        for (const c of chunks) {
          data.set(c, off);
          off += c.length;
        }
        files.push({ path, data });
      }
    };
    try {
      file.start();
    } catch {
      failure = "zip 解压失败，确认文件没损坏。";
    }
  });
  unzip.register(UnzipInflate);
  unzip.register(UnzipPassThrough);
  try {
    unzip.push(bytes, true);
  } catch {
    return failure ?? "zip 解压失败，确认文件没损坏。";
  }
  if (failure) return failure;
  return files;
}

/** Normalize the three publish modes into a file list, or an error. */
export function collectFiles(
  body: Record<string, unknown>,
  maxBytes: number = MAX_FILE_BYTES,
): PublishFile[] | string {
  const mode = body.mode;
  if (mode === "paste") {
    const code = typeof body.code === "string" ? body.code : "";
    if (!code.trim()) return "先粘贴你的 HTML / PHP 代码。";
    const ext = body.codeType === "php" ? "php" : "html";
    return [{ path: `index.${ext}`, data: new TextEncoder().encode(code) }];
  }
  const content = typeof body.contentB64 === "string" ? body.contentB64 : "";
  // Refuse before atob allocates: no valid publish exceeds the zip cap.
  if (content.length > Math.ceil(((maxBytes + 3 * 1024 * 1024) * 4) / 3) + 4) {
    return `文件超过 ${mb(maxBytes + 3 * 1024 * 1024)}。`;
  }
  const bytes = base64ToBytes(content);
  if (!bytes || bytes.length === 0) return "文件内容为空或损坏。";
  if (mode === "single") {
    const name = str(body.fileName).toLowerCase();
    const ext = name.split(".").pop() ?? "";
    if (ext !== "html" && ext !== "htm" && ext !== "php") {
      return "单个文件只支持 .html 或 .php，多文件请打包 zip 上传。";
    }
    return [{ path: `index.${ext === "htm" ? "html" : ext}`, data: bytes }];
  }
  if (mode === "zip") {
    const zipCap = maxBytes + 3 * 1024 * 1024;
    if (bytes.length > zipCap) return `zip 文件超过 ${mb(zipCap)}。`;
    const unzipped = unzipCapped(bytes, maxBytes);
    if (typeof unzipped === "string") return unzipped;
    const files = unzipped;
    // A single top-level folder wrapping everything is unwrapped.
    const tops = new Set(files.map((f) => f.path.split("/")[0]));
    if (
      tops.size === 1 &&
      files.every((f) => f.path.includes("/")) &&
      !files.some((f) => f.path === "index.html" || f.path === "index.php")
    ) {
      const prefix = `${[...tops][0]}/`;
      for (const f of files) f.path = f.path.slice(prefix.length);
    }
    return files;
  }
  return "发布方式不对。";
}

export function validateFiles(
  files: PublishFile[],
  maxBytes: number = MAX_FILE_BYTES,
): string | null {
  if (files.length === 0) return "没有可发布的文件。";
  if (files.length > MAX_FILES) return `文件数超过 ${MAX_FILES} 个。`;
  let total = 0;
  const seen = new Set<string>();
  for (const f of files) {
    const parts = f.path.split("/");
    if (
      f.path.startsWith("/") ||
      f.path.includes(":") ||
      f.path.length > 240 ||
      parts.length > 10 ||
      INTERNAL_NAMES.has(parts[0].toLowerCase()) ||
      parts.some(
        (p) =>
          p === "" ||
          p === "." ||
          p === ".." ||
          p.endsWith(" ") ||
          p.length > 100 ||
          // eslint-disable-next-line no-control-regex
          /[\x00-\x1f\x7f]/.test(p),
      )
    ) {
      return `非法路径：${f.path}`;
    }
    // Compiled executables are a content problem (binary code cannot
    // be moderated as text), refused whatever the suffix.
    if (
      (f.data[0] === 0x4d && f.data[1] === 0x5a) ||
      (f.data[0] === 0x7f &&
        f.data[1] === 0x45 &&
        f.data[2] === 0x4c &&
        f.data[3] === 0x46)
    ) {
      return `不允许上传可执行文件：${f.path}`;
    }
    if (seen.has(f.path.toLowerCase())) return `文件名重复：${f.path}`;
    seen.add(f.path.toLowerCase());
    total += f.data.length;
  }
  if (total > maxBytes) return `站点文件总大小超过 ${mb(maxBytes)}。`;
  if (
    !files.some((f) =>
      ["index.html", "index.htm", "index.php"].includes(f.path),
    )
  ) {
    return "缺少入口文件 index.html 或 index.php（放在 zip 根目录）。";
  }
  return null;
}

/** Text by content, not suffix: no NULs, few control bytes. */
function isTextBytes(data: Uint8Array): boolean {
  if (data.length === 0) return false;
  const sample = data.subarray(0, 65536);
  let ctrl = 0;
  for (const b of sample) {
    if (b === 0) return false;
    if ((b < 32 && b !== 9 && b !== 10 && b !== 13) || b === 127) ctrl += 1;
  }
  return ctrl <= Math.max(4, sample.length / 50);
}

/**
 * Visible page text for the MODEL, mirroring the origin: style/script
 * bodies are dropped — a CSS-heavy page otherwise reads as gibberish
 * and the classifier answers unsure (every manual-queue case so far).
 * Hidden pitches in script/style strings are still caught: the
 * origin keyword-prescreens the FULL text before any verdict applies.
 */
function extractModerationText(files: PublishFile[]): string {
  const chunks: string[] = [];
  for (const file of files) {
    if (!isTextBytes(file.data)) continue;
    const text = new TextDecoder("utf-8", { fatal: false })
      .decode(file.data)
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(style|script|noscript|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<\?(?:php|=)?|\?>/g, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (text) chunks.push(text);
  }
  return chunks.join("\n");
}

interface PreVerdict {
  verdict: "pass" | "reject" | "pending";
  category: string;
  detail: string;
}

/**
 * Paid fast lane: classify with a cloud model (existing /ai channels,
 * server-side only) using the same prompt, chunk sampling and
 * thresholds as the origin's local model. Any failure returns null
 * and the origin runs its local review instead — never a default
 * pass. The origin still keyword-prescreens the full text either way.
 */
async function cloudPreModerate(
  env: Env,
  files: PublishFile[],
): Promise<PreVerdict | null> {
  const text = extractModerationText(files);
  if (!text.trim())
    return { verdict: "pass", category: "normal", detail: "无文本内容" };
  const { classifyModerationText } = await import("@/features/ai/ai.server");
  const allPieces: string[] = [];
  for (let i = 0; i < text.length; i += 1400)
    allPieces.push(text.slice(i, i + 1400));
  const pieces =
    allPieces.length <= 8
      ? allPieces
      : Array.from(
          { length: 8 },
          (_, i) => allPieces[Math.round((i * (allPieces.length - 1)) / 7)],
        );
  for (const piece of pieces) {
    const result = await classifyModerationText(env, piece);
    if (!result) return null;
    const { cat, conf } = result;
    // Cloud models judge visible text reliably; a normal verdict at
    // modest confidence passes (keyword prescreen already ran over
    // the full text on the origin). Violations still need 0.7.
    if (cat === "normal" && conf >= 0.4) continue;
    // Owner direction 2026-12-31: a model verdict alone never discards
    // a publish. High-confidence violations go to manual review with
    // the staged version kept (wsx's login page was repeatedly judged
    // illegal and thrown away with nothing for an admin to approve).
    // Keyword/credential hits on the origin still reject outright.
    if (["porn", "gambling", "fraud", "illegal"].includes(cat) && conf >= 0.7) {
      return {
        verdict: "pending",
        category: cat,
        detail: `云端模型判定 ${cat} conf=${conf}，转人工审核`,
      };
    }
    return {
      verdict: "pending",
      category: "unsure",
      detail: `云端模型判定 ${cat} conf=${conf}`,
    };
  }
  return { verdict: "pass", category: "normal", detail: "云端模型判定正常" };
}

/**
 * A publish landed in the manual review queue: tell the admin instead
 * of letting it sit silently. Goes through the same email queue as
 * ban notices (mail-api delivery). Best-effort — a mail failure must
 * never fail the publish itself.
 */
async function notifyManualReview(
  env: Env,
  slug: string,
  ownerEmail: string,
  detail: string,
): Promise<void> {
  const escape = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  try {
    await env.QUEUE.send({
      type: "EMAIL",
      data: {
        to: "1775735838@qq.com",
        subject: `【免费主机】站点 ${slug} 待人工审核`,
        html: [
          `<p>站点 <b>${escape(slug)}</b>（属主 ${escape(ownerEmail)}）自动审核未判定，已进入人工审核队列。</p>`,
          `<p>判定详情：${escape(detail)}</p>`,
          `<p>审核入口：https://www.chengbuwan.com/admin/hosting（筛选「审核中」，点通过/退回）</p>`,
        ].join("\n"),
      },
    });
  } catch (error) {
    console.log(
      `hosting manual-review notify failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
  }
}

async function handlePublish(
  user: SessionUser,
  env: Env,
  request: Request,
): Promise<Response> {
  // 1) Rate charge FIRST, before the body is read, parsed or
  //    decompressed: abuse pays up front. The DO bucket is atomic;
  //    if it is unreachable, fall back to counting the last hour's
  //    moderation log (still before parsing, just not atomic).
  const charge = await chargeRate(
    `hosting-publish:${user.id}`,
    PUBLISH_PER_HOUR,
    "1h",
  );
  if (!charge.allowed) {
    if (!charge.unavailable) {
      return fail(
        `发布太频繁了，每小时最多 ${PUBLISH_PER_HOUR} 次，稍后再试。`,
        429,
      );
    }
    const db0 = getDb(env);
    const recent = await db0.query.moderationLog.findMany({
      where: and(
        eq(moderationLog.ownerId, user.id),
        gte(moderationLog.createdAt, new Date(Date.now() - 3600_000)),
      ),
    });
    if (recent.length >= PUBLISH_PER_HOUR) {
      return fail(
        `发布太频繁了，每小时最多 ${PUBLISH_PER_HOUR} 次，稍后再试。`,
        429,
      );
    }
  }
  // 2) Plan first, then a body cap derived from it: Content-Length
  //    and the actual streamed length are both refused over cap,
  //    before JSON.parse or any unzip work.
  const benefits = await planBenefits(env, user.id);
  const parsed = await readJsonCapped(
    request,
    publishBodyCap(benefits.hosting.fileBytes),
  );
  if (!parsed.ok) {
    return fail(
      parsed.status === 413
        ? `上传内容超过套餐上限（文件空间 ${mb(benefits.hosting.fileBytes)}），精简后再发布。`
        : parsed.message,
      parsed.status,
    );
  }
  const body = parsed.body;
  const slug = str(body.slug).toLowerCase().trim();
  const primary = parsePrimaryDomain(body.primaryDomain);
  const preDb = getDb(env);
  const preExisting = await preDb.query.hostedSite.findFirst({
    where: eq(hostedSite.slug, slug),
  });
  const err = slugError(
    slug,
    primary === "de5" ||
      Boolean(preExisting && preExisting.ownerId === user.id),
  );
  if (err) return fail(err);
  if (
    !preExisting &&
    cooldownBlocks(await slugCooldown(env, slug), user.id, Date.now())
  ) {
    return fail("这个前缀刚被删除，冷却期内不能重新注册，换一个吧。", 409);
  }
  if (preExisting && (await metaGet(env, `app:${slug}`))) {
    return fail(
      "这是 WordPress 站点，不能用发布覆盖；先删除站点再发布普通网站。",
      409,
    );
  }
  // Runtime choice: validated against the whitelist; omitted means
  // keep the existing site's version (or the default for a new one).
  const phpVersion =
    "phpVersion" in body ? parsePhpVersion(body.phpVersion) : undefined;
  if (phpVersion === null) {
    return fail(`PHP 版本不合法，可选 ${PHP_VERSIONS.join(" / ")}。`);
  }
  const mysqlVersion =
    "mysqlVersion" in body ? parseMysqlVersion(body.mysqlVersion) : undefined;
  if (mysqlVersion === null) {
    return fail("数据库版本不合法，目前只有 MariaDB 11.8（兼容 MySQL）。");
  }
  const runtime = {
    phpVersion:
      phpVersion ??
      parsePhpVersion(preExisting?.phpVersion) ??
      DEFAULT_PHP_VERSION,
    mysqlVersion:
      mysqlVersion ??
      parseMysqlVersion(preExisting?.mysqlVersion) ??
      DEFAULT_MYSQL_VERSION,
  };
  // 3) Decode / unzip (internally capped) and validate content.
  const collected = collectFiles(body, benefits.hosting.fileBytes);
  if (typeof collected === "string") return fail(collected);
  const invalid = validateFiles(collected, benefits.hosting.fileBytes);
  if (invalid) return fail(invalid);
  const total = collected.reduce((sum, f) => sum + f.data.length, 0);
  const { contentHash, manifest } = await contentManifest(collected);
  const hashByPath = new Map(manifest.map((m) => [m.path, m.sha256]));
  const publishId = crypto.randomUUID();

  // 4) Serialize per user (quota / site count) and per slug
  //    (staging, review, delete, disable). Lock order is fixed.
  const userLock = `lock:publish-user:${user.id}`;
  const slugLock = `lock:slug:${slug}`;
  if (!(await acquireLock(env, userLock, publishId, 10 * 60_000))) {
    return fail("上一次发布还在进行中，等它完成再发。", 409);
  }
  try {
    if (!(await acquireLock(env, slugLock, publishId, 10 * 60_000))) {
      return fail("这个站点正在发布或审核中，稍后再试。", 409);
    }
    try {
      return await publishLocked({
        user,
        env,
        slug,
        primary,
        phpVersion: runtime.phpVersion,
        mysqlVersion: runtime.mysqlVersion,
        benefits,
        collected,
        total,
        publishId,
        contentHash,
        hashByPath,
      });
    } finally {
      await releaseLock(env, slugLock, publishId);
    }
  } finally {
    await releaseLock(env, userLock, publishId);
  }
}

interface PublishLockedArgs {
  user: SessionUser;
  env: Env;
  slug: string;
  primary: PrimaryDomain;
  phpVersion: PhpVersion;
  mysqlVersion: MysqlVersion;
  benefits: HostingBenefits;
  collected: PublishFile[];
  total: number;
  publishId: string;
  contentHash: string;
  hashByPath: Map<string, string>;
}

/**
 * Publish body under the per-user + per-slug locks. The site row is
 * reserved with ONE conditional statement (site count, total bytes,
 * slug ownership and cooldown all judged inside the INSERT/UPDATE),
 * so quota checks cannot race even if a lock expires mid-flight.
 * The origin receives publishId + contentHash + per-file hashes;
 * verdicts (cloud re-judge, later manual review) carry the same
 * pair back, binding the decision to these exact bytes. Older
 * origins ignore the extra fields, so this deploys ahead of the
 * origin; enforcement of the binding needs the origin update.
 */
async function publishLocked(args: PublishLockedArgs): Promise<Response> {
  const { user, env, slug, primary, phpVersion, mysqlVersion } = args;
  const { benefits, collected, total } = args;
  const { publishId, contentHash, hashByPath } = args;
  const db = getDb(env);
  const mine = await db.query.hostedSite.findMany({
    where: eq(hostedSite.ownerId, user.id),
  });
  const existing = mine.find((r) => r.slug === slug);
  const taken = await db.query.hostedSite.findFirst({
    where: eq(hostedSite.slug, slug),
  });
  if (taken && taken.ownerId !== user.id) {
    return fail("这个前缀已被占用，换一个吧。", 409);
  }
  const otherBytes = mine
    .filter((r) => r.slug !== slug)
    .reduce((sum, r) => sum + r.sizeBytes, 0);
  const nowMs = Date.now();

  // Atomic reservation. New site: conditional INSERT. Existing:
  // conditional UPDATE of the byte accounting (status untouched, the
  // old version stays live until a verdict lands).
  let siteId: number;
  if (!existing) {
    const row = isTidbConfigured(env)
      ? await tidbRawQuery(
          env,
          `INSERT INTO hosted_site
             (slug, owner_id, status, review_reason, size_bytes, file_count,
              views, primary_domain, created_at, updated_at,
              php_version, mysql_version)
           SELECT ?, ?, 'pending', NULL, ?, ?, 0, ?, ?, ?, ?, ?
           WHERE (SELECT COUNT(*) FROM hosted_site WHERE owner_id = ?) < ?
             AND (SELECT COALESCE(SUM(size_bytes), 0) FROM hosted_site
                  WHERE owner_id = ?) + ? <= ?
             AND NOT EXISTS (
               SELECT 1 FROM hosting_meta
               WHERE \`key\` = ?
                 AND CAST(JSON_UNQUOTE(JSON_EXTRACT(value, '$.until')) AS SIGNED) > ?
                 AND JSON_UNQUOTE(JSON_EXTRACT(value, '$.ownerId')) <> ?)`,
          [
            slug,
            user.id,
            total,
            collected.length,
            primary,
            nowMs,
            nowMs,
            phpVersion,
            mysqlVersion,
            user.id,
            benefits.hosting.sites,
            user.id,
            total,
            benefits.hosting.fileBytes,
            `slug_cooldown:${slug}`,
            nowMs,
            user.id,
          ],
        )
          .then(({ insertId, affectedRows }) =>
            affectedRows > 0 ? { id: insertId } : null,
          )
          .catch(() => null)
      : await env.DB.prepare(
          `INSERT INTO hosted_site
         (slug, owner_id, status, review_reason, size_bytes, file_count,
          views, primary_domain, created_at, updated_at,
          php_version, mysql_version)
       SELECT ?1, ?2, 'pending', NULL, ?3, ?4, 0, ?5, ?6, ?6, ?10, ?11
       WHERE (SELECT COUNT(*) FROM hosted_site WHERE owner_id = ?2) < ?7
         AND (SELECT COALESCE(SUM(size_bytes), 0) FROM hosted_site
              WHERE owner_id = ?2) + ?3 <= ?8
         AND NOT EXISTS (
           SELECT 1 FROM hosting_meta
           WHERE key = ?9
             AND CAST(json_extract(value, '$.until') AS INTEGER) > ?6
             AND json_extract(value, '$.ownerId') <> ?2)
       RETURNING id`,
        )
          .bind(
            slug,
            user.id,
            total,
            collected.length,
            primary,
            nowMs,
            benefits.hosting.sites,
            benefits.hosting.fileBytes,
            `slug_cooldown:${slug}`,
            phpVersion,
            mysqlVersion,
          )
          .first<{ id: number }>()
          .catch(() => null);
    if (!row) {
      // Diagnose for the message; the decision was already atomic.
      if (cooldownBlocks(await slugCooldown(env, slug), user.id, nowMs)) {
        return fail("这个前缀刚被删除，冷却期内不能重新注册，换一个吧。", 409);
      }
      const nowTaken = await db.query.hostedSite.findFirst({
        where: eq(hostedSite.slug, slug),
      });
      if (nowTaken && nowTaken.ownerId !== user.id) {
        return fail("这个前缀已被占用，换一个吧。", 409);
      }
      if (mine.length >= benefits.hosting.sites) {
        return fail(
          benefits.plan === "free"
            ? `免费版最多 ${benefits.hosting.sites} 个站点，先删掉一个，或升级 Plus / Pro（5 个站点）。`
            : `当前套餐最多 ${benefits.hosting.sites} 个站点，先删掉一个再发布。`,
          409,
        );
      }
      return fail(
        benefits.plan === "free"
          ? `文件总空间超过 ${mb(benefits.hosting.fileBytes)}（所有站点合计），精简后再发布，或升级 Plus / Pro 扩到 20MB。`
          : `文件总空间超过 ${mb(benefits.hosting.fileBytes)}（所有站点合计），精简后再发布。`,
      );
    }
    siteId = row.id;
  } else {
    const row = isTidbConfigured(env)
      ? await tidbRawQuery(
          env,
          `UPDATE hosted_site
           SET size_bytes = ?, file_count = ?, primary_domain = ?,
               updated_at = ?, php_version = ?, mysql_version = ?
           WHERE id = ? AND owner_id = ?
             AND (SELECT COALESCE(SUM(size_bytes), 0) FROM hosted_site
                  WHERE owner_id = ? AND id <> ?) + ? <= ?`,
          [
            total,
            collected.length,
            primary,
            nowMs,
            phpVersion,
            mysqlVersion,
            existing.id,
            user.id,
            user.id,
            existing.id,
            total,
            benefits.hosting.fileBytes,
          ],
        )
          .then(({ affectedRows }) =>
            affectedRows > 0 ? { id: existing.id } : null,
          )
          .catch(() => null)
      : await env.DB.prepare(
          `UPDATE hosted_site
       SET size_bytes = ?1, file_count = ?2, primary_domain = ?3,
           updated_at = ?4, php_version = ?8, mysql_version = ?9
       WHERE id = ?5 AND owner_id = ?6
         AND (SELECT COALESCE(SUM(size_bytes), 0) FROM hosted_site
              WHERE owner_id = ?6 AND id <> ?5) + ?1 <= ?7
       RETURNING id`,
        )
          .bind(
            total,
            collected.length,
            primary,
            nowMs,
            existing.id,
            user.id,
            benefits.hosting.fileBytes,
            phpVersion,
            mysqlVersion,
          )
          .first<{ id: number }>()
          .catch(() => null);
    if (!row) {
      return fail(
        benefits.plan === "free"
          ? `文件总空间超过 ${mb(benefits.hosting.fileBytes)}（所有站点合计），精简后再发布，或升级 Plus / Pro 扩到 20MB。`
          : `文件总空间超过 ${mb(benefits.hosting.fileBytes)}（所有站点合计），精简后再发布。`,
      );
    }
    siteId = existing.id;
  }

  const rollbackReservation = async () => {
    if (!existing) {
      await db
        .delete(hostedSite)
        .where(eq(hostedSite.id, siteId))
        .catch(() => undefined);
    } else {
      await db
        .update(hostedSite)
        .set({
          sizeBytes: existing.sizeBytes,
          fileCount: existing.fileCount,
          primaryDomain: existing.primaryDomain,
          phpVersion: existing.phpVersion,
          mysqlVersion: existing.mysqlVersion,
          updatedAt: existing.updatedAt,
        })
        .where(eq(hostedSite.id, siteId))
        .catch(() => undefined);
    }
  };

  // Paid plans pre-moderate on a cloud model (fast lane); free plans
  // and any cloud failure fall through to the origin's local model.
  // A cloud "unsure" is not a decision either: sending it as the
  // pre-verdict used to park paid publishes in the manual queue
  // without the local model ever seeing them (wsx, 2026-12-23, three
  // publishes in a row). Only a cloud pass/reject short-circuits;
  // unsure falls through to local review, and manual review only
  // when both models cannot decide.
  // Identical bytes a human already decided on keep that decision:
  // unsure-prone content would otherwise re-enter the manual queue
  // on every republish. Latest manual verdict for this hash wins;
  // the origin keyword/credential prescreen still runs first.
  const manualRows = await db.query.moderationLog.findMany({
    where: and(
      eq(moderationLog.slug, slug),
      inArray(moderationLog.verdict, ["manual-pass", "manual-reject"]),
    ),
    orderBy: desc(moderationLog.createdAt),
    limit: 20,
  });
  const manualRow = manualRows.find((r) =>
    moderationDetailCoversHash(r.detail, contentHash),
  );
  const manualVerdict: PreVerdict | null = manualRow
    ? manualRow.verdict === "manual-pass"
      ? {
          verdict: "pass",
          category: "normal",
          detail: "与人工审核通过版本内容相同，免重复审核",
        }
      : {
          verdict: "reject",
          category: "unsure",
          detail: "与人工审核未通过版本内容相同",
        }
    : null;
  const cloudVerdict =
    !manualVerdict && benefits.fastModeration
      ? await cloudPreModerate(env, collected).catch(() => null)
      : null;
  const preVerdict =
    manualVerdict ??
    (cloudVerdict && cloudVerdict.verdict !== "pending" ? cloudVerdict : null);
  const cloudUnsure = cloudVerdict?.verdict === "pending" ? cloudVerdict : null;
  const res = await originCall(
    env,
    "publish",
    {
      slug,
      publishId,
      contentHash,
      primaryDomain: primary,
      phpVersion,
      mysqlVersion,
      ownerId: user.id,
      otherSitesBytes: otherBytes,
      maxFileBytes: benefits.hosting.fileBytes,
      ...(preVerdict ? { preVerdict } : {}),
      files: collected.map((f) => ({
        path: f.path,
        sha256: hashByPath.get(f.path),
        contentB64: bytesToBase64(f.data),
      })),
    },
    180_000,
  );
  if (res.status !== 200) {
    await rollbackReservation();
    return fail(
      typeof res.data.error === "string"
        ? res.data.error
        : "发布失败，稍后再试。",
      res.status === 400 ? 400 : 503,
    );
  }
  // If the origin echoes the binding, a mismatch means the staging
  // tree it judged is not these bytes: never record a pass for it.
  const echoId = str(res.data.publishId);
  const echoHash = str(res.data.contentHash);
  if (
    (echoId && echoId !== publishId) ||
    (echoHash && echoHash !== contentHash)
  ) {
    console.log(
      `hosting publish binding mismatch slug=${slug} publishId=${publishId}`,
    );
    await rollbackReservation();
    await purgeDistribution(env, slug);
    return fail("发布状态不一致，已取消这次发布，请重试。", 503);
  }
  let verdict = str(res.data.verdict, "pending");
  let category = str(res.data.category, "unsure");
  let reason = str(res.data.reason);
  let detail = str(res.data.detail);
  // Free plan: the local model already ran on the origin. Only when it
  // could not decide (unsure / low confidence / unavailable / queue
  // busy) do we spend a cloud call to re-judge — same prompt and
  // thresholds, providers never named to the user. Cloud pass/reject
  // is applied to the staged publish right away; still unsure (or
  // every channel down) stays in the manual queue below. Paid plans
  // already had their cloud call above (decisive verdict applied as
  // preVerdict, unsure re-judged by the local model just now), so
  // no second cloud call for them.
  if (cloudUnsure) {
    detail =
      verdict === "pending"
        ? `${cloudUnsure.detail}；本地复判未判定（${detail}）`
        : `${cloudUnsure.detail}；本地复判：${detail}`;
  }
  if (verdict === "pending" && !preVerdict && !cloudUnsure) {
    const cloud = await cloudPreModerate(env, collected).catch(() => null);
    if (cloud && cloud.verdict !== "pending") {
      const applied = await originCall(env, "review-decision", {
        slug,
        publishId,
        contentHash,
        approve: cloud.verdict === "pass",
      });
      if (applied.status === 200) {
        detail = `本地模型未判定（${detail}）；${cloud.detail}`;
        verdict = cloud.verdict;
        category = cloud.category;
        reason =
          verdict === "pass"
            ? ""
            : ({
                porn: "含涉黄内容",
                gambling: "含赌博内容",
                fraud: "含诈骗/钓鱼内容",
                illegal: "含违法内容",
              }[category] ?? "内容审核未通过");
      }
    } else if (cloud) {
      detail = `本地模型未判定（${detail}）；${cloud.detail}`;
    } else {
      detail = `本地模型未判定（${detail}）；云端复判不可用`;
    }
  }
  await db.insert(moderationLog).values({
    slug,
    ownerId: user.id,
    verdict,
    category,
    detail: `${detail} [publish=${publishId} hash=${contentHash.slice(0, 16)}]`,
  });
  // Re-read under the slug lock: an admin disable/delete cannot have
  // interleaved (they take the same lock), but status is judged on
  // the freshest row regardless.
  const fresh = await db.query.hostedSite.findFirst({
    where: eq(hostedSite.id, siteId),
  });
  const baseStatus = fresh?.status ?? existing?.status ?? "pending";
  // The owner sees why a publish did not pass (panel + publish
  // response), not just a generic pending/rejected label.
  reason = userReviewReason({
    verdict,
    category,
    detail,
    originReason: reason,
    oldVersionLive: verdict !== "pass" && baseStatus === "active",
  });
  const now = new Date();
  const status =
    verdict === "pass"
      ? baseStatus === "disabled"
        ? "disabled"
        : "active"
      : verdict === "pending"
        ? baseStatus === "active"
          ? "active"
          : "pending"
        : baseStatus === "active"
          ? "active"
          : "rejected";
  await db
    .update(hostedSite)
    .set({
      primaryDomain: primary,
      // A rejected update keeps the old version live, runtime included.
      phpVersion:
        verdict === "reject" && existing ? existing.phpVersion : phpVersion,
      mysqlVersion:
        verdict === "reject" && existing ? existing.mysqlVersion : mysqlVersion,
      status: status as "active" | "pending" | "rejected" | "disabled",
      reviewReason: verdict === "pass" ? null : reason || "内容审核未通过",
      sizeBytes: verdict === "reject" && existing ? existing.sizeBytes : total,
      fileCount:
        verdict === "reject" && existing
          ? existing.fileCount
          : collected.length,
      updatedAt: now,
    })
    .where(eq(hostedSite.id, siteId));
  if (verdict === "pending") {
    // Bind the manual-review queue entry to this exact staging tree.
    await metaSet(env, `staged:${slug}`, {
      publishId,
      contentHash,
      ownerId: user.id,
      at: Date.now(),
    } satisfies StagedPublish).catch(() => undefined);
    await notifyManualReview(env, slug, user.email || user.id, detail);
  } else {
    await metaDelete(env, `staged:${slug}`).catch(() => undefined);
  }
  if (verdict === "pass" || verdict === "reject") {
    await purgeDistribution(env, slug);
  }
  return json({
    verdict,
    category,
    reason,
    slug,
    publishId,
    contentHash,
    primaryDomain: primary,
    phpVersion:
      verdict === "reject" && existing ? existing.phpVersion : phpVersion,
    mysqlVersion,
    url: primaryUrl(slug, primary),
    status,
  });
}

async function ownSite(user: SessionUser, env: Env, slug: string) {
  const db = getDb(env);
  const row = await db.query.hostedSite.findFirst({
    where: eq(hostedSite.slug, slug),
  });
  if (!row || row.ownerId !== user.id) return null;
  return row;
}

/**
 * One-click WordPress: the origin installs the official package
 * directly (checksum-verified), so nothing passes the publish
 * file-count/byte caps or per-file moderation. The site still
 * counts toward the plan's site limit; its files do not count
 * toward the file quota (sizeBytes stays 0). Only a fresh slug:
 * installing over an existing site would destroy it.
 */
async function handleInstallWordpress(
  user: SessionUser,
  env: Env,
  request: Request,
): Promise<Response> {
  const charge = await chargeRate(
    `hosting-publish:${user.id}`,
    PUBLISH_PER_HOUR,
    "1h",
  );
  if (!charge.allowed && !charge.unavailable) {
    return fail(`操作太频繁了，每小时最多 ${PUBLISH_PER_HOUR} 次。`, 429);
  }
  const parsed = await readJsonCapped(request, SMALL_BODY_CAP);
  if (!parsed.ok) return fail(parsed.message, parsed.status);
  const body = parsed.body;
  const slug = str(body.slug).toLowerCase().trim();
  const primary = parsePrimaryDomain(body.primaryDomain);
  const err = slugError(slug, primary === "de5");
  if (err) return fail(err);
  const input = parseWpInstall(body);
  if (typeof input === "string") return fail(input);
  const phpVersion =
    "phpVersion" in body ? parsePhpVersion(body.phpVersion) : undefined;
  if (phpVersion === null) {
    return fail(`PHP 版本不合法，可选 ${PHP_VERSIONS.join(" / ")}。`);
  }
  const db = getDb(env);
  const existing = await db.query.hostedSite.findFirst({
    where: eq(hostedSite.slug, slug),
  });
  if (existing) {
    return fail(
      existing.ownerId === user.id
        ? "这个站点已存在，先删除再安装 WordPress。"
        : "这个前缀已被占用，换一个吧。",
      409,
    );
  }
  if (cooldownBlocks(await slugCooldown(env, slug), user.id, Date.now())) {
    return fail("这个前缀刚被删除，冷却期内不能重新注册，换一个吧。", 409);
  }
  const benefits = await planBenefits(env, user.id);
  const holder = crypto.randomUUID();
  if (!(await acquireLock(env, `lock:slug:${slug}`, holder, 10 * 60_000))) {
    return fail("这个站点正在发布或安装中，稍后再试。", 409);
  }
  try {
    const nowMs = Date.now();
    const row = isTidbConfigured(env)
      ? await tidbRawQuery(
          env,
          `INSERT INTO hosted_site
             (slug, owner_id, status, review_reason, size_bytes, file_count,
              views, primary_domain, created_at, updated_at,
              php_version, mysql_version)
           SELECT ?, ?, 'pending', NULL, 0, 0, 0, ?, ?, ?, ?, ?
           WHERE (SELECT COUNT(*) FROM hosted_site WHERE owner_id = ?) < ?`,
          [
            slug,
            user.id,
            primary,
            nowMs,
            nowMs,
            phpVersion ?? DEFAULT_PHP_VERSION,
            DEFAULT_MYSQL_VERSION,
            user.id,
            benefits.hosting.sites,
          ],
        )
          .then(({ insertId, affectedRows }) =>
            affectedRows > 0 ? { id: insertId } : null,
          )
          .catch(() => null)
      : await env.DB.prepare(
          `INSERT INTO hosted_site
         (slug, owner_id, status, review_reason, size_bytes, file_count,
          views, primary_domain, created_at, updated_at,
          php_version, mysql_version)
       SELECT ?1, ?2, 'pending', NULL, 0, 0, 0, ?3, ?4, ?4, ?5, ?6
       WHERE (SELECT COUNT(*) FROM hosted_site WHERE owner_id = ?2) < ?7
       RETURNING id`,
        )
          .bind(
            slug,
            user.id,
            primary,
            nowMs,
            phpVersion ?? DEFAULT_PHP_VERSION,
            DEFAULT_MYSQL_VERSION,
            benefits.hosting.sites,
          )
          .first<{ id: number }>()
          .catch(() => null);
    if (!row) {
      return fail(
        `当前套餐最多 ${benefits.hosting.sites} 个站点，先删掉一个再安装。`,
        409,
      );
    }
    const siteUrl = primaryUrl(slug, primary).replace(/\/$/, "");
    const res = await originCall(
      env,
      "install-wordpress",
      {
        slug,
        ownerId: user.id,
        primaryDomain: primary,
        phpVersion: phpVersion ?? DEFAULT_PHP_VERSION,
        siteUrl,
        dbQuotaBytes: benefits.hosting.dbBytes,
        planExpiresAt: benefits.expiresAt,
        ...input,
      },
      300_000,
    );
    if (res.status !== 200) {
      await db
        .delete(hostedSite)
        .where(eq(hostedSite.id, row.id))
        .catch(() => undefined);
      return fail(
        typeof res.data.error === "string"
          ? res.data.error
          : "WordPress 安装失败，稍后再试。",
        res.status === 400 || res.status === 409 ? res.status : 503,
      );
    }
    const version = str(res.data.version);
    const fileCount = typeof res.data.files === "number" ? res.data.files : 0;
    await db
      .update(hostedSite)
      .set({
        status: "active",
        reviewReason: null,
        fileCount,
        updatedAt: new Date(),
      })
      .where(eq(hostedSite.id, row.id));
    await metaSet(env, `app:${slug}`, {
      app: "wordpress",
      version,
      at: Date.now(),
    }).catch(() => undefined);
    await db.insert(moderationLog).values({
      slug,
      ownerId: user.id,
      verdict: "pass",
      category: "normal",
      detail: `WordPress ${version} 一键安装（官方包校验后源站直装）`,
    });
    await purgeDistribution(env, slug);
    return json({
      ok: true,
      app: "wordpress",
      version,
      slug,
      url: primaryUrl(slug, primary),
      adminUrl: `${siteUrl}/wp-admin/`,
    });
  } finally {
    await releaseLock(env, `lock:slug:${slug}`, holder);
  }
}

async function handleDelete(
  user: SessionUser,
  env: Env,
  request: Request,
): Promise<Response> {
  const parsedBody = await readJsonCapped(request, SMALL_BODY_CAP);
  if (!parsedBody.ok) return fail(parsedBody.message, parsedBody.status);
  const body = parsedBody.body;
  const slug = str(body.slug).toLowerCase();
  const row = await ownSite(user, env, slug);
  if (!row) return fail("站点不存在。", 404);
  const holder = crypto.randomUUID();
  if (!(await acquireLock(env, `lock:slug:${slug}`, holder, 2 * 60_000))) {
    return fail("这个站点正在发布或审核中，稍后再删。", 409);
  }
  try {
    const res = await originCall(env, "delete", { slug });
    if (res.status !== 200) return fail("删除失败，稍后再试。", 503);
    const db = getDb(env);
    await db.delete(hostedSite).where(eq(hostedSite.id, row.id));
    await recordSlugCooldown(env, slug, row.ownerId).catch(() => undefined);
    await metaDelete(env, `staged:${slug}`).catch(() => undefined);
    await metaDelete(env, `app:${slug}`).catch(() => undefined);
    await purgeDistribution(env, slug);
    return json({ ok: true });
  } finally {
    await releaseLock(env, `lock:slug:${slug}`, holder);
  }
}

const DOMAIN_RE =
  /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

async function handleDomain(
  user: SessionUser,
  env: Env,
  request: Request,
  action: string,
): Promise<Response> {
  const parsedBody = await readJsonCapped(request, SMALL_BODY_CAP);
  if (!parsedBody.ok) return fail(parsedBody.message, parsedBody.status);
  const body = parsedBody.body;
  const slug = str(body.slug).toLowerCase();
  const row = await ownSite(user, env, slug);
  if (!row) return fail("站点不存在。", 404);
  const db = getDb(env);
  if (action === "domain-remove") {
    await originCall(env, "domain", { slug, domain: null });
    await originChallenge(env, slug, "", "");
    await originCall(env, "ssl-config", { slug, forceHttps: false });
    await db.delete(hostedSiteCert).where(eq(hostedSiteCert.siteId, row.id));
    await db
      .update(hostedSite)
      .set({ customDomain: null, domainStatus: null, updatedAt: new Date() })
      .where(eq(hostedSite.id, row.id));
    return json({ ok: true });
  }
  if (action === "domain") {
    const domain = str(body.domain).toLowerCase().trim();
    // Owner domains (every zone the owner controls, incl. subdomains)
    // can never be bound: see OWNER_DOMAINS in hosting-guard.
    if (!DOMAIN_RE.test(domain) || isOwnerDomain(domain)) {
      return fail("域名格式不对，填你自己的域名，如 www.example.com。");
    }
    const taken = await db.query.hostedSite.findFirst({
      where: and(
        eq(hostedSite.customDomain, domain),
        ne(hostedSite.id, row.id),
      ),
    });
    if (taken) return fail("这个域名已被其他站点绑定。", 409);
    try {
      await db
        .update(hostedSite)
        .set({
          customDomain: domain,
          domainStatus: "pending_dns",
          updatedAt: new Date(),
        })
        .where(eq(hostedSite.id, row.id));
    } catch {
      // custom_domain unique index: a concurrent bind won the race.
      return fail("这个域名已被其他站点绑定。", 409);
    }
    return json({
      ok: true,
      domain,
      domainStatus: "pending_dns",
      instruction: `在你的域名 DNS 里添加 TXT 记录：_chengbuwan-hosting.${domain} → chengbuwan-site=${slug}，然后回来点「验证解析」。验证通过后再把域名 CNAME 到 cl-gl47eb973f.gcorecdn.com。`,
    });
  }
  // domain-verify: ownership via TXT record. Do NOT ask users to point
  // the domain at the de5 hosting domain: Cloudflare does not serve
  // Hosts that are not onboarded to a zone (error 1001 / TLS failure).
  // Custom domains go through Gcore CDN instead (CNAME to the Gcore
  // edge domain, per-domain resource, free Let's Encrypt).
  if (!row.customDomain) return fail("先填写要绑定的域名。");
  if (isOwnerDomain(row.customDomain)) {
    return fail("这个域名不能绑定，填你自己的域名。");
  }
  let points = false;
  try {
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(`_chengbuwan-hosting.${row.customDomain}`)}&type=TXT`,
      { headers: { accept: "application/dns-json" } },
    );
    const data = (await res.json()) as {
      Answer?: Array<{ data?: string }>;
    };
    points = (data.Answer ?? []).some(
      (a) =>
        (a.data ?? "").replace(/"/g, "").trim() === `chengbuwan-site=${slug}`,
    );
  } catch {
    points = false;
  }
  if (!points) {
    return json({
      ok: false,
      domainStatus: "pending_dns",
      message: `还没查到 TXT 记录 _chengbuwan-hosting.${row.customDomain} → chengbuwan-site=${slug}，DNS 生效可能要等几分钟。不要改域名现有解析指向。`,
    });
  }
  // Ownership proven: sync the Host map to the origin. Custom domains
  // are served via Gcore CDN (resource provisioned per domain, user
  // CNAMEs to the account edge domain); status stays
  // pending_activation until provisioning + certificate complete.
  await originCall(env, "domain", { slug, domain: row.customDomain });
  const status =
    row.domainStatus === "active" ? "active" : "pending_activation";
  await db
    .update(hostedSite)
    .set({ domainStatus: status, updatedAt: new Date() })
    .where(eq(hostedSite.id, row.id));
  return json({
    ok: true,
    domainStatus: status,
    message:
      status === "active"
        ? "域名已生效。"
        : "所有权验证通过。最后一步：把域名 CNAME 到 cl-gl47eb973f.gcorecdn.com，系统自动开通并签发免费 HTTPS 证书，约 15 分钟生效。",
  });
}

/**
 * One CA order attempt, rate-charged BEFORE the order is placed:
 * per user, per site and per domain daily buckets (the domain bucket
 * also stops multi-account quota burn against one name), on top of
 * the failure backoff inside startSslIssuance. Fail-closed when the
 * limiter is unreachable — a delayed cert beats a burned CA quota.
 */
async function attemptSslIssuance(
  user: SessionUser,
  env: Env,
  row: { id: number; customDomain: string },
  slug: string,
): Promise<{ ok: boolean; message: string; status: number }> {
  const buckets: Array<[string, number]> = [
    [`hosting-ssl-user:${user.id}`, 10],
    [`hosting-ssl-site:${row.id}`, 3],
    [`hosting-ssl-domain:${row.customDomain}`, 3],
  ];
  for (const [name, capacity] of buckets) {
    const charge = await chargeRate(name, capacity, "24h");
    if (charge.unavailable) {
      return {
        ok: false,
        message: "SSL 服务暂时不可用，稍后再试。",
        status: 503,
      };
    }
    if (!charge.allowed) {
      const hours = Math.max(1, Math.ceil(charge.retryAfterMs / 3600_000));
      return {
        ok: false,
        message: `证书申请太频繁了，约 ${hours} 小时后再试（CA 有签发限额）。`,
        status: 429,
      };
    }
  }
  await originCall(env, "domain", { slug, domain: row.customDomain });
  const result = await startSslIssuance(
    env,
    { id: row.id, slug, customDomain: row.customDomain },
    (s2, token, content) => originChallenge(env, s2, token, content),
  );
  return {
    ok: result.ok,
    message: result.message,
    status: result.ok ? 200 : result.retryAfterMs ? 429 : 502,
  };
}

async function handleSsl(
  user: SessionUser,
  env: Env,
  request: Request,
  action: string,
): Promise<Response> {
  const parsedBody = await readJsonCapped(request, SMALL_BODY_CAP);
  if (!parsedBody.ok) return fail(parsedBody.message, parsedBody.status);
  const body = parsedBody.body;
  const slug = str(body.slug).toLowerCase();
  const row = await ownSite(user, env, slug);
  if (!row) return fail("站点不存在。", 404);
  const db = getDb(env);
  if (action === "ssl-disable") {
    await originChallenge(env, slug, "", "");
    await originCall(env, "ssl-config", { slug, forceHttps: false });
    await db.delete(hostedSiteCert).where(eq(hostedSiteCert.siteId, row.id));
    return json({ ok: true, ...sslPayload(null) });
  }
  if (!row.customDomain) return fail("先绑定自己的域名再启用 SSL。");
  if (isOwnerDomain(row.customDomain)) {
    return fail("这个域名不能绑定，填你自己的域名。");
  }
  if (action === "ssl-enable") {
    const existing = await getCert(env, row.id);
    if (
      existing?.enabled &&
      existing.domain === row.customDomain &&
      (existing.status === "issued" ||
        existing.status === "issuing" ||
        existing.status === "pending_dns")
    ) {
      // Already in flight: no new CA order, no rate charge.
      return json({ ok: true, ...sslPayload(existing) });
    }
    const result = await attemptSslIssuance(
      user,
      env,
      { id: row.id, customDomain: row.customDomain },
      slug,
    );
    const cert = await getCert(env, row.id);
    return json(
      { ok: result.ok, message: result.message, ...sslPayload(cert) },
      result.status,
    );
  }
  if (action === "ssl-status") {
    let cert = await getCert(env, row.id);
    if (
      cert &&
      cert.enabled &&
      cert.domain === row.customDomain &&
      (cert.status === "challenge" || cert.status === "pending_dns") &&
      cert.challengeToken &&
      !cert.challengeToken.startsWith("_acme-challenge.")
    ) {
      // Legacy http-01 order: restart as dns-01, through the same
      // rate charge + backoff as an explicit ssl-enable.
      await attemptSslIssuance(
        user,
        env,
        { id: row.id, customDomain: row.customDomain },
        slug,
      );
      cert = await getCert(env, row.id);
    } else if (
      cert &&
      (cert.status === "challenge" ||
        cert.status === "issuing" ||
        cert.status === "pending_dns")
    ) {
      // Poll at most once a minute per site: the panel may refresh
      // freely, freessl/CA check calls may not be hammered.
      const lastPoll = await metaGet<{ at: number }>(env, `ssl_poll:${row.id}`);
      if (!lastPoll || Date.now() - lastPoll.at >= 60_000) {
        await metaSet(env, `ssl_poll:${row.id}`, { at: Date.now() }).catch(
          () => undefined,
        );
        await pollSslIssuance(env, cert);
        cert = await getCert(env, row.id);
      }
    }
    return json({ ok: true, ...sslPayload(cert) });
  }
  // ssl-force: only after issuance; user explicitly confirms in panel.
  const cert = await getCert(env, row.id);
  if (!cert || cert.status !== "issued") {
    return fail("证书签发好之后才能开启强制 SSL。");
  }
  const force = body.forceHttps === true;
  await db
    .update(hostedSiteCert)
    .set({ forceHttps: force, updatedAt: new Date() })
    .where(eq(hostedSiteCert.siteId, row.id));
  await originCall(env, "ssl-config", { slug, forceHttps: force });
  return json({ ok: true, ...sslPayload({ ...cert, forceHttps: force }) });
}

async function handleDb(
  user: SessionUser,
  env: Env,
  action: string,
): Promise<Response> {
  const benefits = await planBenefits(env, user.id);
  const res = await originCall(
    env,
    action === "db-reset-password" ? "db-reset-password" : "db-ensure",
    {
      ownerId: user.id,
      dbQuotaBytes: benefits.hosting.dbBytes,
      planExpiresAt: benefits.expiresAt,
    },
  );
  if (res.status !== 200) {
    return fail(
      typeof res.data.error === "string" ? res.data.error : "数据库操作失败。",
      503,
    );
  }
  return json({
    host: "127.0.0.1",
    port: 3307,
    name: res.data.db,
    user: res.data.user,
    password: res.data.password,
    sizeBytes: res.data.size,
    maxDbBytes: benefits.hosting.dbBytes,
    readonly: res.data.readonly === true,
    note: "数据库只允许站点 PHP 本机连接（127.0.0.1:3307），不开放远程连接。",
  });
}

async function handleSiteSettings(
  user: SessionUser,
  env: Env,
  request: Request,
): Promise<Response> {
  const parsedBody = await readJsonCapped(request, SMALL_BODY_CAP);
  if (!parsedBody.ok) return fail(parsedBody.message, parsedBody.status);
  const body = parsedBody.body;
  const slug = str(body.slug).toLowerCase();
  const row = await ownSite(user, env, slug);
  if (!row) return fail("站点不存在。", 404);
  const payload: Record<string, unknown> = { slug };
  if ("rootDir" in body) payload.rootDir = str(body.rootDir);
  if ("extensions" in body) {
    if (!Array.isArray(body.extensions)) return fail("extensions 不合法。");
    payload.extensions = body.extensions.filter(
      (e): e is string => typeof e === "string",
    );
  }
  const phpVersion =
    "phpVersion" in body ? parsePhpVersion(body.phpVersion) : undefined;
  if (phpVersion === null) {
    return fail(`PHP 版本不合法，可选 ${PHP_VERSIONS.join(" / ")}。`);
  }
  if (phpVersion) payload.phpVersion = phpVersion;
  // Origin first: the DB only records a switch the origin accepted,
  // so a failed switch never leaves panel and runtime disagreeing.
  const res = await originCall(env, "site-settings", payload, 20_000);
  if (res.status !== 200) {
    return fail(
      str(res.data.error) || "设置失败，稍后再试。",
      res.status || 502,
    );
  }
  const appliedPhp =
    parsePhpVersion(res.data.phpVersion) ??
    phpVersion ??
    parsePhpVersion(row.phpVersion) ??
    DEFAULT_PHP_VERSION;
  if (phpVersion) {
    const db = getDb(env);
    await db
      .update(hostedSite)
      .set({ phpVersion: appliedPhp, updatedAt: new Date() })
      .where(eq(hostedSite.id, row.id));
  }
  return json({
    ok: true,
    rootDir: res.data.rootDir ?? "",
    extensions: res.data.extensions ?? [],
    phpVersion: appliedPhp,
    mysqlVersion: parseMysqlVersion(row.mysqlVersion) ?? DEFAULT_MYSQL_VERSION,
  });
}

/** Origin refusal -> panel status: client errors pass, the rest 503. */
function originFail(data: Record<string, unknown>, status: number): Response {
  return fail(
    str(data.error) || "欧洲服务器暂时连不上，稍后再试。",
    [400, 404, 413].includes(status) ? status : 503,
  );
}

/**
 * File list / preview for the panel's file tab. Ownership is checked
 * here; the origin additionally scopes by ownerId. Preview content
 * travels as JSON data only (json() sets Cache-Control: no-store)
 * and the panel renders it escaped.
 */
async function handleFiles(
  user: SessionUser,
  env: Env,
  request: Request,
  action: "files" | "file-preview",
): Promise<Response> {
  const parsedBody = await readJsonCapped(request, SMALL_BODY_CAP);
  if (!parsedBody.ok) return fail(parsedBody.message, parsedBody.status);
  const body = parsedBody.body;
  const slug = str(body.slug).toLowerCase();
  const row = await ownSite(user, env, slug);
  if (!row) return fail("站点不存在。", 404);
  if (action === "files") {
    const res = await originCall(
      env,
      "file-list",
      { slug, ownerId: user.id },
      20_000,
    );
    if (res.status !== 200) return originFail(res.data, res.status);
    const files = (Array.isArray(res.data.files) ? res.data.files : [])
      .filter(
        (f): f is { path: string; size?: unknown } =>
          Boolean(f) &&
          typeof f === "object" &&
          typeof (f as { path?: unknown }).path === "string",
      )
      .map((f) => ({
        path: f.path,
        size: typeof f.size === "number" ? f.size : 0,
      }));
    return json({ ok: true, slug, files });
  }
  const path = parsePreviewPath(body.path);
  if (!path) return fail("文件路径不合法。");
  const res = await originCall(
    env,
    "file-preview",
    { slug, ownerId: user.id, path },
    20_000,
  );
  if (res.status !== 200) return originFail(res.data, res.status);
  const kind = ["text", "image", "pdf", "binary"].includes(str(res.data.kind))
    ? str(res.data.kind)
    : "binary";
  return json({
    ok: true,
    slug,
    path,
    kind,
    size: typeof res.data.size === "number" ? res.data.size : 0,
    truncated: res.data.truncated === true,
    mime: str(res.data.mime),
    content: typeof res.data.content === "string" ? res.data.content : "",
    ...(typeof res.data.reason === "string" && res.data.reason
      ? { reason: res.data.reason }
      : {}),
  });
}

/**
 * Online editor load: full text of one editable file. Ownership is
 * checked here and again at the origin; binary suffixes never open.
 */
async function handleFileEdit(
  user: SessionUser,
  env: Env,
  request: Request,
): Promise<Response> {
  const parsedBody = await readJsonCapped(request, SMALL_BODY_CAP);
  if (!parsedBody.ok) return fail(parsedBody.message, parsedBody.status);
  const body = parsedBody.body;
  const slug = str(body.slug).toLowerCase();
  const row = await ownSite(user, env, slug);
  if (!row) return fail("站点不存在。", 404);
  const path = parseEditablePath(body.path);
  if (!path) return fail("这个文件不支持在线编辑。");
  const res = await originCall(
    env,
    "file-read",
    { slug, ownerId: user.id, path },
    20_000,
  );
  if (res.status !== 200) return originFail(res.data, res.status);
  return json({
    ok: true,
    slug,
    path,
    size: typeof res.data.size === "number" ? res.data.size : 0,
    content: typeof res.data.content === "string" ? res.data.content : "",
  });
}

/**
 * Online editor save (edit / create / delete one file). The live
 * tree is exported from the origin, the single edit applied, and
 * the result republished through publishLocked — the exact upload
 * chain: same rate charge, quota reservation, keyword prescreen,
 * model review, manual queue and cache purge. A pending/rejected
 * verdict keeps the old version live; nothing here writes live
 * files directly.
 */
async function handleFileSave(
  user: SessionUser,
  env: Env,
  request: Request,
): Promise<Response> {
  const charge = await chargeRate(
    `hosting-publish:${user.id}`,
    PUBLISH_PER_HOUR,
    "1h",
  );
  if (!charge.allowed) {
    if (!charge.unavailable) {
      return fail(
        `发布太频繁了，每小时最多 ${PUBLISH_PER_HOUR} 次，稍后再试。`,
        429,
      );
    }
    const db0 = getDb(env);
    const recent = await db0.query.moderationLog.findMany({
      where: and(
        eq(moderationLog.ownerId, user.id),
        gte(moderationLog.createdAt, new Date(Date.now() - 3600_000)),
      ),
    });
    if (recent.length >= PUBLISH_PER_HOUR) {
      return fail(
        `发布太频繁了，每小时最多 ${PUBLISH_PER_HOUR} 次，稍后再试。`,
        429,
      );
    }
  }
  const benefits = await planBenefits(env, user.id);
  const parsed = await readJsonCapped(
    request,
    publishBodyCap(benefits.hosting.fileBytes),
  );
  if (!parsed.ok) return fail(parsed.message, parsed.status);
  const body = parsed.body;
  const slug = str(body.slug).toLowerCase().trim();
  const row = await ownSite(user, env, slug);
  if (!row) return fail("站点不存在。", 404);
  const deleting = body.delete === true;
  // Deleting may target any published file; editing/creating only
  // editable text paths.
  const path = deleting
    ? parsePreviewPath(body.path)
    : parseEditablePath(body.path);
  if (!path) {
    return fail(deleting ? "文件路径不合法。" : "这个文件不支持在线编辑。");
  }
  const content = deleting
    ? null
    : typeof body.content === "string"
      ? body.content
      : null;
  if (!deleting && content === null) return fail("内容为空。");
  if (
    content !== null &&
    new TextEncoder().encode(content).length > benefits.hosting.fileBytes
  ) {
    return fail(`文件超过套餐上限（${mb(benefits.hosting.fileBytes)}）。`);
  }

  const publishId = crypto.randomUUID();
  const userLock = `lock:publish-user:${user.id}`;
  const slugLock = `lock:slug:${slug}`;
  if (!(await acquireLock(env, userLock, publishId, 10 * 60_000))) {
    return fail("上一次发布还在进行中，等它完成再发。", 409);
  }
  try {
    if (!(await acquireLock(env, slugLock, publishId, 10 * 60_000))) {
      return fail("这个站点正在发布或审核中，稍后再试。", 409);
    }
    try {
      const exported = await originCall(
        env,
        "file-export",
        { slug, ownerId: user.id, maxBytes: benefits.hosting.fileBytes },
        60_000,
      );
      if (exported.status !== 200) {
        return originFail(exported.data, exported.status);
      }
      const rawFiles = Array.isArray(exported.data.files)
        ? exported.data.files
        : [];
      const current: PublishFile[] = [];
      for (const raw of rawFiles) {
        if (!raw || typeof raw !== "object") continue;
        const entry = raw as { path?: unknown; contentB64?: unknown };
        if (typeof entry.path !== "string") continue;
        const data =
          typeof entry.contentB64 === "string"
            ? base64ToBytes(entry.contentB64)
            : null;
        if (!data) return fail("读取站点文件失败，稍后再试。", 503);
        current.push({ path: entry.path, data });
      }
      const edited = applyFileEdit(current, path, content);
      if (typeof edited === "string") return fail(edited, 404);
      const invalid = validateFiles(edited, benefits.hosting.fileBytes);
      if (invalid) return fail(invalid);
      const total = edited.reduce((sum, f) => sum + f.data.length, 0);
      const { contentHash, manifest } = await contentManifest(edited);
      return await publishLocked({
        user,
        env,
        slug,
        primary: parsePrimaryDomain(row.primaryDomain),
        phpVersion: parsePhpVersion(row.phpVersion) ?? DEFAULT_PHP_VERSION,
        mysqlVersion:
          parseMysqlVersion(row.mysqlVersion) ?? DEFAULT_MYSQL_VERSION,
        benefits,
        collected: edited,
        total,
        publishId,
        contentHash,
        hashByPath: new Map(manifest.map((m) => [m.path, m.sha256])),
      });
    } finally {
      await releaseLock(env, slugLock, publishId);
    }
  } finally {
    await releaseLock(env, userLock, publishId);
  }
}

// ------------------------------------------------------------------ admin
async function handleAdmin(
  user: SessionUser,
  env: Env,
  request: Request,
  action: string,
  url: URL,
): Promise<Response> {
  if (user.role !== "admin") return fail("需要管理员权限。", 403);
  const db = getDb(env);
  if (action === "admin/sites") {
    const search = (url.searchParams.get("search") ?? "").toLowerCase();
    const status = url.searchParams.get("status") ?? "";
    const rows = await db.query.hostedSite.findMany({
      orderBy: desc(hostedSite.updatedAt),
      limit: 200,
    });
    const owners = new Map<string, { name: string; email: string }>();
    const bannedOwners = new Set<string>();
    for (const row of rows) {
      if (!owners.has(row.ownerId)) {
        const owner = await db.query.user.findFirst({
          where: eq(userTable.id, row.ownerId),
          columns: {
            name: true,
            email: true,
            banned: true,
            banExpires: true,
          },
        });
        owners.set(row.ownerId, {
          name: owner?.name ?? "",
          email: owner?.email ?? row.ownerId,
        });
        if (
          owner?.banned &&
          !(owner.banExpires && owner.banExpires.getTime() < Date.now())
        ) {
          bannedOwners.add(row.ownerId);
        }
      }
    }
    // Ban linkage, lazy half: a banned owner's still-live sites are
    // disabled (origin + purge) the next time an admin looks, even
    // before the ban entry point calls disableSitesForBannedUser.
    for (const ownerId of bannedOwners) {
      const live = rows.filter(
        (r) =>
          r.ownerId === ownerId &&
          r.status !== "disabled" &&
          r.status !== "rejected",
      );
      if (live.length > 0) {
        await disableSitesForBannedUser(env, ownerId).catch(() => 0);
        for (const r of live) r.status = "disabled";
      }
    }
    const items = rows
      .filter(
        (r) =>
          (!status || r.status === status) &&
          (!search ||
            r.slug.includes(search) ||
            (owners.get(r.ownerId)?.email ?? "").includes(search) ||
            (r.customDomain ?? "").includes(search)),
      )
      .map((r) => ({
        ...sitePayload(r),
        ownerName: owners.get(r.ownerId)?.name ?? "",
        ownerEmail: owners.get(r.ownerId)?.email ?? "",
      }));
    return json({
      items,
      pendingCount: rows.filter((r) => r.status === "pending").length,
    });
  }
  if (action === "admin/moderation-log") {
    const rows = await db.query.moderationLog.findMany({
      orderBy: desc(moderationLog.createdAt),
      limit: 100,
    });
    return json({
      items: rows.map((r) => ({
        id: r.id,
        slug: r.slug,
        verdict: r.verdict,
        category: r.category,
        detail: r.detail,
        createdAt: r.createdAt.getTime(),
      })),
    });
  }
  const parsedBody = await readJsonCapped(request, SMALL_BODY_CAP);
  if (!parsedBody.ok) return fail(parsedBody.message, parsedBody.status);
  const body = parsedBody.body;
  const slug = str(body.slug).toLowerCase();
  const row = await db.query.hostedSite.findFirst({
    where: eq(hostedSite.slug, slug),
  });
  if (!row) return fail("站点不存在。", 404);
  // Serialize against an in-flight publish/review of the same slug.
  const holder = crypto.randomUUID();
  if (!(await acquireLock(env, `lock:slug:${slug}`, holder, 2 * 60_000))) {
    return fail("这个站点正在发布或审核中，稍后再试。", 409);
  }
  try {
    return await handleAdminLocked(env, action, body, slug, row);
  } finally {
    await releaseLock(env, `lock:slug:${slug}`, holder);
  }
}

async function handleAdminLocked(
  env: Env,
  action: string,
  body: Record<string, unknown>,
  slug: string,
  row: typeof hostedSite.$inferSelect,
): Promise<Response> {
  const db = getDb(env);
  if (action === "admin/set-status") {
    const status = body.status === "disabled" ? "disabled" : "active";
    const res = await originCall(env, "set-status", { slug, status });
    if (res.status !== 200) return fail("操作失败，稍后再试。", 503);
    await db
      .update(hostedSite)
      .set({ status, updatedAt: new Date() })
      .where(eq(hostedSite.id, row.id));
    if (status === "disabled") {
      await metaDelete(env, `staged:${slug}`).catch(() => undefined);
    }
    await purgeDistribution(env, slug);
    return json({ ok: true, status });
  }
  if (action === "admin/delete") {
    const res = await originCall(env, "delete", { slug });
    if (res.status !== 200) return fail("删除失败，稍后再试。", 503);
    await db.delete(hostedSite).where(eq(hostedSite.id, row.id));
    await recordSlugCooldown(env, slug, row.ownerId).catch(() => undefined);
    await metaDelete(env, `staged:${slug}`).catch(() => undefined);
    await purgeDistribution(env, slug);
    return json({ ok: true });
  }
  if (action === "admin/review") {
    const approve = body.approve === true;
    // Bind the decision to the exact staged tree that was queued;
    // an origin that enforces the binding refuses a stale decision
    // if a newer publish replaced the staging tree meanwhile.
    const staged = await stagedPublish(env, slug);
    const res = await originCall(env, "review-decision", {
      slug,
      approve,
      ...(staged
        ? { publishId: staged.publishId, contentHash: staged.contentHash }
        : {}),
    });
    if (res.status !== 200) {
      return fail(
        typeof res.data.error === "string" ? res.data.error : "操作失败。",
        503,
      );
    }
    const status = approve
      ? row.status === "disabled"
        ? "disabled"
        : "active"
      : row.status === "active"
        ? "active"
        : "rejected";
    await db
      .update(hostedSite)
      .set({
        status,
        reviewReason: approve ? null : "人工审核未通过",
        updatedAt: new Date(),
      })
      .where(eq(hostedSite.id, row.id));
    await db.insert(moderationLog).values({
      slug,
      ownerId: row.ownerId,
      verdict: approve ? "manual-pass" : "manual-reject",
      category: "manual",
      detail: staged
        ? `管理员人工审核 [publish=${staged.publishId} hash=${staged.contentHash.slice(0, 16)}]`
        : "管理员人工审核",
    });
    await metaDelete(env, `staged:${slug}`).catch(() => undefined);
    await purgeDistribution(env, slug);
    return json({ ok: true, status });
  }
  if (action === "admin/domain-activate") {
    if (!row.customDomain) return fail("该站点没有绑定域名。");
    if (isOwnerDomain(row.customDomain)) {
      return fail("站长域名不能作为自定义域名激活。");
    }
    await originCall(env, "domain", { slug, domain: row.customDomain });
    await db
      .update(hostedSite)
      .set({ domainStatus: "active", updatedAt: new Date() })
      .where(eq(hostedSite.id, row.id));
    return json({ ok: true, domainStatus: "active" });
  }
  return fail("未知操作。", 404);
}

// ------------------------------------------------------------------ entry
export async function handleHosting(
  request: Request,
  env: Env,
): Promise<Response> {
  const url = new URL(request.url);
  const action = url.pathname.replace(/^\/api\/hosting\/?/, "");

  if (action === "tunnel-register") {
    const token = serverEnv(env).AI_STORE_TOKEN;
    if (!token || request.headers.get("authorization") !== `Bearer ${token}`) {
      return fail("unauthorized", 401);
    }
    const parsedTunnel = await readJsonCapped(request, SMALL_BODY_CAP);
    if (!parsedTunnel.ok) return fail("bad request", parsedTunnel.status);
    const tunnel = str(parsedTunnel.body.url);
    if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(tunnel)) {
      return fail("bad url");
    }
    const db = getDb(env);
    await db
      .insert(hostingMeta)
      .values({ key: "tunnel_url", value: tunnel, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: hostingMeta.key,
        set: { value: tunnel, updatedAt: new Date() },
      });
    return json({ ok: true });
  }

  if (action === "cert-sync" && request.method === "GET") {
    const token = serverEnv(env).FREESSL_INTERNAL_TOKEN;
    if (!token || request.headers.get("x-internal-token") !== token) {
      return fail("unauthorized", 401);
    }
    const db = getDb(env);
    const rows = await db.query.hostedSiteCert.findMany();
    const certs = [];
    for (const cert of rows) {
      if (!cert.enabled || cert.status !== "issued" || !cert.certPem) continue;
      certs.push({
        domain: cert.domain,
        certPem: cert.certPem,
        keyPem: cert.keyEnc ? await decryptText(env, cert.keyEnc) : null,
        forceHttps: cert.forceHttps,
        expiresAt: cert.expiresAt?.getTime() ?? null,
      });
    }
    return json({ ok: true, certs });
  }

  const user = await requireUser(request, env);
  if (user instanceof Response) return user;

  if (action === "me" && request.method === "GET") return handleMe(user, env);
  if (action === "check-slug" && request.method === "GET") {
    return handleCheckSlug(user, env, url);
  }
  if (action === "publish" && request.method === "POST") {
    return handlePublish(user, env, request);
  }
  if (action === "install-wordpress" && request.method === "POST") {
    return handleInstallWordpress(user, env, request);
  }
  if (action === "delete" && request.method === "POST") {
    return handleDelete(user, env, request);
  }
  if (
    ["domain", "domain-verify", "domain-remove"].includes(action) &&
    request.method === "POST"
  ) {
    return handleDomain(user, env, request, action);
  }
  if (
    ["ssl-enable", "ssl-disable", "ssl-status", "ssl-force"].includes(action) &&
    request.method === "POST"
  ) {
    return handleSsl(user, env, request, action);
  }
  if (action === "site-settings" && request.method === "POST") {
    return handleSiteSettings(user, env, request);
  }
  if (
    (action === "files" || action === "file-preview") &&
    request.method === "POST"
  ) {
    return handleFiles(user, env, request, action);
  }
  if (action === "file-edit" && request.method === "POST") {
    return handleFileEdit(user, env, request);
  }
  if (action === "file-save" && request.method === "POST") {
    return handleFileSave(user, env, request);
  }
  if (
    ["db-ensure", "db-reset-password"].includes(action) &&
    request.method === "POST"
  ) {
    return handleDb(user, env, action);
  }
  if (action.startsWith("admin/")) {
    return handleAdmin(user, env, request, action, url);
  }
  return fail("未知操作。", 404);
}
