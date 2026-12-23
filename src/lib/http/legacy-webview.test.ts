import { describe, expect, it } from "vitest";
import { safeLegacyRedirect } from "@/features/auth/legacy-login.server";
import { applyLegacyWebViewHtml, isLegacyWebView } from "./legacy-webview";

describe("isLegacyWebView", () => {
  it("catches an Android 8.1 WebView kernel", () => {
    expect(
      isLegacyWebView(
        "Mozilla/5.0 (Linux; Android 8.1.0; Pixel Build/OPM1; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/61.0.3163.98 Mobile Safari/537.36",
      ),
    ).toBe(true);
  });

  it("leaves modern Chrome and missing agents alone", () => {
    expect(
      isLegacyWebView(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe(false);
    expect(isLegacyWebView(null)).toBe(false);
  });
});

describe("applyLegacyWebViewHtml", () => {
  it("injects plain CSS and reroutes sign-in links", () => {
    const html = applyLegacyWebViewHtml(
      '<html><head><title>t</title></head><body><a href="/login?redirectTo=/">in</a><a href="/login">in</a><a href="/posts">p</a></body></html>',
    );
    expect(html).toContain("<style>body{margin:0");
    expect(html).toContain('href="/legacy-login?redirectTo=/"');
    expect(html).toContain('href="/legacy-login"');
    expect(html).toContain('href="/posts"');
  });
});

describe("safeLegacyRedirect", () => {
  it("keeps same-site paths and drops the rest", () => {
    expect(safeLegacyRedirect("/post/hello")).toBe("/post/hello");
    expect(safeLegacyRedirect("https://example.com")).toBe("/");
    expect(safeLegacyRedirect("//example.com")).toBe("/");
    expect(safeLegacyRedirect("/login")).toBe("/");
    expect(safeLegacyRedirect(null)).toBe("/");
  });
});
