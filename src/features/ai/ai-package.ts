/**
 * Code-tier package mode (owner request 2026-12-20): instead of dumping
 * long code into the chat (where it truncates and is painful to copy),
 * the model emits files in a parseable block format, the server checks
 * each file for completeness, and the complete ones are written and
 * zipped on the Europe store for download. Chat only shows a summary
 * plus the file list.
 *
 * Format the model is told to use:
 *   ===FILE: index.html===
 *   <full file content>
 *   ===END FILE===
 * Anything outside the blocks is the human summary. Fenced code blocks
 * are still accepted as a fallback when a model ignores the format.
 */

export interface PackageFile {
  name: string;
  content: string;
}

export interface ParsedPackage {
  summary: string;
  files: PackageFile[];
  /** Files that failed the completeness check; never zipped. */
  incompleteFiles: string[];
}

export const PACKAGE_SYSTEM = [
  "You are in package mode. When the user asks for code, a web page or a project, do NOT paste long code as chat text. Output the project as files using exactly this format, one block per file:",
  "===FILE: index.html===",
  "<the complete file content>",
  "===END FILE===",
  "Rules: use relative paths (index.html, style.css, script.js, assets/app.js); a single page is one index.html; split css/js into their own files when it helps; every file complete, no ellipsis, no omitted sections, HTML ends with </html>; relative references between files must match the paths you chose. After the file blocks, add a short summary (2-4 sentences, same language as the user) of what was built and how to open it. Do not wrap file contents in markdown fences.",
  "If the user is only asking a question or wants an explanation or a short snippet, answer normally in chat without file blocks.",
].join("\n");

/** User explicitly wants the code inline instead of a package. */
export function wantsInlineCode(text: string): boolean {
  return /不要打包|别打包|不用打包|不要\s*zip|直接发(出来|代码)?|把代码发出来|贴(出)?代码|代码发(我|出来)|show (me )?the code|no zip|don'?t zip/i.test(
    text,
  );
}

/** True while a package reply is still missing a closing marker. */
export function packageLooksIncomplete(text: string): boolean {
  const opens = text.match(/^===FILE:/gm)?.length ?? 0;
  const closes = text.match(/^===END FILE===/gm)?.length ?? 0;
  return opens > closes;
}

const SAFE_NAME = /^[A-Za-z0-9._/-]+\.[A-Za-z0-9]+$/;

function safeName(raw: string): string | null {
  const name = raw.trim().replace(/^\/+/, "");
  if (!SAFE_NAME.test(name)) return null;
  if (name.split("/").some((part) => part === ".." || part === "")) {
    return null;
  }
  return name;
}

/** A file is complete when non-empty and, for HTML documents, closed. */
export function fileComplete(name: string, content: string): boolean {
  if (!content.trim()) return false;
  if (
    /\.html?$/i.test(name) &&
    /<!doctype html|<html[\s>]/i.test(content) &&
    !/<\/html\s*>/i.test(content)
  ) {
    return false;
  }
  return true;
}

const FENCE_EXT: Record<string, string> = {
  php: "php",
  html: "html",
  css: "css",
  js: "js",
  javascript: "js",
  ts: "ts",
  typescript: "ts",
  jsx: "jsx",
  tsx: "tsx",
  py: "py",
  python: "py",
  json: "json",
  sql: "sql",
  sh: "sh",
  bash: "sh",
  md: "md",
  vue: "vue",
};

/** Fallback: fenced blocks, ```html index.html naming the file. */
function parseFenced(text: string): PackageFile[] {
  const files: PackageFile[] = [];
  const seen = new Set<string>();
  const re = /```([A-Za-z0-9#+.-]*)(?:[ \t]+([^\n`]+))?\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const lang = (match[1] || "").toLowerCase();
    let name = safeName(match[2] || "") ?? "";
    if (!name) {
      let ext = FENCE_EXT[lang];
      if (!ext) {
        const body = match[3].trimStart();
        if (/^<!doctype html|^<html[\s>]/i.test(body)) ext = "html";
        else if (body.startsWith("<?php")) ext = "php";
        else continue;
      }
      name =
        files.length === 0 ? `index.${ext}` : `file${files.length + 1}.${ext}`;
    }
    if (seen.has(name)) continue;
    seen.add(name);
    files.push({ name, content: match[3] });
    if (files.length >= 50) break;
  }
  return files;
}

export function parsePackage(text: string): ParsedPackage {
  const files: PackageFile[] = [];
  const incompleteFiles: string[] = [];
  const seen = new Set<string>();
  const blockRe =
    /^===FILE:[ \t]*([^\n]+?)[ \t]*===[ \t]*\n([\s\S]*?)^===END FILE===[ \t]*$/gm;
  let match: RegExpExecArray | null;
  let summary = text;
  while ((match = blockRe.exec(text)) !== null) {
    summary = summary.replace(match[0], "");
    const name = safeName(match[1]);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const content = match[2].replace(/\n$/, "");
    if (fileComplete(name, content)) files.push({ name, content });
    else incompleteFiles.push(name);
  }
  if (files.length === 0 && incompleteFiles.length === 0) {
    // Model ignored the block format; salvage fenced code blocks.
    for (const file of parseFenced(text)) {
      if (fileComplete(file.name, file.content)) files.push(file);
      else incompleteFiles.push(file.name);
    }
    if (files.length > 0 || incompleteFiles.length > 0) {
      summary = text.replace(/```[\s\S]*?```/g, "");
    }
  } else if (packageLooksIncomplete(text)) {
    // A trailing file block never closed (truncation the continuation
    // loop could not repair): name it instead of silently dropping it.
    const tail = text.slice(text.lastIndexOf("===FILE:"));
    const name = safeName(
      tail.match(/^===FILE:[ \t]*([^\n]+?)[ \t]*===/)?.[1] ?? "",
    );
    if (name && !seen.has(name)) incompleteFiles.push(name);
    summary = summary.replace(/===FILE:[\s\S]*$/, "");
  }
  return {
    summary: summary.replace(/\n{3,}/g, "\n\n").trim(),
    files,
    incompleteFiles,
  };
}
