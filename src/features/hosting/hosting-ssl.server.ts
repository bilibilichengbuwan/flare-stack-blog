import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { hostedSite, hostedSiteCert } from "@/lib/db/schema/hosting.table";
import { serverEnv } from "@/lib/env/server.env";
import {
  edgeOneApplyFreeCert,
  edgeOneCertState,
  edgeOneConfigured,
} from "./hosting-edgeone.server";

/**
 * Custom-domain SSL via the owner's freessl service (ACME client Worker).
 * Flow: panel generates key+CSR -> freessl order (http-01) -> challenge
 * token/content registered on the Altare origin, which materializes
 * .well-known/acme-challenge/<token> in the site dir and serves it ->
 * freessl check triggers CA validation -> issued cert polled back and
 * stored here (private key AES-GCM encrypted in D1). The TLS
 * termination machine (pending) pulls domain->cert mapping through the
 * internal cert-sync endpoint; until it exists status reads "issued"
 * and the panel says HTTPS takes effect once it is connected.
 */

const FREESSL_BASE = "https://freessl.chengbuwan.com";

export type SslStatus =
  | "none"
  | "pending_dns"
  | "challenge"
  | "issuing"
  | "issued"
  | "failed";

const te = new TextEncoder();

function b64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}
function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// --- CSR (EC P-256, SAN) — same DER approach as freessl cert-crypto ---
function derLen(len: number): number[] {
  if (len < 128) return [len];
  const bytes: number[] = [];
  let l = len;
  while (l > 0) {
    bytes.unshift(l & 0xff);
    l = Math.floor(l / 256);
  }
  return [0x80 | bytes.length, ...bytes];
}
function tlv(tag: number, content: Uint8Array): Uint8Array<ArrayBuffer> {
  const head = [tag, ...derLen(content.length)];
  const out = new Uint8Array(head.length + content.length);
  out.set(head, 0);
  out.set(content, head.length);
  return out;
}
function concat(...args: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(args.reduce((n, a) => n + a.length, 0));
  let off = 0;
  for (const a of args) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}
function oid(str: string): Uint8Array<ArrayBuffer> {
  const parts = str.split(".").map(Number);
  const out = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i];
    const tmp = [v & 0x7f];
    v = Math.floor(v / 128);
    while (v > 0) {
      tmp.unshift((v & 0x7f) | 0x80);
      v = Math.floor(v / 128);
    }
    out.push(...tmp);
  }
  return tlv(0x06, new Uint8Array(out));
}

async function createCsrAndKey(
  domain: string,
): Promise<{ csrB64: string; keyPem: string }> {
  const kp = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const name = tlv(
    0x30,
    tlv(0x31, tlv(0x30, concat(oid("2.5.4.3"), tlv(0x0c, te.encode(domain))))),
  );
  const spki = new Uint8Array(
    await crypto.subtle.exportKey("spki", kp.publicKey),
  );
  const sanList = tlv(0x30, tlv(0x82, te.encode(domain)));
  const extensions = tlv(
    0x30,
    tlv(0x30, concat(oid("2.5.29.17"), tlv(0x04, sanList))),
  );
  const attributes = tlv(
    0xa0,
    tlv(0x30, concat(oid("1.2.840.113549.1.9.14"), tlv(0x31, extensions))),
  );
  const cri = tlv(0x30, concat(tlv(0x02, new Uint8Array([0])), name, spki, attributes));
  const raw = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      kp.privateKey,
      cri,
    ),
  );
  const derInt = (bytes: Uint8Array) => {
    let i = 0;
    while (i < bytes.length - 1 && bytes[i] === 0) i++;
    let v = bytes.slice(i);
    if (v[0] & 0x80) v = concat(new Uint8Array([0]), v);
    return tlv(0x02, v);
  };
  const sig = tlv(
    0x30,
    concat(derInt(raw.slice(0, 32)), derInt(raw.slice(32))),
  );
  const alg = tlv(
    0x30,
    concat(oid("1.2.840.10045.4.3.2"), tlv(0x05, new Uint8Array(0))),
  );
  const csrDer = tlv(
    0x30,
    concat(cri, alg, tlv(0x03, concat(new Uint8Array([0]), sig))),
  );
  const pkcs8 = new Uint8Array(
    await crypto.subtle.exportKey("pkcs8", kp.privateKey),
  );
  const keyPem = `-----BEGIN PRIVATE KEY-----\n${b64(pkcs8).replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----`;
  return { csrB64: b64(csrDer), keyPem };
}

// --- private-key encryption at rest (key derived from internal token) ---
async function aesKey(env: Env): Promise<CryptoKey> {
  const secret = serverEnv(env).FREESSL_INTERNAL_TOKEN ?? "";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    te.encode(`hosting-ssl-key:${secret}`),
  );
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
async function encryptText(env: Env, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await aesKey(env),
      te.encode(text),
    ),
  );
  return `${b64(iv)}.${b64(ct)}`;
}
export async function decryptText(env: Env, blob: string): Promise<string> {
  const [iv, ct] = blob.split(".");
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(iv) },
    await aesKey(env),
    unb64(ct),
  );
  return new TextDecoder().decode(pt);
}

