import { describe, expect, it } from "vitest";
import {
  contentManifest,
  cooldownBlocks,
  isOwnerDomain,
  moderationDetailCoversHash,
  parseMysqlVersion,
  parsePhpVersion,
  parsePreviewPath,
  publishBodyCap,
  readJsonCapped,
  sslBackoffMs,
} from "./hosting-guard.server";

describe("owner domain blacklist", () => {
  it("blocks every owner domain and its subdomains", () => {
    for (const domain of [
      "chengbuwan.com",
      "www.chengbuwan.com",
      "freessl.chengbuwan.com",
      "chengbuwan.ink",
      "a.b.chengbuwan.ink",
      "chengbuwan.xyz",
      "host.chengbuwan.xyz",
      "hello.host.chengbuwan.xyz",
      "chengbuwan.de5.net",
      "x.chengbuwan.de5.net",
      "chengbuwan.dpdns.org",
      "x.chengbuwan.dpdns.org",
      "lsywang.top",
      "mail.lsywang.top",
      "yulancloud.us.ci",
      "eu.yulancloud.us.ci",
      "yulankeji.cn",
      "www.yulankeji.cn",
    ]) {
      expect(isOwnerDomain(domain), domain).toBe(true);
    }
  });

  it("does not block lookalikes or other people's free subdomains", () => {
    for (const domain of [
      "example.com",
      "evil-chengbuwan.com",
      "chengbuwan.com.evil.com",
      "notchengbuwan.xyz",
      "someone-else.de5.net",
      "someone-else.dpdns.org",
      "yulancloud.example.com",
    ]) {
      expect(isOwnerDomain(domain), domain).toBe(false);
    }
  });
});

describe("capped JSON body", () => {
  it("rejects by Content-Length before reading", async () => {
    const request = new Request("https://example.invalid/", {
      method: "POST",
      headers: { "content-length": "999999" },
      body: "{}",
    });
    const result = await readJsonCapped(request, 1024);
    expect(result).toMatchObject({ ok: false, status: 413 });
  });

  it("rejects by actual streamed length", async () => {
    const request = new Request("https://example.invalid/", {
      method: "POST",
      body: JSON.stringify({ code: "x".repeat(4096) }),
    });
    const result = await readJsonCapped(request, 1024);
    expect(result).toMatchObject({ ok: false, status: 413 });
  });

  it("accepts a small object and refuses non-objects", async () => {
    const ok = await readJsonCapped(
      new Request("https://example.invalid/", {
        method: "POST",
        body: JSON.stringify({ slug: "hello" }),
      }),
      1024,
    );
    expect(ok).toEqual({ ok: true, body: { slug: "hello" } });
    const bad = await readJsonCapped(
      new Request("https://example.invalid/", {
        method: "POST",
        body: "[1,2,3]",
      }),
      1024,
    );
    expect(bad).toMatchObject({ ok: false, status: 400 });
  });

  it("scales the publish cap with the plan", () => {
    const free = publishBodyCap(5 * 1024 * 1024);
    const pro = publishBodyCap(20 * 1024 * 1024);
    expect(pro).toBeGreaterThan(free);
    // Base64 of the largest valid zip (fileBytes + 3MB) must fit.
    expect(free).toBeGreaterThan(((5 + 3) * 1024 * 1024 * 4) / 3);
  });
});

describe("content manifest hash", () => {
  const enc = new TextEncoder();
  it("is order-insensitive but content- and path-sensitive", async () => {
    const a = await contentManifest([
      { path: "index.html", data: enc.encode("<h1>hi</h1>") },
      { path: "a.css", data: enc.encode("body{}") },
    ]);
    const b = await contentManifest([
      { path: "a.css", data: enc.encode("body{}") },
      { path: "index.html", data: enc.encode("<h1>hi</h1>") },
    ]);
    expect(a.contentHash).toBe(b.contentHash);
    expect(a.manifest.map((m) => m.path)).toEqual(["a.css", "index.html"]);

    const changed = await contentManifest([
      { path: "index.html", data: enc.encode("<h1>bye</h1>") },
      { path: "a.css", data: enc.encode("body{}") },
    ]);
    expect(changed.contentHash).not.toBe(a.contentHash);

    const renamed = await contentManifest([
      { path: "index.html", data: enc.encode("<h1>hi</h1>") },
      { path: "b.css", data: enc.encode("body{}") },
    ]);
    expect(renamed.contentHash).not.toBe(a.contentHash);
  });
});

