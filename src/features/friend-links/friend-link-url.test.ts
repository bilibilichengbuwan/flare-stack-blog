import { expect, it } from "vitest";
import { isHttpUrl, safeHttpUrl } from "./friend-link-url";

it("accepts only http(s) URLs", () => {
  expect(isHttpUrl("https://example.com")).toBe(true);
  expect(isHttpUrl("http://example.com/path")).toBe(true);
  for (const url of [
    "javascript:alert(1)",
    " JaVaScRiPt:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "ftp://example.com",
    "//example.com",
    "example.com",
    "",
  ]) {
    expect(isHttpUrl(url)).toBe(false);
  }
});

it("drops a stored non-http(s) URL at render time", () => {
  expect(safeHttpUrl("https://example.com")).toBe("https://example.com");
  expect(safeHttpUrl("javascript:alert(1)")).toBeUndefined();
  expect(safeHttpUrl(null)).toBeUndefined();
  expect(safeHttpUrl(undefined)).toBeUndefined();
  expect(safeHttpUrl("")).toBeUndefined();
});
