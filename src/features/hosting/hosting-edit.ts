/**
 * Online code editor rules for the hosting panel. Pure helpers so the
 * save path (export current tree -> apply one edit -> republish
 * through the same moderation chain as an upload) is unit-testable.
 * Ownership and review live in hosting.server.ts: saving never
 * writes to the live tree directly.
 */

export interface EditFile {
  path: string;
  data: Uint8Array;
}

/** Suffixes the editor will open. Binary/image files stay preview-only. */
export const EDITABLE_EXTS = new Set([
  "html",
  "htm",
  "css",
  "js",
  "mjs",
  "ts",
  "jsx",
  "tsx",
  "vue",
  "php",
  "json",
  "xml",
  "svg",
  "txt",
  "md",
  "csv",
  "ini",
  "conf",
  "cfg",
  "yml",
  "yaml",
  "toml",
  "sql",
  "sh",
  "py",
  "env",
  "htaccess",
  "gitignore",
]);

const INTERNAL_NAMES = new Set([".tmp", ".sessions", ".php-errors.log"]);

/**
 * A path the editor may create or modify: relative, no traversal, no
 * control characters, not an origin runtime name, editable suffix
 * (dotfiles like .env / .htaccess count by their full name).
 */
export function parseEditablePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim().replace(/\\/g, "/");
  if (!path || path.length > 240 || path.startsWith("/")) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f:]/.test(path)) return null;
  const parts = path.split("/");
  if (parts.length > 10) return null;
  if (
    parts.some(
      (p) =>
        p === "" ||
        p === "." ||
        p === ".." ||
        p.endsWith(" ") ||
        p.length > 100 ||
        INTERNAL_NAMES.has(p.toLowerCase()),
    )
  ) {
    return null;
  }
  return isEditablePath(path) ? path : null;
}

/**
 * A path a file may be renamed to: same shape rules as an editable
 * path, but any suffix is allowed (publishing has no extension
 * restrictions, so index.html -> index.php and logo.png -> hero.png
 * both work). Runtime names stay refused at any depth.
 */
export function parseRenamePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim().replace(/\\/g, "/");
  if (!path || path.length > 240 || path.startsWith("/")) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f:]/.test(path)) return null;
  const parts = path.split("/");
  if (parts.length > 10) return null;
  if (
    parts.some(
      (p) =>
        p === "" ||
        p === "." ||
        p === ".." ||
        p.endsWith(" ") ||
        p.length > 100 ||
        INTERNAL_NAMES.has(p.toLowerCase()),
    )
  ) {
    return null;
  }
  return path;
}

export function isEditablePath(path: string): boolean {
  const name = path.split("/").pop()?.toLowerCase() ?? "";
  if (name.startsWith(".") && EDITABLE_EXTS.has(name.slice(1))) return true;
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return false;
  return EDITABLE_EXTS.has(name.slice(dot + 1));
}

/**
 * Apply one edit to the exported live tree. `content === null`
 * deletes the file. Returns the new file list or an error message.
 * The result still goes through validateFiles + moderation before
 * anything goes live, so deleting the entry file is refused there.
 */
export function applyFileEdit(
  files: EditFile[],
  path: string,
  content: string | null,
): EditFile[] | string {
  const key = path.toLowerCase();
  const exists = files.some((f) => f.path.toLowerCase() === key);
  if (content === null) {
    if (!exists) return "文件不存在。";
    return files.filter((f) => f.path.toLowerCase() !== key);
  }
  // Editor content is always stored as UTF-8, which also repairs
  // sites whose files were uploaded in a broken encoding.
  const data = new TextEncoder().encode(content);
  if (!exists) return [...files, { path, data }];
  return files.map((f) =>
    f.path.toLowerCase() === key ? { path: f.path, data } : f,
  );
}

/**
 * Drop one locally uploaded file into the exported live tree,
 * bytes untouched (images and other binaries included — unlike the
 * editor, which only saves UTF-8 text). A same-name file (matched
 * case-insensitively, keeping its existing path casing) is
 * overwritten, so updating one file needs no zip re-publish. The
 * result still goes through validateFiles + moderation.
 */
export function applyFileUpload(
  files: EditFile[],
  path: string,
  data: Uint8Array,
): EditFile[] {
  const key = path.toLowerCase();
  if (!files.some((f) => f.path.toLowerCase() === key)) {
    return [...files, { path, data }];
  }
  return files.map((f) =>
    f.path.toLowerCase() === key ? { path: f.path, data } : f,
  );
}

/**
 * Rename one file in the exported live tree, bytes untouched.
 * Refuses a missing source and a target that already exists (a
 * case-only rename of the same file is allowed). The result still
 * goes through validateFiles + moderation, so renaming away the
 * only entry file is refused there.
 */
export function applyFileRename(
  files: EditFile[],
  from: string,
  to: string,
): EditFile[] | string {
  const fromKey = from.toLowerCase();
  const toKey = to.toLowerCase();
  const source = files.find((f) => f.path.toLowerCase() === fromKey);
  if (!source) return "文件不存在。";
  if (source.path === to) return "新文件名和原来一样。";
  if (toKey !== fromKey && files.some((f) => f.path.toLowerCase() === toKey)) {
    return `已经有同名文件了：${to}`;
  }
  return files.map((f) =>
    f.path.toLowerCase() === fromKey ? { path: to, data: f.data } : f,
  );
}