// --- freessl internal API ---
async function freessl(
  env: Env,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const token = serverEnv(env).FREESSL_INTERNAL_TOKEN;
  if (!token) return { status: 503, data: { error: "SSL 服务未配置。" } };
  try {
    const res = await fetch(`${FREESSL_BASE}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        "x-internal-token": token,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const data = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    return { status: res.status, data };
  } catch {
    return { status: 503, data: { error: "SSL 服务暂时连不上。" } };
  }
}

type CertRow = typeof hostedSiteCert.$inferSelect;

export function sslPayload(row: CertRow | null | undefined) {
  if (!row) {
    return {
      sslEnabled: false,
      sslStatus: "none" as SslStatus,
      sslExpiresAt: null,
      forceHttps: false,
      sslError: null,
    };
  }
  return {
    sslEnabled: row.enabled,
    sslStatus: row.status as SslStatus,
    sslExpiresAt: row.expiresAt?.getTime() ?? null,
    forceHttps: row.forceHttps,
    sslError: row.error,
  };
}

async function upsertCert(
  env: Env,
  siteId: number,
  values: Partial<typeof hostedSiteCert.$inferInsert>,
) {
  const db = getDb(env);
  await db
    .insert(hostedSiteCert)
    .values({ siteId, domain: "", ...values, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: hostedSiteCert.siteId,
      set: { ...values, updatedAt: new Date() },
    });
}

export async function getCert(env: Env, siteId: number) {
  const db = getDb(env);
  return db.query.hostedSiteCert.findFirst({
    where: eq(hostedSiteCert.siteId, siteId),
  });
}


/** Is the ACME challenge file reachable via the custom domain itself?
 *  If DNS still points at the user's old server the CA can never
 *  validate; surface pending_dns instead of a stuck "issuing". */
async function challengeReachable(
  domain: string,
  token: string,
  content: string,
): Promise<boolean> {
  try {
    const res = await fetch(
      `http://${domain}/.well-known/acme-challenge/${token}`,
      { signal: AbortSignal.timeout(10_000), redirect: "follow" },
    );
    if (!res.ok) return false;
    return (await res.text()).trim() === content.trim();
  } catch {
    return false;
  }
}
const PENDING_DNS_MSG =
  "域名还没解析到本站，证书无法验证。请把域名 CNAME 解析到 chengbuwan.de5.net，生效后点刷新状态，系统会自动继续签发。";

/**
 * Start (or restart) issuance for a site's custom domain.
 * originChallenge registers/clears the verification file on Altare.
 */
export async function startSslIssuance(
  env: Env,
  site: { id: number; slug: string; customDomain: string },
  originChallenge: (
    slug: string,
    token: string,
    content: string,
  ) => Promise<boolean>,
): Promise<{ ok: boolean; status: SslStatus; message: string }> {
  // Domains inside our EdgeOne zone: API applies + deploys the free
  // cert with automatic validation. Other custom domains: freessl.
  if (
    edgeOneConfigured(env) &&
    (site.customDomain === "chengbuwan.xyz" ||
      site.customDomain.endsWith(".chengbuwan.xyz"))
  ) {
    const applied = await edgeOneApplyFreeCert(env, site.customDomain);
    await upsertCert(env, site.id, {
      domain: site.customDomain,
      enabled: true,
      status: applied.ok ? "issuing" : "failed",
      freesslOrderId: "edgeone",
      error: applied.ok ? null : (applied.error ?? "EdgeOne 申请失败。"),
    });
    return applied.ok
      ? { ok: true, status: "issuing", message: "已通过 API 申请免费证书，签发中。" }
      : { ok: false, status: "failed", message: applied.error ?? "EdgeOne 申请失败。" };
  }
  const { csrB64, keyPem } = await createCsrAndKey(site.customDomain);
  const order = await freessl(env, "POST", "/api/orders", {
    domains: [site.customDomain],
    ca: "letsencrypt",
    method: "http01",
    key_type: "ec256",
    csr_b64: csrB64,
  });
  const orderObj = order.data.order as { id?: string } | undefined;
  const challenges = (order.data.challenges ?? []) as Array<{
    url?: string;
    content?: string;
  }>;
  if (order.status !== 200 || !orderObj?.id || !challenges[0]?.content) {
    const message =
      typeof order.data.error === "string"
        ? order.data.error
        : "SSL 下单失败，稍后再试。";
    await upsertCert(env, site.id, {
      domain: site.customDomain,
      enabled: true,
      status: "failed",
      error: message,
    });
    return { ok: false, status: "failed", message };
  }
  const token = (challenges[0].url ?? "").split("/").pop() ?? "";
  const placed = await originChallenge(
    site.slug,
    token,
    challenges[0].content,
  );
  await upsertCert(env, site.id, {
    domain: site.customDomain,
    enabled: true,
    status: placed ? "challenge" : "failed",
    freesslOrderId: orderObj.id,
    challengeToken: token,
    challengeContent: challenges[0].content,
    keyEnc: await encryptText(env, keyPem),
    certPem: null,
    expiresAt: null,
    error: placed ? null : "验证文件创建失败，稍后再试。",
  });
  if (!placed) {
    return { ok: false, status: "failed", message: "验证文件创建失败。" };
  }
  if (!(await challengeReachable(site.customDomain, token, challenges[0].content))) {
    await upsertCert(env, site.id, {
      status: "pending_dns",
      error: PENDING_DNS_MSG,
    });
    return { ok: true, status: "pending_dns", message: PENDING_DNS_MSG };
  }
  // Trigger CA validation now; issuance completes via polling.
  await freessl(env, "POST", `/api/orders/${orderObj.id}/check`);
  await upsertCert(env, site.id, { status: "issuing" });
  return {
    ok: true,
    status: "issuing",
    message: "验证文件已自动创建，证书签发中，通常几分钟。",
  };
}

