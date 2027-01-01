import { and, eq, gt, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  sslAcmeAccount,
  sslAcmeOrder,
  sslSecret,
} from "@/lib/db/tidb/ssl.table";
import { serverEnv } from "@/lib/env/server.env";

/**
 * ACME issuance inside the blog Worker, ported from the standalone
 * freessl Worker (retired 2026-12-25). The blog is the ACME client:
 * account keys, orders, challenges and issued chains live in blog D1
 * (ssl_acme_account / ssl_acme_order); secrets at rest are AES-GCM
 * encrypted with a key derived from FREESSL_INTERNAL_TOKEN, which now
 * serves as the SSL internal/encryption root. ZeroSSL's API key was
 * transferred worker-to-worker into ssl_secret (encrypted); env vars
 * override it when set.
 */

const UA = "chengbuwan-blog-ssl/1.0";
const te = new TextEncoder();

export const ACME_CATALOG = {
  letsencrypt: {
    label: "Let's Encrypt",
    directory: "https://acme-v02.api.letsencrypt.org/directory",
    eab: false,
  },
  zerossl: {
    label: "ZeroSSL",
    directory: "https://acme.zerossl.com/v2/DV90/directory",
    eab: true,
  },
} as const;
export type AcmeCa = keyof typeof ACME_CATALOG;

// --- encoding / crypto helpers (ported from freessl crypto.js) ---

function b64urlEncode(input: Uint8Array | ArrayBuffer): string {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let bin = "";
  const CHUNK = 32768;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function strToB64url(str: string): string {
  return b64urlEncode(te.encode(str));
}

async function sha256B64url(str: string): Promise<string> {
  return b64urlEncode(await crypto.subtle.digest("SHA-256", te.encode(str)));
}

async function aesKey(env: Env): Promise<CryptoKey> {
  const secret = serverEnv(env).FREESSL_INTERNAL_TOKEN ?? "";
  if (!secret) throw new Error("SSL 服务未配置。");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    te.encode(`blog-ssl-acme:${secret}`),
  );
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

export async function acmeEncryptText(env: Env, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await aesKey(env),
      te.encode(text),
    ),
  );
  return `${b64urlEncode(iv)}.${b64urlEncode(ct)}`;
}

export async function acmeDecryptText(env: Env, blob: string): Promise<string> {
  const dot = blob.indexOf(".");
  if (dot < 0) throw new Error("密文格式错误");
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b64urlDecode(blob.slice(0, dot)) },
    await aesKey(env),
    b64urlDecode(blob.slice(dot + 1)),
  );
  return new TextDecoder().decode(pt);
}

// --- DER helpers (ported from freessl der.js) ---

interface Tlv {
  tag: number;
  start: number;
  end: number;
  next: number;
}

function readTLV(buf: Uint8Array, pos: number): Tlv {
  const tag = buf[pos];
  let p = pos + 1;
  let len = buf[p++];
  if (len & 128) {
    const n = len & 127;
    if (n === 0 || n > 4) throw new Error("DER 长度字段无效");
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[p++];
  }
  if (p + len > buf.length) throw new Error("DER 数据不完整");
  return { tag, start: p, end: p + len, next: p + len };
}

function derChildren(buf: Uint8Array, start: number, end: number): Tlv[] {
  const out: Tlv[] = [];
  let pos = start;
  while (pos < end) {
    const t = readTLV(buf, pos);
    out.push(t);
    pos = t.next;
  }
  return out;
}

