import { describe, expect, it } from "vitest";
import {
  applyFileEdit,
  applyFileRename,
  applyFileUpload,
  isEditablePath,
  parseEditablePath,
  parseRenamePath,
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

describe("parseRenamePath", () => {
  it("accepts any suffix, including binary files", () => {
    for (const p of ["index.php", "css/site.css", "hero.png", "data.bin"]) {
      expect(parseRenamePath(p)).toBe(p);
    }
    expect(parseRenamePath("css\\site.css")).toBe("css/site.css");
  });

  it("refuses traversal, absolute and runtime paths", () => {
    for (const p of [
      "../index.php",
      "/index.php",
      "a/../../b.php",
      ".tmp/x.php",
      "a/.sessions/x.php",
      "a//b.php",
      "a:b.php",
      "",
    ]) {
      expect(parseRenamePath(p)).toBeNull();
    }
  });
});

describe("applyFileRename", () => {
  const files = [
    { path: "index.html", data: enc("<h1>hi</h1>") },
    { path: "logo.png", data: new Uint8Array([0x89, 0x50]) },
  ];

  it("renames index.html to index.php, bytes untouched", () => {
    const next = applyFileRename(files, "index.html", "index.php");
    expect(Array.isArray(next)).toBe(true);
    if (!Array.isArray(next)) return;
    expect(next.map((f) => f.path)).toEqual(["index.php", "logo.png"]);
    expect(next[0].data).toEqual(files[0].data);
  });

  it("allows a case-only rename", () => {
    const next = applyFileRename(files, "index.html", "Index.html");
    expect(Array.isArray(next) && next[0].path).toBe("Index.html");
  });

  it("refuses missing source, same name and existing target", () => {
    expect(typeof applyFileRename(files, "nope.html", "x.php")).toBe("string");
    expect(typeof applyFileRename(files, "index.html", "index.html")).toBe(
      "string",
    );
    expect(typeof applyFileRename(files, "index.html", "LOGO.PNG")).toBe(
      "string",
    );
  });
});

describe("applyFileUpload", () => {
  const files = [
    { path: "index.php", data: enc("<?php old") },
    { path: "logo.png", data: new Uint8Array([0x89, 0x50]) },
  ];

  it("overwrites a same-name file, bytes untouched, rest kept", () => {
    const next = applyFileUpload(files, "index.php", enc("<?php new"));
    expect(next.length).toBe(2);
    expect(dec(next[0].data)).toBe("<?php new");
    expect(next[1].data).toEqual(files[1].data);
  });

  it("matches case-insensitively and keeps the existing path casing", () => {
    const next = applyFileUpload(files, "INDEX.PHP", enc("<?php new"));
    expect(next.length).toBe(2);
    expect(next[0].path).toBe("index.php");
  });

  it("adds a new binary file at a nested path", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const next = applyFileUpload(files, "img/hero.png", png);
    expect(next.length).toBe(3);
    expect(next[2]).toEqual({ path: "img/hero.png", data: png });
  });
});
