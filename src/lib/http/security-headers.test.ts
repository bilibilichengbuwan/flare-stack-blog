import { describe, expect, it } from "vitest";
import { applySecurityHeaders } from "./security-headers";

function html(url: string, headers: Record<string, string> = {}) {
  return applySecurityHeaders(
    new Request(url),
    new Response("<!doctype html><title>x</title>", {
      headers: { "Content-Type": "text/html; charset=utf-8", ...headers },
    }),
  );
}

describe("applySecurityHeaders", () => {
  it("sets the unified headers on an HTML page", () => {
    const response = html("https://www.example.com/post/hello");
    expect(response.headers.get("Strict-Transport-Security")).toBe(
      "max-age=86400",
    );
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(response.headers.get("Content-Security-Policy")).toBe(
      "frame-ancestors 'self'",
    );
    const reportOnly = response.headers.get(
      "Content-Security-Policy-Report-Only",
    );
    expect(reportOnly).toContain("default-src 'self'");
    expect(reportOnly).not.toContain("challenges.cloudflare.com");
    expect(reportOnly).toContain("'wasm-unsafe-eval'");
    expect(reportOnly).toContain("frame-ancestors 'self'");
  });

  it("never frames the OAuth authorize page", () => {
    const response = html("https://www.example.com/oauth/authorize");
    expect(response.headers.get("Content-Security-Policy")).toBe(
      "frame-ancestors 'none'",
    );
    expect(
      response.headers.get("Content-Security-Policy-Report-Only"),
    ).toContain("frame-ancestors 'none'");
  });

  it("keeps a route's own CSP and its frame-ancestors", () => {
    const own =
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'";
    const response = html("https://www.example.com/oauth/authorize", {
      "Content-Security-Policy": own,
    });
    expect(response.headers.get("Content-Security-Policy")).toBe(own);
  });

  it("appends frame-ancestors to a CSP that lacks one", () => {
    const response = html("https://www.example.com/", {
      "Content-Security-Policy": "default-src 'self';",
    });
    expect(response.headers.get("Content-Security-Policy")).toBe(
      "default-src 'self'; frame-ancestors 'self'",
    );
  });

  it("skips HSTS and CSP on plain-HTTP non-HTML responses", () => {
    const response = applySecurityHeaders(
      new Request("http://localhost:3000/api/posts"),
      Response.json({ ok: true }),
    );
    expect(response.headers.get("Strict-Transport-Security")).toBeNull();
    expect(response.headers.get("Content-Security-Policy")).toBeNull();
    expect(
      response.headers.get("Content-Security-Policy-Report-Only"),
    ).toBeNull();
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
  });

  it("preserves status and body", async () => {
    const response = applySecurityHeaders(
      new Request("https://www.example.com/missing"),
      new Response("nope", {
        status: 404,
        headers: { "Content-Type": "text/html" },
      }),
    );
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("nope");
  });
});