function pemToDer(pem: string): Uint8Array {
  const b64 = String(pem)
    .replace(/-----(BEGIN|END)[^-]*-----/g, "")
    .replace(/\s+/g, "");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeOid(buf: Uint8Array, start: number, end: number): string {
  const first = buf[start];
  let s = `${Math.floor(first / 40)}.${first % 40}`;
  let val = 0;
  for (let i = start + 1; i < end; i++) {
    val = val * 128 + (buf[i] & 127);
    if (!(buf[i] & 128)) {
      s += `.${val}`;
      val = 0;
    }
  }
  return s;
}

function ascii(buf: Uint8Array, start: number, end: number): string {
  let s = "";
  for (let i = start; i < end; i++) s += String.fromCharCode(buf[i]);
  return s;
}

export function extractSansFromCsr(der: Uint8Array): string[] {
  const req = derChildren(der, 0, der.length)[0];
  if (!req || req.tag !== 48) throw new Error("CSR 格式无效");
  const top = derChildren(der, req.start, req.end);
  if (top.length < 1 || top[0].tag !== 48) {
    throw new Error("CSR 缺少 certificationRequestInfo");
  }
  const cri = derChildren(der, top[0].start, top[0].end);
  if (cri.length < 4) throw new Error("CSR 缺少属性字段");
  const sans: string[] = [];
  for (const a of derChildren(der, cri[3].start, cri[3].end)) {
    if (a.tag !== 48) continue;
    const parts = derChildren(der, a.start, a.end);
    if (
      parts.length < 2 ||
      decodeOid(der, parts[0].start, parts[0].end) !== "1.2.840.113549.1.9.14"
    ) {
      continue;
    }
    for (const s of derChildren(der, parts[1].start, parts[1].end)) {
      for (const ext of derChildren(der, s.start, s.end)) {
        const ep = derChildren(der, ext.start, ext.end);
        if (
          ep.length < 2 ||
          decodeOid(der, ep[0].start, ep[0].end) !== "2.5.29.17"
        ) {
          continue;
        }
        for (const octet of ep.slice(1)) {
          if (octet.tag !== 4) continue;
          for (const gnSeq of derChildren(der, octet.start, octet.end)) {
            for (const gn of derChildren(der, gnSeq.start, gnSeq.end)) {
              if (gn.tag === 130) {
                sans.push(ascii(der, gn.start, gn.end).toLowerCase());
              }
            }
          }
        }
      }
    }
  }
  if (!sans.length) throw new Error("CSR 中没有 SAN 域名");
  return sans;
}

function parseAsn1Time(s: string): Date | null {
  const m = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?Z?$/.exec(s);
  if (!m) return null;
  const yy = parseInt(m[1], 10);
  const year = yy >= 50 ? 1900 + yy : 2000 + yy;
  return new Date(
    Date.UTC(
      year,
      parseInt(m[2], 10) - 1,
      parseInt(m[3], 10),
      parseInt(m[4], 10),
      parseInt(m[5], 10),
      parseInt(m[6] || "0", 10),
    ),
  );
}

export function parseNotAfterFromPem(pem: string): Date | null {
  try {
    const begin = pem.indexOf("-----BEGIN CERTIFICATE-----");
    const end = pem.indexOf("-----END CERTIFICATE-----");
    if (begin < 0 || end < 0) return null;
    const der = pemToDer(
      pem.slice(begin, end + "-----END CERTIFICATE-----".length),
    );
    const root = derChildren(der, 0, der.length)[0];
    const cert = derChildren(der, root.start, root.end);
    const tbs = derChildren(der, cert[0].start, cert[0].end);
    for (const node of tbs) {
      if (node.tag !== 48) continue;
      const kids = derChildren(der, node.start, node.end);
      const isTime = (t: Tlv) => t.tag === 23 || t.tag === 24;
      if (kids.length === 2 && isTime(kids[0]) && isTime(kids[1])) {
        return parseAsn1Time(ascii(der, kids[1].start, kids[1].end));
      }
    }
  } catch {
    // fall through
  }
  return null;
}

// --- ACME client (ported from freessl acme.js) ---

interface AcmeDirectory {
  newNonce: string;
  newAccount: string;
  newOrder: string;
}

interface AccountJwk {
  kty: string;
  crv: string;
  x: string;
  y: string;
  d?: string;
}

interface AcmeContext {
  env: Env;
  ca: AcmeCa;
  dir: AcmeDirectory;
  account: { jwk: AccountJwk; key: CryptoKey; kid: string };
  thumbprint: string;
}

const dirCache = new Map<string, AcmeDirectory>();
const eabCache = new Map<string, { kid: string; hmac: string }>();
const noncePools = new Map<string, string[]>();

async function storedSecret(env: Env, key: string): Promise<string | null> {
  try {
    const db = getDb(env);
    const row = await db.query.sslSecret.findFirst({
      where: eq(sslSecret.key, key),
    });
    if (!row) return null;
    return await acmeDecryptText(env, row.valueEnc);
  } catch {
    return null;
  }
}

export async function acmeCaAvailable(env: Env, ca: string): Promise<boolean> {
  const c = ACME_CATALOG[ca as AcmeCa];
  if (!c) return false;
  if (!serverEnv(env).FREESSL_INTERNAL_TOKEN) return false;
  if (!c.eab) return true;
  const e = serverEnv(env);
  if (e.ZEROSSL_API_KEY || (e.ZEROSSL_EAB_KID && e.ZEROSSL_EAB_HMAC_KEY)) {
    return true;
  }
  // An existing migrated ZeroSSL account needs no fresh EAB.
  const db = getDb(env);
  const account = await db.query.sslAcmeAccount
    .findFirst({
      where: eq(sslAcmeAccount.id, ca),
      columns: { id: true },
    })
    .catch(() => null);
  if (account) return true;
  return !!(await storedSecret(env, "zerossl_api_key"));
}

export async function acmeStatus(env: Env) {
  const cas = await Promise.all(
    Object.entries(ACME_CATALOG).map(async ([id, c]) => ({
      id,
      label: c.label,
      available: await acmeCaAvailable(env, id).catch(() => false),
      staging: false,
      eab_required: c.eab,
    })),
  );
  return { cas, limits: { max_domains: 10, rate_limit_daily: 20 } };
}

async function ensureEab(
  env: Env,
  ca: AcmeCa,
): Promise<{ kid: string; hmac: string } | null> {
  if (eabCache.has(ca)) return eabCache.get(ca) ?? null;
  let eab: { kid: string; hmac: string } | null = null;
  if (ca === "zerossl") {
    const e = serverEnv(env);
    if (e.ZEROSSL_EAB_KID && e.ZEROSSL_EAB_HMAC_KEY) {
      eab = { kid: e.ZEROSSL_EAB_KID, hmac: e.ZEROSSL_EAB_HMAC_KEY };
    } else {
      const apiKey =
        e.ZEROSSL_API_KEY ?? (await storedSecret(env, "zerossl_api_key"));
      if (apiKey) {
        const res = await fetch(
          `https://api.zerossl.com/acme/eab-credentials?access_key=${encodeURIComponent(apiKey)}`,
          { method: "POST", headers: { "User-Agent": UA } },
        );
        const data = (await res.json().catch(() => null)) as {
          success?: boolean | number;
          eab_kid?: string;
          eab_hmac_key?: string;
          error?: string;
          error_code?: string;
        } | null;
        if (
          data &&
          (data.success === true || data.success === 1) &&
          data.eab_kid &&
          data.eab_hmac_key
        ) {
          eab = { kid: data.eab_kid, hmac: data.eab_hmac_key };
        } else {
          throw new Error(
            `通过 ZeroSSL API 获取 EAB 失败：${data?.error || data?.error_code || `HTTP ${res.status}`}`,
          );
        }
      }
    }
  }
  if (eab) eabCache.set(ca, eab);
  return eab;
}

async function loadDirectory(ca: AcmeCa): Promise<AcmeDirectory> {
  const url = ACME_CATALOG[ca].directory;
  const cached = dirCache.get(url);
  if (cached) return cached;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`无法获取 ACME 目录（HTTP ${res.status}）`);
  const dir = (await res.json()) as AcmeDirectory;
  if (!dir.newNonce || !dir.newAccount || !dir.newOrder) {
    throw new Error("ACME 目录响应异常");
  }
  dirCache.set(url, dir);
  return dir;
}

