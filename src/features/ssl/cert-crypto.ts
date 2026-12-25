/**
 * Browser-side key generation and CSR building (WebCrypto + hand-written
 * DER), ported from the standalone freessl site's cert-crypto.js. The
 * private key is generated in the reader's browser; it only leaves the
 * device when the reader opts into encrypted server-side saving.
 */

const te = new TextEncoder();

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

/** Complete OID TLV (including the 0x06 tag and length). */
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

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function toPem(der: Uint8Array, label: string): string {
  const lines = toBase64(der).replace(/(.{64})/g, "$1\n");
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----`;
}

export type SslKeyType = "ec256" | "rsa2048";

async function generateKeyPair(keyType: SslKeyType): Promise<CryptoKeyPair> {
  if (keyType === "rsa2048") {
    return crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
  }
  return crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
}

function signatureAlgorithm(keyType: SslKeyType): Uint8Array<ArrayBuffer> {
  const oidStr =
    keyType === "rsa2048" ? "1.2.840.113549.1.1.11" : "1.2.840.10045.4.3.2";
  return tlv(0x30, concat(oid(oidStr), tlv(0x05, new Uint8Array(0))));
}

async function signData(
  keyType: SslKeyType,
  privateKey: CryptoKey,
  data: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array> {
  if (keyType === "rsa2048") {
    return new Uint8Array(
      await crypto.subtle.sign({ name: "RSASSA-PKCS1-v1_5" }, privateKey, data),
    );
  }
  const raw = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      privateKey,
      data,
    ),
  );
  // WebCrypto emits raw r||s (P1363); PKCS#10 wants DER ECDSA-Sig-Value.
  const half = raw.length / 2;
  const derInt = (bytes: Uint8Array) => {
    let i = 0;
    while (i < bytes.length - 1 && bytes[i] === 0) i++;
    let v = bytes.slice(i);
    if (v[0] & 0x80) v = concat(new Uint8Array([0]), v);
    return tlv(0x02, v);
  };
  return tlv(0x30, concat(derInt(raw.slice(0, half)), derInt(raw.slice(half))));
}

/** domains: lowercase punycode, may carry a *. prefix. */
export async function createCsrAndKey(
  domains: string[],
  keyType: SslKeyType,
): Promise<{ csrB64: string; keyPem: string }> {
  const kp = await generateKeyPair(keyType);
  const cn = domains[0].replace(/^\*\./, "");

  const name = tlv(
    0x30,
    tlv(0x31, tlv(0x30, concat(oid("2.5.4.3"), tlv(0x0c, te.encode(cn))))),
  );
  const spki = new Uint8Array(
    await crypto.subtle.exportKey("spki", kp.publicKey),
  );

  // SAN: SEQUENCE OF [2] IA5String
  const sanList = tlv(
    0x30,
    concat(...domains.map((d) => tlv(0x82, te.encode(d)))),
  );
  const extensions = tlv(
    0x30,
    tlv(0x30, concat(oid("2.5.29.17"), tlv(0x04, sanList))),
  );
  const attributes = tlv(
    0xa0,
    tlv(0x30, concat(oid("1.2.840.113549.1.9.14"), tlv(0x31, extensions))),
  );

  const cri = tlv(
    0x30,
    concat(tlv(0x02, new Uint8Array([0])), name, spki, attributes),
  );
  const sig = await signData(keyType, kp.privateKey, cri);
  const sigBits = tlv(0x03, concat(new Uint8Array([0]), sig));
  const csrDer = tlv(0x30, concat(cri, signatureAlgorithm(keyType), sigBits));

  const pkcs8 = new Uint8Array(
    await crypto.subtle.exportKey("pkcs8", kp.privateKey),
  );
  return { csrB64: toBase64(csrDer), keyPem: toPem(pkcs8, "PRIVATE KEY") };
}
