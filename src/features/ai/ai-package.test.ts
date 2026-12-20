import { describe, expect, it } from "vitest";
import {
  packageLooksIncomplete,
  parsePackage,
  wantsInlineCode,
} from "./ai-package";

describe("parsePackage", () => {
  it("parses multi-file blocks and keeps the summary", () => {
    const parsed = parsePackage(
      [
        "===FILE: index.html===",
        "<!doctype html><html><body>hi</body></html>",
        "===END FILE===",
        "===FILE: style.css===",
        "body { color: red; }",
        "===END FILE===",
        "做好了，打开 index.html 就能看。",
      ].join("\n"),
    );
    expect(parsed.files.map((f) => f.name)).toEqual([
      "index.html",
      "style.css",
    ]);
    expect(parsed.incompleteFiles).toEqual([]);
    expect(parsed.summary).toContain("做好了");
  });

  it("excludes an unclosed HTML file instead of zipping it", () => {
    const parsed = parsePackage(
      [
        "===FILE: index.html===",
        "<!doctype html><html><body>half",
        "===END FILE===",
        "===FILE: app.js===",
        "console.log(1);",
        "===END FILE===",
      ].join("\n"),
    );
    expect(parsed.files.map((f) => f.name)).toEqual(["app.js"]);
    expect(parsed.incompleteFiles).toEqual(["index.html"]);
  });

  it("names a trailing unclosed block as incomplete", () => {
    const text = [
      "===FILE: index.html===",
      "<html><body>ok</body></html>",
      "===END FILE===",
      "===FILE: big.js===",
      "const x = 'never finished",
    ].join("\n");
    expect(packageLooksIncomplete(text)).toBe(true);
    const parsed = parsePackage(text);
    expect(parsed.files.map((f) => f.name)).toEqual(["index.html"]);
    expect(parsed.incompleteFiles).toEqual(["big.js"]);
  });

  it("falls back to fenced blocks", () => {
    const parsed = parsePackage(
      "给你：\n```html index.html\n<html><body>x</body></html>\n```\n完了",
    );
    expect(parsed.files).toHaveLength(1);
    expect(parsed.files[0].name).toBe("index.html");
    expect(parsed.summary).not.toContain("<html>");
  });

  it("rejects path traversal names", () => {
    const parsed = parsePackage(
      "===FILE: ../evil.html===\n<html></html>\n===END FILE===",
    );
    expect(parsed.files).toEqual([]);
  });
});

describe("wantsInlineCode", () => {
  it("detects explicit inline requests", () => {
    expect(wantsInlineCode("把代码发出来，不要打包")).toBe(true);
    expect(wantsInlineCode("做个落地页")).toBe(false);
  });
});