function nonceBucket(newNonce: string): string[] {
  const origin = new URL(newNonce).origin;
  if (!noncePools.has(origin)) noncePools.set(origin, []);
  return noncePools.get(origin) as string[];
}

async function popNonce(dir: AcmeDirectory): Promise<string> {
  const cached = nonceBucket(dir.newNonce).pop();
  if (cached) return cached;
  const res = await fetch(dir.newNonce, {
    method: "HEAD",
    headers: { "User-Agent": UA },
  });
  const nonce = res.headers.get("replay-nonce");
  if (!nonce) throw new Error("无法获取 ACME anti-replay nonce");
  return nonce;
}

interface AcmeResponse {
  status: number;
  headers: Headers;
  json: Record<string, unknown> | null;
  text: string;
}

function acmeError(out: AcmeResponse): Error {
  const j = out.json;
  const msg =
    j && (j.detail || j.type)
      ? String(j.detail || j.type)
      : `ACME 请求失败（HTTP ${out.status}）`;
  return new Error(msg);
}

async function acmePost(
  url: string,
  opts: {
    key: CryptoKey;
    kid?: string | null;
    jwk?: AccountJwk;
    payload: unknown;
    nonce: string;
  },
): Promise<AcmeResponse> {
  const header: Record<string, unknown> = {
    alg: "ES256",
    nonce: opts.nonce,
    url,
  };
  if (opts.kid) header.kid = opts.kid;
  else if (opts.jwk) {
    header.jwk = {
      kty: opts.jwk.kty,
      crv: opts.jwk.crv,
      x: opts.jwk.x,
      y: opts.jwk.y,
    };
  }
  const protectedB64 = strToB64url(JSON.stringify(header));
  const payloadB64 =
    opts.payload === null ? "" : strToB64url(JSON.stringify(opts.payload));
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    opts.key,
    te.encode(`${protectedB64}.${payloadB64}`),
  );
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/jose+json", "User-Agent": UA },
    body: JSON.stringify({
      protected: protectedB64,
      payload: payloadB64,
      signature: b64urlEncode(sig),
    }),
  });
  const replay = res.headers.get("replay-nonce");
  if (replay) {
    try {
      nonceBucket(url).push(replay);
    } catch {
      // ignore
    }
  }
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // certificate download is PEM text
  }
  return { status: res.status, headers: res.headers, json, text };
}

