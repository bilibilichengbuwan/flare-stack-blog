import { describe, expect, it } from "vitest";
import {
  applyFileEdit,
  isEditablePath,
  parseEditablePath,
} from "./hosting-edit";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe("isEditablePath", () => {
  it("accepts text/code suffixes and editable dotfiles", () => {
    for (const p of [
      "index.html",
      "css/site.css",
      "app.js",
      "index.php",
      "data.json",
      "README.md",
      ".env",
      ".htaccess",
    ]) {
      expect(isEditablePath(p)).toBe(true);
    }
  });

  it("refuses binary/image files (preview only)", () => {
    for (const p of [
      "logo.png",
      "photo.jpg",
      "a.zip",
      "font.woff2",
      "x.exe",
      "noext",
    ]) {
      expect(isEditablePath(p)).toBe(false);
    }
  });
});

describe("parseEditablePath", () => {
  it("refuses traversal, absolute and runtime paths", () => {
    for (const p of [
      "../etc/passwd.html",
      "/index.html",
      "a/../../b.html",
      ".tmp/x.html",
      ".sessions/x.html",
      "a//b.html",
      "logo.png",
      "",
    ]) {
      expect(parseEditablePath(p)).toBeNull();
    }
  });

  it("normalizes backslashes", () => {
    expect(parseEditablePath("css\\site.css")).toBe("css/site.css");
  });
});

describe("applyFileEdit", () => {
  const files = [
    { path: "index.html", data: enc("<h1>old</h1>") },
    { path: "logo.png", data: new Uint8Array([0x89, 0x50]) },
  ];

  it("replaces one file and keeps the rest byte-identical", () => {
    const next = applyFileEdit(files, "index.html", "<h1>中文新版</h1>");
    expect(Array.isArray(next)).toBe(true);
    if (!Array.isArray(next)) return;
    expect(dec(next[0].data)).toBe("<h1>中文新版</h1>");
    expect(next[1].data).toEqual(files[1].data);
  });

  it("creates a new file", () => {
    const next = applyFileEdit(files, "about.html", "<p>hi</p>");
    expect(Array.isArray(next) && next.length).toBe(3);
  });

  it("deletes a file, and refuses deleting a missing one", () => {
    const next = applyFileEdit(files, "logo.png", null);
    expect(Array.isArray(next) && next.length).toBe(1);
    expect(typeof applyFileEdit(files, "nope.html", null)).toBe("string");
  });
});
