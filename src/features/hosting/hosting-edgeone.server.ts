import { serverEnv } from "@/lib/env/server.env";

/**
 * Tencent EdgeOne (international) certificate API.
 * Endpoint teo.intl.tencentcloudapi.com, API version 2022-09-01,
 * TC3-HMAC-SHA256 signing with a CAM sub-user key (least privilege:
 * teo:ModifyHostsCertificate, teo:DescribeHostCertificates,
 * teo:ApplyFreeCertificate, teo:CheckFreeCertificateVerification,
 * scoped to the chengbuwan.xyz zone). Keys live in Worker secrets
 * TENCENT_SECRET_ID / TENCENT_SECRET_KEY / EDGEONE_ZONE_ID; unset =
 * EdgeOne automation off and the panel falls back to freessl.
 *
 * Scope limit (verified against EdgeOne docs): free certificates can
 * only be deployed to acceleration domains inside a zone we own.
 * Arbitrary user custom domains are not in our zone, so they keep the
 * freessl flow; domains under chengbuwan.xyz (incl. the *.host
 * wildcard) go through this API.
 */

const HOST = "teo.intl.tencentcloudapi.com";
const SERVICE = "teo";
const VERSION = "2022-09-01";

const te = new TextEncoder();

async function sha256Hex(data: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", te.encode(data));
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function hmac(key: Uint8Array, data: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", cryptoKey, te.encode(data)),
  );
}

export function edgeOneConfigured(env: Env): boolean {
  const e = serverEnv(env);
  return Boolean(
    e.TENCENT_SECRET_ID && e.TENCENT_SECRET_KEY && e.EDGEONE_ZONE_ID,
  );
}

interface EdgeOneResult {
  ok: boolean;
  data: Record<string, unknown>;
  error?: string;
}

async function edgeOneCall(
  env: Env,
  action: string,
  payload: Record<string, unknown>,
): Promise<EdgeOneResult> {
  const e = serverEnv(env);
  const secretId = e.TENCENT_SECRET_ID;
  const secretKey = e.TENCENT_SECRET_KEY;
  if (!secretId || !secretKey) {
    return { ok: false, data: {}, error: "EdgeOne API 未配置。" };
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const body = JSON.stringify(payload);
  const canonicalHeaders = `content-type:application/json; charset=utf-8\nhost:${HOST}\n`;
  const signedHeaders = "content-type;host";
  const canonicalRequest = [
    "POST",
    "/",
    "",
    canonicalHeaders,
    signedHeaders,
    await sha256Hex(body),
  ].join("\n");
  const credentialScope = `${date}/${SERVICE}/tc3_request`;
  const stringToSign = [
    "TC3-HMAC-SHA256",
    String(timestamp),
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const kDate = await hmac(te.encode(`TC3${secretKey}`), date);
  const kService = await hmac(kDate, SERVICE);
  const kSigning = await hmac(kService, "tc3_request");
  const signature = [...(await hmac(kSigning, stringToSign))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const authorization =
    `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;
  try {
    const res = await fetch(`https://${HOST}/`, {
      method: "POST",
      headers: {
        authorization,
        "content-type": "application/json; charset=utf-8",
        host: HOST,
        "x-tc-action": action,
        "x-tc-version": VERSION,
        "x-tc-timestamp": String(timestamp),
      },
      body,
      signal: AbortSignal.timeout(30_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      Response?: Record<string, unknown> & {
        Error?: { Code?: string; Message?: string };
      };
    };
    const response = json.Response ?? {};
    if (response.Error) {
      return {
        ok: false,
        data: response,
        error: `${response.Error.Code ?? "Error"}: ${response.Error.Message ?? ""}`,
      };
    }
    return { ok: res.ok, data: response };
  } catch {
    return { ok: false, data: {}, error: "EdgeOne API 连不上。" };
  }
}

/**
 * Apply for + deploy the EdgeOne free certificate for a host inside
 * our zone (NS access = automatic validation, no challenge file).
 */
export async function edgeOneApplyFreeCert(
  env: Env,
  host: string,
): Promise<EdgeOneResult> {
  const zoneId = serverEnv(env).EDGEONE_ZONE_ID;
  if (!zoneId) return { ok: false, data: {}, error: "EdgeOne API 未配置。" };
  return edgeOneCall(env, "ModifyHostsCertificate", {
    ZoneId: zoneId,
    Hosts: [host],
    Mode: "eofreecert",
  });
}

export interface EdgeOneCertState {
  found: boolean;
  mode?: string;
  status?: string;
  expireTime?: string;
  error?: string;
}

/** Query certificate state for one host in our zone. */
export async function edgeOneCertState(
  env: Env,
  host: string,
): Promise<EdgeOneCertState> {
  const zoneId = serverEnv(env).EDGEONE_ZONE_ID;
  if (!zoneId) return { found: false, error: "EdgeOne API 未配置。" };
  const result = await edgeOneCall(env, "DescribeHostCertificates", {
    ZoneId: zoneId,
    Filters: [{ Name: "host", Values: [host] }],
    Offset: 0,
    Limit: 100,
  });
  if (!result.ok) return { found: false, error: result.error };
  const list = (result.data.HostCertificates ??
    result.data.Certificates ??
    []) as Array<Record<string, unknown>>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const row = list.find(
    (r) => str(r.Host ?? r.host).toLowerCase() === host.toLowerCase(),
  );
  if (!row) return { found: false };
  const infos = (row.HostCertInfo ?? row.hostCertInfo ?? []) as Array<
    Record<string, unknown>
  >;
  const info = infos[0] ?? {};
  return {
    found: true,
    mode: str(row.Mode ?? row.mode),
    status: str(info.Status ?? info.status),
    expireTime: str(info.ExpireTime ?? info.expireTime),
  };
}

/**
 * Best-effort EdgeOne cache purge for one host (site deleted /
 * disabled / republished). The CAM sub-user is cert-scoped, so this
 * may be refused until teo:CreatePurgeTask is granted; failures are
 * logged and never block the operation — the de5 distribution purge
 * and short TTLs remain the floor.
 */
export async function edgeOnePurgeHost(
  env: Env,
  host: string,
): Promise<boolean> {
  const zoneId = serverEnv(env).EDGEONE_ZONE_ID;
  if (!zoneId || !edgeOneConfigured(env)) return false;
  const result = await edgeOneCall(env, "CreatePurgeTask", {
    ZoneId: zoneId,
    Type: "purge_host",
    Targets: [host],
  });
  if (!result.ok) {
    console.log(
      `hosting edgeone purge host=${host} failed err=${result.error ?? "unknown"}`,
    );
  }
  return result.ok;
}