async function post(
  ctx: AcmeContext,
  url: string,
  payload: unknown,
): Promise<AcmeResponse> {
  let last: AcmeResponse | null = null;
  for (let i = 0; i < 3; i++) {
    const nonce = await popNonce(ctx.dir);
    const out = await acmePost(url, {
      key: ctx.account.key,
      kid: ctx.account.kid,
      payload,
      nonce,
    });
    last = out;
    const type = out.json?.type;
    if (
      out.status >= 400 &&
      typeof type === "string" &&
      type.endsWith("badNonce")
    ) {
      continue;
    }
    if (out.status >= 400) throw acmeError(out);
    return out;
  }
  throw acmeError(last as AcmeResponse);
}

async function importAccountKey(jwk: AccountJwk): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "jwk",
    jwk as JsonWebKey,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

async function ensureAccount(
  env: Env,
  ca: AcmeCa,
  dir: AcmeDirectory,
): Promise<AcmeContext["account"]> {
  const db = getDb(env);
  const row = await db.query.sslAcmeAccount.findFirst({
    where: eq(sslAcmeAccount.id, ca),
  });
  if (row) {
    const jwk = JSON.parse(
      await acmeDecryptText(env, row.jwkEnc),
    ) as AccountJwk;
    return { jwk, key: await importAccountKey(jwk), kid: row.kid };
  }
  const needEab = ACME_CATALOG[ca].eab;
  const eab = needEab ? await ensureEab(env, ca) : null;
  if (needEab && !eab) {
    throw new Error("尚未配置 ZeroSSL 凭据，请联系站点管理员");
  }
  const kp = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = (await crypto.subtle.exportKey(
    "jwk",
    kp.privateKey,
  )) as AccountJwk;
  const payload: Record<string, unknown> = { termsOfServiceAgreed: true };
  const contact = serverEnv(env).ACME_CONTACT_EMAIL;
  if (contact) payload.contact = [`mailto:${contact}`];
  if (eab) {
    const pub = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
    const protectedB64 = strToB64url(
      JSON.stringify({ alg: "HS256", kid: eab.kid, url: dir.newAccount }),
    );
    const payloadB64 = strToB64url(JSON.stringify(pub));
    const hmacKey = await crypto.subtle.importKey(
      "raw",
      b64urlDecode(eab.hmac),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sig = await crypto.subtle.sign(
      "HMAC",
      hmacKey,
      te.encode(`${protectedB64}.${payloadB64}`),
    );
    payload.externalAccountBinding = {
      protected: protectedB64,
      payload: payloadB64,
      signature: b64urlEncode(sig),
    };
  }
  let out: AcmeResponse | null = null;
  for (let i = 0; i < 3; i++) {
    const nonce = await popNonce(dir);
    out = await acmePost(dir.newAccount, {
      key: kp.privateKey,
      kid: null,
      jwk,
      payload,
      nonce,
    });
    const type = out.json?.type;
    if (
      out.status >= 400 &&
      typeof type === "string" &&
      type.endsWith("badNonce")
    ) {
      continue;
    }
    break;
  }
  if (!out || out.status >= 400) throw acmeError(out as AcmeResponse);
  const kid = out.headers.get("Location");
  if (!kid) throw new Error("ACME 账户创建成功但未返回 Location");
  await db
    .insert(sslAcmeAccount)
    .values({
      id: ca,
      kid,
      jwkEnc: await acmeEncryptText(env, JSON.stringify(jwk)),
      createdAt: Date.now(),
    })
    .onConflictDoNothing();
  return { jwk, key: kp.privateKey, kid };
}

async function openContext(env: Env, ca: AcmeCa): Promise<AcmeContext> {
  const dir = await loadDirectory(ca);
  const account = await ensureAccount(env, ca, dir);
  const canon = `{"crv":"${account.jwk.crv}","kty":"${account.jwk.kty}","x":"${account.jwk.x}","y":"${account.jwk.y}"}`;
  return { env, ca, dir, account, thumbprint: await sha256B64url(canon) };
}

// --- orders (ported from freessl index.js order flow) ---

export interface AcmeChallengeInfo {
  domain: string;
  identifier: string;
  wildcard: boolean;
  authz_url: string;
  challenge_url: string;
  type: string;
  token: string;
  key_auth: string;
  dns_value: string | null;
  status: string;
  triggered: boolean;
  triggered_at?: number;
  error: string | null;
}

export type AcmeOrderRow = typeof sslAcmeOrder.$inferSelect;

export function publicAcmeOrder(row: AcmeOrderRow) {
  let domains: string[] = [];
  try {
    domains = JSON.parse(row.domains) as string[];
  } catch {
    domains = [];
  }
  return {
    id: row.id,
    ca: row.ca,
    ca_label: ACME_CATALOG[row.ca as AcmeCa]?.label ?? row.ca,
    domains,
    method: row.method,
    key_type: row.keyType,
    status: row.status,
    error: row.error,
    created_at: row.createdAt,
    issued_at: row.issuedAt,
    expires_at: row.expiresAt,
    has_cert: !!row.certChain,
    has_server_key: !!row.keyEnc,
  };
}

export function publicAcmeChallenges(
  authzInfo: AcmeChallengeInfo[],
  method: string,
) {
  return authzInfo.map((a) => {
    if (method === "dns01") {
      return {
        domain: a.domain,
        type: "TXT",
        name: `_acme-challenge.${a.identifier}`,
        value: a.dns_value ?? undefined,
        status: a.status,
        error: a.error,
      };
    }
    return {
      domain: a.domain,
      type: "HTTP",
      url: `http://${a.identifier}/.well-known/acme-challenge/${a.token}`,
      content: a.key_auth,
      status: a.status,
      error: a.error,
    };
  });
}

function parseAuthz(row: AcmeOrderRow): AcmeChallengeInfo[] {
  try {
    return JSON.parse(row.authzJson ?? "[]") as AcmeChallengeInfo[];
  } catch {
    return [];
  }
}

export async function loadAcmeOrder(
  env: Env,
  id: string,
): Promise<AcmeOrderRow | null> {
  const db = getDb(env);
  const row = await db.query.sslAcmeOrder.findFirst({
    where: eq(sslAcmeOrder.id, id),
  });
  return row ?? null;
}

function setEq(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

export async function createAcmeOrder(
  env: Env,
  input: {
    domains: string[];
    ca: AcmeCa;
    method: "dns01" | "http01";
    keyType: string;
    csrB64: string;
    saveKey?: boolean;
    keyPem?: string;
  },
): Promise<{
  order: ReturnType<typeof publicAcmeOrder>;
  challenges: ReturnType<typeof publicAcmeChallenges>;
}> {
  const { domains, ca, method, keyType } = input;
  if (!(await acmeCaAvailable(env, ca))) {
    throw new Error("该证书颁发机构尚未配置凭据，请联系站点管理员");
  }
  const csrB64 = input.csrB64
    .replace(/-----(BEGIN|END)[^-]*-----/g, "")
    .replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(csrB64) || csrB64.length < 100) {
    throw new Error("CSR 无效，请刷新页面重试");
  }
  let sans: string[];
  try {
    sans = extractSansFromCsr(pemToDer(csrB64));
  } catch (e) {
    throw new Error(
      `CSR 解析失败：${e instanceof Error ? e.message : String(e)}`,
    );
  }
  const wantWild = new Set(
    domains.filter((d) => d.startsWith("*.")).map((d) => d.slice(2)),
  );
  const wantPlain = new Set(domains.filter((d) => !d.startsWith("*.")));
  const gotWild = new Set(
    sans.filter((s) => s.startsWith("*.")).map((s) => s.slice(2)),
  );
  const gotPlain = new Set(sans.filter((s) => !s.startsWith("*.")));
  if (!setEq(wantWild, gotWild) || !setEq(wantPlain, gotPlain)) {
    throw new Error("CSR 与所填域名不匹配，请刷新页面重新申请");
  }
  const ctx = await openContext(env, ca);
  const identifiers = domains.map((d) => ({
    type: "dns",
    value: d.replace(/^\*\./, ""),
  }));
  const orderOut = await post(ctx, ctx.dir.newOrder, { identifiers });
  const orderUrl = orderOut.headers.get("Location");
  const orderBody = orderOut.json;
  if (!orderUrl || !orderBody) throw new Error("创建 ACME 订单失败");
  const type = method === "dns01" ? "dns-01" : "http-01";
  const authzUrls = (orderBody.authorizations ?? []) as string[];
  const azList = await Promise.all(
    authzUrls.map(async (azUrl) => ({
      azUrl,
      az: (await post(ctx, azUrl, null)).json as Record<string, unknown>,
    })),
  );
  const authzInfo: AcmeChallengeInfo[] = [];
  for (const { azUrl, az } of azList) {
    const identifier = az.identifier as { value?: string } | undefined;
    const base = identifier?.value;
    if (!base) throw new Error("ACME 授权响应异常");
    const wild = !!az.wildcard;
    const challenges = (az.challenges ?? []) as Array<{
      type: string;
      url: string;
      token: string;
    }>;
    const ch = challenges.find((c) => c.type === type);
    if (!ch) {
      throw new Error(
        `CA 未提供 ${method === "dns01" ? "DNS" : "HTTP"} 验证方式`,
      );
    }
    const keyAuth = `${ch.token}.${ctx.thumbprint}`;
    authzInfo.push({
      domain: wild ? `*.${base}` : base,
      identifier: base,
      wildcard: wild,
      authz_url: azUrl,
      challenge_url: ch.url,
      type,
      token: ch.token,
      key_auth: keyAuth,
      dns_value: method === "dns01" ? await sha256B64url(keyAuth) : null,
      status: typeof az.status === "string" ? az.status : "pending",
      triggered: false,
      error: null,
    });
  }
  const now = Date.now();
  const id = crypto.randomUUID();
  const keyEnc =
    input.saveKey && input.keyPem?.includes("PRIVATE KEY")
      ? await acmeEncryptText(env, input.keyPem)
      : null;
  const db = getDb(env);
  await db.insert(sslAcmeOrder).values({
    id,
    ca,
    domains: JSON.stringify(domains),
    method,
    keyType,
    status: "pending",
    orderUrl,
    finalizeUrl:
      typeof orderBody.finalize === "string" ? orderBody.finalize : null,
    authzJson: JSON.stringify(authzInfo),
    csr: csrB64,
    keyEnc,
    createdAt: now,
    updatedAt: now,
  });
  const row = (await loadAcmeOrder(env, id)) as AcmeOrderRow;
  return {
    order: publicAcmeOrder(row),
    challenges: publicAcmeChallenges(authzInfo, method),
  };
}

async function issueCert(
  env: Env,
  ctx: AcmeContext,
  row: AcmeOrderRow,
  orderObj: Record<string, unknown>,
  now: number,
): Promise<AcmeOrderRow> {
  const db = getDb(env);
  try {
    const out = await post(ctx, String(orderObj.certificate), null);
    if (!out.text.includes("BEGIN CERTIFICATE")) {
      throw new Error("下载证书失败");
    }
    const notAfter = parseNotAfterFromPem(out.text);
    await db
      .update(sslAcmeOrder)
      .set({
        status: "issued",
        certChain: out.text,
        issuedAt: now,
        expiresAt: notAfter ? notAfter.getTime() : now + 90 * 864e5,
        error: null,
        updatedAt: now,
      })
      .where(eq(sslAcmeOrder.id, row.id));
  } catch (e) {
    await db
      .update(sslAcmeOrder)
      .set({
        status: "processing",
        error: `证书下载中：${e instanceof Error ? e.message : String(e)}`,
        updatedAt: now,
      })
      .where(eq(sslAcmeOrder.id, row.id));
  }
  return (await loadAcmeOrder(env, row.id)) as AcmeOrderRow;
}

export async function checkAcmeOrder(
  env: Env,
  id: string,
): Promise<{
  order: ReturnType<typeof publicAcmeOrder>;
  challenges: ReturnType<typeof publicAcmeChallenges>;
} | null> {
  const row = await loadAcmeOrder(env, id);
  if (!row) return null;
  const authzInfo = parseAuthz(row);
  if (row.status === "issued" || row.status === "invalid") {
    return {
      order: publicAcmeOrder(row),
      challenges: publicAcmeChallenges(authzInfo, row.method),
    };
  }
  const db = getDb(env);
  const now = Date.now();
  const ctx = await openContext(env, row.ca as AcmeCa);
  let anyInvalid = false;
  let allValid = true;
  for (const a of authzInfo) {
    if (a.status === "valid") continue;
    let az: Record<string, unknown>;
    try {
      az = (await post(ctx, a.authz_url, null)).json as Record<string, unknown>;
    } catch (e) {
      a.error = e instanceof Error ? e.message : String(e);
      allValid = false;
      continue;
    }
    a.error = null;
    a.status = typeof az.status === "string" ? az.status : a.status;
    if (!a.triggered_at) a.triggered_at = now;
    const challenges = (az.challenges ?? []) as Array<{
      type: string;
      status: string;
      error?: { detail?: string; type?: string };
    }>;
    const ch = challenges.find((c) => c.type === a.type);
    const chPending = ch?.status === "pending";
    const chStuck =
      ch?.status === "processing" &&
      a.triggered_at &&
      now - a.triggered_at > 300_000;
    const shouldTrigger =
      a.status === "pending" &&
      ch &&
      (chPending || chStuck) &&
      (!a.triggered_at || now - a.triggered_at > 90_000);
    if (shouldTrigger) {
      try {
        await post(ctx, a.challenge_url, {});
        a.triggered_at = now;
        a.triggered = true;
      } catch (e) {
        a.error = e instanceof Error ? e.message : String(e);
        allValid = false;
        continue;
      }
    }
    if (az.status === "invalid") {
      a.error =
        ch?.error?.detail || ch?.error?.type || a.error || "域名验证失败";
      anyInvalid = true;
    }
    if (az.status !== "valid") allValid = false;
  }
  if (anyInvalid) {
    const errText = authzInfo
      .filter((a) => a.error)
      .map((a) => `${a.domain}: ${a.error}`)
      .join("；");
    await db
      .update(sslAcmeOrder)
      .set({
        status: "invalid",
        error: errText,
        authzJson: JSON.stringify(authzInfo),
        updatedAt: now,
      })
      .where(eq(sslAcmeOrder.id, id));
    const updated = (await loadAcmeOrder(env, id)) as AcmeOrderRow;
    return {
      order: publicAcmeOrder(updated),
      challenges: publicAcmeChallenges(authzInfo, row.method),
    };
  }
  if (!allValid) {
    await db
      .update(sslAcmeOrder)
      .set({ authzJson: JSON.stringify(authzInfo), updatedAt: now })
      .where(eq(sslAcmeOrder.id, id));
    const updated = (await loadAcmeOrder(env, id)) as AcmeOrderRow;
    return {
      order: publicAcmeOrder(updated),
      challenges: publicAcmeChallenges(authzInfo, row.method),
    };
  }
  // All authorizations valid: finalize.
  let orderObj: Record<string, unknown> | null = null;
  if (row.orderUrl) {
    try {
      orderObj = (await post(ctx, row.orderUrl, null)).json;
    } catch {
      orderObj = null;
    }
  }
  if (orderObj?.status === "processing") {
    await db
      .update(sslAcmeOrder)
      .set({ status: "processing", error: null, updatedAt: now })
      .where(eq(sslAcmeOrder.id, id));
    const updated = (await loadAcmeOrder(env, id)) as AcmeOrderRow;
    return { order: publicAcmeOrder(updated), challenges: [] };
  }
  if (orderObj?.status === "valid" && orderObj.certificate) {
    const updated = await issueCert(env, ctx, row, orderObj, now);
    return { order: publicAcmeOrder(updated), challenges: [] };
  }
  try {
    const csrB64url = (row.csr ?? "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    orderObj = (await post(ctx, row.finalizeUrl as string, { csr: csrB64url }))
      .json;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const transient =
      /not ready|rate limit|server internal|internal server|service unavailable|timeout|try again/i.test(
        message,
      );
    await db
      .update(sslAcmeOrder)
      .set(
        transient
          ? { error: `等待 CA 就绪：${message}`, updatedAt: now }
          : {
              status: "invalid",
              error: `签发失败：${message}`,
              updatedAt: now,
            },
      )
      .where(eq(sslAcmeOrder.id, id));
    const updated = (await loadAcmeOrder(env, id)) as AcmeOrderRow;
    return { order: publicAcmeOrder(updated), challenges: [] };
  }
  if (!orderObj || orderObj.status !== "valid" || !orderObj.certificate) {
    await db
      .update(sslAcmeOrder)
      .set({ status: "processing", error: null, updatedAt: now })
      .where(eq(sslAcmeOrder.id, id));
    const updated = (await loadAcmeOrder(env, id)) as AcmeOrderRow;
    return { order: publicAcmeOrder(updated), challenges: [] };
  }
  const updated = await issueCert(env, ctx, row, orderObj, now);
  return { order: publicAcmeOrder(updated), challenges: [] };
}

export async function getAcmeOrderView(env: Env, id: string) {
  const row = await loadAcmeOrder(env, id);
  if (!row) return null;
  return {
    order: publicAcmeOrder(row),
    challenges: publicAcmeChallenges(parseAuthz(row), row.method),
  };
}

export async function deleteAcmeOrder(env: Env, id: string): Promise<void> {
  const db = getDb(env);
  await db.delete(sslAcmeOrder).where(eq(sslAcmeOrder.id, id));
}

/** HTTP-01 challenge answer for /.well-known/acme-challenge/<token>. */
export async function serveAcmeHttpChallenge(
  env: Env,
  token: string,
): Promise<Response | null> {
  const db = getDb(env);
  const rows = await db.query.sslAcmeOrder
    .findMany({
      where: and(
        eq(sslAcmeOrder.method, "http01"),
        inArray(sslAcmeOrder.status, ["pending", "processing"]),
        gt(sslAcmeOrder.createdAt, Date.now() - 14 * 864e5),
      ),
      columns: { authzJson: true },
      limit: 200,
    })
    .catch(() => []);
  for (const row of rows) {
    let authz: AcmeChallengeInfo[] = [];
    try {
      authz = JSON.parse(row.authzJson ?? "[]") as AcmeChallengeInfo[];
    } catch {
      continue;
    }
    const hit = authz.find((a) => a.type === "http-01" && a.token === token);
    if (hit) {
      return new Response(hit.key_auth, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }
  }
  return null;
}

/** Daily cleanup, same retention as the old freessl cron. */
export async function runAcmeCleanup(env: Env): Promise<void> {
  const db = getDb(env);
  const now = Date.now();
  const rows = await db.query.sslAcmeOrder
    .findMany({
      columns: { id: true, status: true, expiresAt: true, createdAt: true },
    })
    .catch(() => []);
  const dead = rows
    .filter(
      (r) =>
        (r.status === "issued" && r.expiresAt && r.expiresAt < now - 864e5) ||
        (r.status === "invalid" && r.createdAt < now - 7 * 864e5) ||
        ((r.status === "pending" || r.status === "processing") &&
          r.createdAt < now - 3 * 3600e3),
    )
    .map((r) => r.id);
  for (const id of dead) await deleteAcmeOrder(env, id);
}

/**
 * One-time worker-to-worker import from the retired freessl Worker:
 * decrypted saved keys, ACME account JWKs and the ZeroSSL API key are
 * re-encrypted here. Guarded by the shared internal token; values are
 * never logged or echoed back (counts only).
 */
export async function importFreesslSecrets(
  env: Env,
  payload: {
    zerossl_api_key?: string;
    acme_accounts?: Array<{ ca: string; kid: string; jwk: AccountJwk }>;
    order_keys?: Record<string, string>;
  },
): Promise<{ accounts: number; keys: number; zerossl: boolean }> {
  const db = getDb(env);
  let accounts = 0;
  for (const acc of payload.acme_accounts ?? []) {
    if (!ACME_CATALOG[acc.ca as AcmeCa] || !acc.kid || !acc.jwk) continue;
    await db
      .insert(sslAcmeAccount)
      .values({
        id: acc.ca,
        kid: acc.kid,
        jwkEnc: await acmeEncryptText(env, JSON.stringify(acc.jwk)),
        createdAt: Date.now(),
      })
      .onConflictDoUpdate({
        target: sslAcmeAccount.id,
        set: {
          kid: acc.kid,
          jwkEnc: await acmeEncryptText(env, JSON.stringify(acc.jwk)),
        },
      });
    accounts++;
  }
  let keys = 0;
  for (const [orderId, keyPem] of Object.entries(payload.order_keys ?? {})) {
    if (!keyPem.includes("PRIVATE KEY")) continue;
    const updated = await db
      .update(sslAcmeOrder)
      .set({ keyEnc: await acmeEncryptText(env, keyPem) })
      .where(eq(sslAcmeOrder.id, orderId))
      .returning({ id: sslAcmeOrder.id });
    if (updated.length) keys++;
  }
  let zerossl = false;
  if (payload.zerossl_api_key) {
    await db
      .insert(sslSecret)
      .values({
        key: "zerossl_api_key",
        valueEnc: await acmeEncryptText(env, payload.zerossl_api_key),
        updatedAt: Date.now(),
      })
      .onConflictDoUpdate({
        target: sslSecret.key,
        set: {
          valueEnc: await acmeEncryptText(env, payload.zerossl_api_key),
          updatedAt: Date.now(),
        },
      });
    zerossl = true;
  }
  return { accounts, keys, zerossl };
}