describe("slug cooldown", () => {
  it("blocks others, lets the previous owner reclaim, then expires", () => {
    const cooldown = { until: 10_000, ownerId: "owner-1", at: 0 };
    expect(cooldownBlocks(cooldown, "someone-else", 5_000)).toBe(true);
    expect(cooldownBlocks(cooldown, "owner-1", 5_000)).toBe(false);
    expect(cooldownBlocks(cooldown, "someone-else", 10_001)).toBe(false);
    expect(cooldownBlocks(null, "someone-else", 5_000)).toBe(false);
  });
});

describe("ssl failure backoff", () => {
  it("doubles from 15m and caps at 24h", () => {
    expect(sslBackoffMs(0)).toBe(0);
    expect(sslBackoffMs(1)).toBe(15 * 60_000);
    expect(sslBackoffMs(2)).toBe(30 * 60_000);
    expect(sslBackoffMs(3)).toBe(60 * 60_000);
    expect(sslBackoffMs(20)).toBe(24 * 3600_000);
  });
});

describe("runtime choice", () => {
  it("accepts only whitelisted PHP versions", () => {
    for (const v of ["8.1", "8.2", "8.3", "8.4", "8.5"]) {
      expect(parsePhpVersion(v)).toBe(v);
    }
    for (const v of ["8.0", "8.6", "8.4.29", "php8.4", "", 8.4, null]) {
      expect(parsePhpVersion(v)).toBeNull();
    }
  });

  it("accepts only MariaDB 11.8 as the database", () => {
    expect(parseMysqlVersion("mariadb-11.8")).toBe("mariadb-11.8");
    for (const v of ["mysql-5.7", "mysql-8.0", "mariadb-10.11", "", null]) {
      expect(parseMysqlVersion(v)).toBeNull();
    }
  });
});

describe("preview path", () => {
  it("accepts site-relative paths", () => {
    expect(parsePreviewPath("index.php")).toBe("index.php");
    expect(parsePreviewPath("assets/css/site.css")).toBe("assets/css/site.css");
    expect(parsePreviewPath("a..b/c.txt")).toBe("a..b/c.txt");
  });

  it("rejects traversal, absolute and junk paths", () => {
    for (const p of [
      "",
      "   ",
      "../secret",
      "a/../../secret",
      "a/..",
      "/etc/passwd",
      "a\\..\\secret",
      "..\\secret",
      "a//b",
      "./index.php",
      "a/./b",
      "x".repeat(513),
      42,
      null,
    ]) {
      expect(parsePreviewPath(p), String(p)).toBeNull();
    }
  });
});

describe("manual decision hash reuse", () => {
  const hash = "532b1dac24275d88" + "0".repeat(48);
  it("matches the recorded hash prefix", () => {
    expect(
      moderationDetailCoversHash(
        "管理员人工审核 [publish=x hash=532b1dac24275d88]",
        hash,
      ),
    ).toBe(true);
  });
  it("rejects other hashes and junk", () => {
    expect(
      moderationDetailCoversHash(
        "管理员人工审核 [publish=x hash=78df8edd18d21cfc]",
        hash,
      ),
    ).toBe(false);
    expect(moderationDetailCoversHash("管理员人工审核", hash)).toBe(false);
    expect(moderationDetailCoversHash("hash=532b1dac24275d88]", "short")).toBe(
      false,
    );
  });
});