/** Poll freessl for one cert row; store the cert when issued. */
export async function pollSslIssuance(
  env: Env,
  cert: CertRow,
): Promise<SslStatus> {
  if (cert.freesslOrderId === "edgeone") {
    const state = await edgeOneCertState(env, cert.domain);
    const deployed =
      state.found &&
      state.mode === "eofreecert" &&
      /deploy|valid|normal|issued|success/i.test(state.status ?? "");
    if (deployed) {
      const expires = state.expireTime ? Date.parse(state.expireTime) : NaN;
      await upsertCert(env, cert.siteId, {
        status: "issued",
        expiresAt: Number.isNaN(expires) ? null : new Date(expires),
        error: null,
      });
      return "issued";
    }
    if (state.error) {
      await upsertCert(env, cert.siteId, {
        status: "failed",
        error: state.error,
      });
      return "failed";
    }
    return "issuing";
  }
  if (!cert.freesslOrderId) return cert.status as SslStatus;
  if (cert.challengeToken && cert.challengeContent) {
    const reachable = await challengeReachable(
      cert.domain,
      cert.challengeToken,
      cert.challengeContent,
    );
    if (!reachable) {
      if (cert.status !== "pending_dns") {
        await upsertCert(env, cert.siteId, {
          status: "pending_dns",
          error: PENDING_DNS_MSG,
        });
      }
      return "pending_dns";
    }
    if (cert.status === "pending_dns") {
      await upsertCert(env, cert.siteId, { status: "issuing", error: null });
    }
  }
  const check = await freessl(
    env,
    "POST",
    `/api/orders/${cert.freesslOrderId}/check`,
  );
  const order = check.data.order as
    | { status?: string; error?: string; expires_at?: number }
    | undefined;
  if (!order) return cert.status as SslStatus;
  if (order.status === "issued") {
    const token = serverEnv(env).FREESSL_INTERNAL_TOKEN ?? "";
    const res = await fetch(
      `${FREESSL_BASE}/api/orders/${cert.freesslOrderId}/cert`,
      {
        headers: { "x-internal-token": token },
        signal: AbortSignal.timeout(30_000),
      },
    ).catch(() => null);
    const pem = res?.ok ? await res.text() : "";
    if (pem.includes("BEGIN CERTIFICATE")) {
      await upsertCert(env, cert.siteId, {
        status: "issued",
        certPem: pem,
        expiresAt: order.expires_at ? new Date(order.expires_at) : null,
        error: null,
      });
      return "issued";
    }
    return "issuing";
  }
  if (order.status === "invalid") {
    await upsertCert(env, cert.siteId, {
      status: "failed",
      error: order.error || "域名验证失败，确认解析已指向本站后重试。",
    });
    return "failed";
  }
  return "issuing";
}

/** Daily cron: poll in-flight orders, renew certs expiring within 21d. */
export async function runSslMaintenance(
  env: Env,
  originChallenge: (
    slug: string,
    token: string,
    content: string,
  ) => Promise<boolean>,
): Promise<void> {
  const db = getDb(env);
  const rows = await db.query.hostedSiteCert.findMany();
  const now = Date.now();
  for (const cert of rows) {
    if (!cert.enabled) continue;
    try {
      if (cert.status === "challenge" || cert.status === "issuing") {
        await pollSslIssuance(env, cert);
      } else if (
        cert.status === "issued" &&
        cert.expiresAt &&
        cert.expiresAt.getTime() - now < 21 * 864e5
      ) {
        const site = await db.query.hostedSite.findFirst({
          where: eq(hostedSite.id, cert.siteId),
        });
        if (site?.customDomain === cert.domain) {
          await startSslIssuance(
            env,
            { id: site.id, slug: site.slug, customDomain: cert.domain },
            originChallenge,
          );
        }
      } else if (cert.status === "failed") {
        // One automatic retry per day for transient failures.
        const site = await db.query.hostedSite.findFirst({
          where: eq(hostedSite.id, cert.siteId),
        });
        if (site?.customDomain === cert.domain) {
          await startSslIssuance(
            env,
            { id: site.id, slug: site.slug, customDomain: cert.domain },
            originChallenge,
          );
        }
      }
    } catch (error) {
      console.log(
        `ssl maintenance site=${cert.siteId} err=${error instanceof Error ? error.message : "unknown"}`,
      );
    }
  }
}
