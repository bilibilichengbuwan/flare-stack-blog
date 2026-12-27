import { describe, expect, it } from "vitest";
import {
  isSslApplicationCa,
  parseSslDomains,
  sha256Hex,
  SSL_APPLICATION_CAS,
  SSL_DEFAULT_CA,
  sslOrderGate,
} from "./ssl.server";

describe("parseSslDomains", () => {
  it("normalizes case, scheme, path and trailing dot", () => {
    expect(
      parseSslDomains(["HTTPS://Example.COM/path", "www.example.com."]),
    ).toEqual(["example.com", "www.example.com"]);
  });

  it("accepts wildcards and splits string input", () => {
    expect(parseSslDomains("*.example.com, example.com")).toEqual([
      "*.example.com",
      "example.com",
    ]);
  });

  it("rejects empty, invalid, duplicate and oversized lists", () => {
    expect(() => parseSslDomains([])).toThrow();
    expect(() => parseSslDomains(["not a domain"])).toThrow();
    expect(() => parseSslDomains(["-bad.example.com"])).toThrow();
    expect(() => parseSslDomains(["a.com", "a.com"])).toThrow();
    expect(() =>
      parseSslDomains(
        Array.from({ length: 11 }, (_, i) => `d${i}.example.com`),
      ),
    ).toThrow();
  });
});

describe("sslOrderGate", () => {
  it("allows orders under both limits", () => {
    expect(sslOrderGate({ last24h: 0, pending: 0 })).toBeNull();
    expect(sslOrderGate({ last24h: 9, pending: 4 })).toBeNull();
  });

  it("blocks at the daily and pending limits", () => {
    expect(sslOrderGate({ last24h: 10, pending: 0 })).toContain("上限");
    expect(sslOrderGate({ last24h: 5, pending: 5 })).toContain("待验证");
  });
});

describe("sha256Hex", () => {
  it("matches the known SHA-256 vector", async () => {
    await expect(sha256Hex("abc")).resolves.toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("public CA entry", () => {
  it("defaults to Let's Encrypt and closes the ZeroSSL entry", () => {
    expect(SSL_DEFAULT_CA).toBe("letsencrypt");
    expect(SSL_APPLICATION_CAS).toEqual(["letsencrypt"]);
    expect(isSslApplicationCa("letsencrypt")).toBe(true);
    expect(isSslApplicationCa("zerossl")).toBe(false);
    expect(isSslApplicationCa("")).toBe(false);
    expect(isSslApplicationCa(undefined)).toBe(false);
  });
});
