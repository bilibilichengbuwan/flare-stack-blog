import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { sessionQuery } from "@/features/auth/queries";
import { getLocale } from "@/paraglide/runtime";
import { hostingCopy, type HostingCopy } from "../hosting-copy";
import { isEditablePath, parseRenamePath } from "../hosting-edit";
import { CodeEditor } from "./hosting-editor";
import { QrCode } from "./qr-code";
import "./hosting.css";

const PHP_VERSIONS = ["8.1", "8.2", "8.3", "8.4", "8.5"] as const;
type PhpVersion = (typeof PHP_VERSIONS)[number];
const DEFAULT_PHP_VERSION: PhpVersion = "8.4";
const MYSQL_VERSION = "mariadb-11.8";
/** Static patch versions until /me reports the origin's own. */
const PHP_PATCH_FALLBACK: Record<PhpVersion, string> = {
  "8.1": "8.1.34",
  "8.2": "8.2.37",
  "8.3": "8.3.38",
  "8.4": "8.4.29",
  "8.5": "8.5.14",
};

function asPhpVersion(value: string | undefined): PhpVersion {
  return (PHP_VERSIONS as readonly string[]).includes(value ?? "")
    ? (value as PhpVersion)
    : DEFAULT_PHP_VERSION;
}

interface ExtEntry {
  name: string;
  available: boolean;
}

interface Site {
  slug: string;
  primaryDomain?: "xyz" | "de5" | "dpdns";
  phpVersion?: string;
  mysqlVersion?: string;
  url: string;
  status: "active" | "pending" | "rejected" | "disabled";
  reviewReason: string | null;
  sizeBytes: number;
  fileCount: number;
  views: number;
  customDomain: string | null;
  domainStatus: string | null;
  sslEnabled?: boolean;
  sslStatus?: string;
  sslExpiresAt?: number | null;
  forceHttps?: boolean;
  sslError?: string | null;
  sslDnsName?: string | null;
  sslDnsValue?: string | null;
  createdAt: number;
  updatedAt: number;
  rootDir?: string;
  extensions?: string[];
  app?: string | null;
  appVersion?: string | null;
}

interface Me {
  plan?: "free" | "go" | "plus" | "pro";
  planExpiresAt?: number | null;
  sites: Site[];
  usage: {
    sites: number;
    maxSites: number;
    fileBytes: number;
    maxFileBytes: number;
    dbBytes: number;
    maxDbBytes: number;
    dbReadonly: boolean;
  };
  database: { host: string; port: number; name: string; user: string } | null;
  phpVersion: string | null;
  phpVersions?: Partial<Record<PhpVersion, string>>;
  mysqlVersionLabel?: string;
  originOk: boolean;
  extCatalog?: ExtEntry[];
  extCatalogByVersion?: Record<string, unknown>;
}

interface SiteFile {
  path: string;
  size: number;
}

interface FilePreview {
  path: string;
  kind: "text" | "image" | "pdf" | "binary";
  size: number;
  truncated: boolean;
  mime: string;
  content: string;
  reason?: string;
}

/** Extension catalog for one PHP version, tolerating entry shapes. */
function extCatalogFor(me: Me, version: PhpVersion): ExtEntry[] {
  const byVersion = me.extCatalogByVersion?.[version];
  const raw = Array.isArray(byVersion) ? byVersion : (me.extCatalog ?? []);
  const entries: ExtEntry[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      entries.push({ name: item, available: true });
    } else if (
      item &&
      typeof item === "object" &&
      typeof (item as ExtEntry).name === "string"
    ) {
      entries.push({
        name: (item as ExtEntry).name,
        available: (item as ExtEntry).available !== false,
      });
    }
  }
  return entries;
}

/**
 * Runtime picker cards (PHP single-select + the one database), in the
 * plain option-card style: selected gets an accent border and a check.
 */
function PhpVersionCards({
  copy,
  patches,
  value,
  onChange,
  name,
}: {
  copy: HostingCopy;
  patches: Partial<Record<PhpVersion, string>> | undefined;
  value: PhpVersion;
  onChange: (version: PhpVersion) => void;
  name: string;
}) {
  return (
    <div
      className="hosting-runtime-grid"
      role="radiogroup"
      aria-label={copy.phpChoice}
    >
      {PHP_VERSIONS.map((version) => (
        <label
          key={version}
          className="hosting-runtime-option"
          data-active={value === version || undefined}
        >
          <input
            type="radio"
            name={name}
            value={version}
            checked={value === version}
            onChange={() => onChange(version)}
          />
          <span className="hosting-runtime-main">
            <strong>PHP {version}</strong>
            <small>{patches?.[version] ?? PHP_PATCH_FALLBACK[version]}</small>
          </span>
          {version === DEFAULT_PHP_VERSION ? (
            <span className="hosting-runtime-badge">{copy.phpRecommended}</span>
          ) : version === "8.1" ? (
            <span className="hosting-runtime-badge" data-warn>
              {copy.phpEol}
            </span>
          ) : null}
          <span className="hosting-runtime-check" aria-hidden="true">
            ✓
          </span>
        </label>
      ))}
    </div>
  );
}

function MysqlCard({ copy }: { copy: HostingCopy }) {
  return (
    <div
      className="hosting-runtime-grid"
      role="radiogroup"
      aria-label={copy.dbChoice}
    >
      <label className="hosting-runtime-option" data-active>
        <input
          type="radio"
          name="hosting-mysql"
          value={MYSQL_VERSION}
          checked
          readOnly
        />
        <span className="hosting-runtime-main">
          <strong>{copy.mysqlLabel}</strong>
          <small>{copy.mysqlHint}</small>
        </span>
        <span className="hosting-runtime-check" aria-hidden="true">
          ✓
        </span>
      </label>
    </div>
  );
}

async function api<T>(
  path: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const res = await fetch(`/api/hosting/${path}`, {
    headers: { "content-type": "application/json" },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, status: res.status, data };
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function UsageBar({
  label,
  used,
  max,
  text,
}: {
  label: string;
  used: number;
  max: number;
  text: string;
}) {
  const pct = Math.min(100, Math.round((used / Math.max(1, max)) * 100));
  return (
    <div className="hosting-usage-row">
      <span className="hosting-usage-label">{label}</span>
      <span
        className="hosting-bar"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${label} ${pct}%`}
      >
        <span
          className="hosting-bar-fill"
          data-full={pct >= 90 || undefined}
          style={{ width: `${pct}%` }}
        />
      </span>
      <span className="hosting-usage-num">{text}</span>
    </div>
  );
}

function xyzAddress(slug: string): string {
  return `${slug}.host.chengbuwan.xyz`;
}

function de5Address(slug: string): string {
  return `chengbuwan.de5.net/${slug}`;
}

function dpdnsAddress(slug: string): string {
  return `${slug}.chengbuwan.dpdns.org`;
}

function primaryAddress(site: Site): string {
  if (site.primaryDomain === "de5") return de5Address(site.slug);
  if (site.primaryDomain === "dpdns") return dpdnsAddress(site.slug);
  return xyzAddress(site.slug);
}

function statusLabel(copy: HostingCopy, status: Site["status"]): string {
  return {
    active: copy.statusActive,
    pending: copy.statusPending,
    rejected: copy.statusRejected,
    disabled: copy.statusDisabled,
  }[status];
}

export function HostingPage() {
  const locale = getLocale();
  const copy = hostingCopy(locale);
  const queryClient = useQueryClient();
  const { data: session, isPending: sessionPending } = useQuery(sessionQuery);
  const signedIn = Boolean(session?.user);

  const meQuery = useQuery({
    queryKey: ["hosting", "me"],
    queryFn: async () => {
      const res = await api<Me>("me");
      if (!res.ok) throw new Error(res.data.error ?? copy.loadError);
      return res.data;
    },
    enabled: signedIn,
    refetchOnMount: "always",
  });
  const me = meQuery.data;

  const [slug, setSlug] = useState("");
  const [domainChoice, setDomainChoice] = useState<"xyz" | "de5" | "dpdns">(
    "xyz",
  );
  const [slugState, setSlugState] = useState<{
    kind: "idle" | "checking" | "ok" | "bad";
    text: string;
  }>({ kind: "idle", text: "" });
  const [mode, setMode] = useState<"single" | "zip" | "paste" | "wordpress">(
    "single",
  );
  const [tab, setTab] = useState<
    "overview" | "sites" | "publish" | "files" | "domain" | "settings" | "db"
  >("overview");
  const [phpChoice, setPhpChoice] = useState<PhpVersion>(DEFAULT_PHP_VERSION);
  const [phpDraft, setPhpDraft] = useState<Record<string, PhpVersion>>({});
  const [filesSlug, setFilesSlug] = useState("");
  const [siteFiles, setSiteFiles] = useState<SiteFile[] | null>(null);
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesError, setFilesError] = useState("");
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [editor, setEditor] = useState<{
    path: string;
    content: string;
    original: string;
    isNew: boolean;
  } | null>(null);
  const [editorLoading, setEditorLoading] = useState("");
  const [editorBusy, setEditorBusy] = useState(false);
  const [editorMsg, setEditorMsg] = useState<{
    kind: "ok" | "warn" | "error";
    text: string;
  } | null>(null);
  const [newPath, setNewPath] = useState("");
  const [showNew, setShowNew] = useState(false);
  const filesSeq = useRef(0);
  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [fileCheck, setFileCheck] = useState<{
    kind: "checking" | "ok" | "error";
    text: string;
  } | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const publishErrorRef = useRef<HTMLDivElement>(null);
  const checkSeq = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [code, setCode] = useState("");
  const [wpTitle, setWpTitle] = useState("");
  const [wpAdminUser, setWpAdminUser] = useState("admin");
  const [wpAdminEmail, setWpAdminEmail] = useState("");
  const [wpAdminPassword, setWpAdminPassword] = useState("");
  const [codeType, setCodeType] = useState<"html" | "php">("html");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    kind: "ok" | "warn" | "error";
    text: string;
    url?: string;
  } | null>(null);
  const [copied, setCopied] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");
  const [domainDraft, setDomainDraft] = useState<Record<string, string>>({});
  const [domainMsg, setDomainMsg] = useState<Record<string, string>>({});
  const [dbInfo, setDbInfo] = useState<Record<string, string> | null>(null);
  const [rootDraft, setRootDraft] = useState<Record<string, string>>({});
  const [extDraft, setExtDraft] = useState<Record<string, string[]>>({});
  const [settingsMsg, setSettingsMsg] = useState<Record<string, string>>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);

  // Debounced suffix availability check.
  useEffect(() => {
    const value = slug.trim().toLowerCase();
    if (!value || !signedIn) {
      setSlugState({ kind: "idle", text: "" });
      return;
    }
    setSlugState({ kind: "checking", text: copy.slugChecking });
    const timer = setTimeout(() => {
      void api<{ available: boolean; reason: string }>(
        `check-slug?slug=${encodeURIComponent(value)}&domain=${domainChoice}`,
      ).then((res) => {
        setSlugState({
          kind: res.data.available ? "ok" : "bad",
          text: res.data.reason ?? "",
        });
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [slug, signedIn, copy.slugChecking, domainChoice]);

  // Re-publishing an existing site starts from its current PHP
  // version, so walking the wizard never silently switches runtime.
  const syncedSlug = useRef("");
  useEffect(() => {
    const value = slug.trim().toLowerCase();
    const existing = me?.sites.find((s) => s.slug === value);
    if (existing && syncedSlug.current !== value) {
      syncedSlug.current = value;
      setPhpChoice(asPhpVersion(existing.phpVersion));
    }
    if (!existing) syncedSlug.current = "";
  }, [slug, me]);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["hosting", "me"] });

  const filesSite = me?.sites.find((s) => s.slug === filesSlug) ?? me?.sites[0];

  async function loadFiles(targetSlug: string) {
    const seq = ++filesSeq.current;
    setFilesLoading(true);
    setFilesError("");
    setPreview(null);
    setPreviewError("");
    setEditor(null);
    setEditorMsg(null);
    const res = await api<{ files: SiteFile[] }>("files", {
      method: "POST",
      body: JSON.stringify({ slug: targetSlug }),
    });
    if (seq !== filesSeq.current) return;
    setFilesLoading(false);
    if (res.ok) setSiteFiles(res.data.files ?? []);
    else {
      setSiteFiles(null);
      setFilesError(res.data.error ?? copy.loadError);
    }
  }

  useEffect(() => {
    if (tab === "files" && filesSite) void loadFiles(filesSite.slug);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, filesSite?.slug]);

  async function openPreview(path: string) {
    if (!filesSite) return;
    setPreviewLoading(path);
    setPreviewError("");
    const res = await api<FilePreview>("file-preview", {
      method: "POST",
      body: JSON.stringify({ slug: filesSite.slug, path }),
    });
    setPreviewLoading("");
    if (res.ok) setPreview({ ...res.data, path });
    else {
      setPreview(null);
      setPreviewError(res.data.error ?? copy.loadError);
    }
  }

  async function openEditor(path: string) {
    if (!filesSite) return;
    setEditorLoading(path);
    setEditorMsg(null);
    const res = await api<{ content: string }>("file-edit", {
      method: "POST",
      body: JSON.stringify({ slug: filesSite.slug, path }),
    });
    setEditorLoading("");
    if (res.ok) {
      setPreview(null);
      setEditor({
        path,
        content: res.data.content ?? "",
        original: res.data.content ?? "",
        isNew: false,
      });
    } else {
      setEditorMsg({ kind: "error", text: res.data.error ?? copy.loadError });
    }
  }

  function startNewFile() {
    const path = newPath.trim().replace(/\\/g, "/");
    if (!isEditablePath(path)) {
      setEditorMsg({ kind: "error", text: copy.fileNewPath });
      return;
    }
    setEditorMsg(null);
    setPreview(null);
    setShowNew(false);
    setNewPath("");
    setEditor({ path, content: "", original: "", isNew: true });
  }

  async function saveEditor() {
    if (!filesSite || !editor) return;
    setEditorBusy(true);
    setEditorMsg(null);
    const res = await api<{ verdict: string; reason?: string }>("file-save", {
      method: "POST",
      body: JSON.stringify({
        slug: filesSite.slug,
        path: editor.path,
        content: editor.content,
      }),
    });
    setEditorBusy(false);
    if (!res.ok) {
      setEditorMsg({ kind: "error", text: res.data.error ?? copy.loadError });
      return;
    }
    const verdict = res.data.verdict;
    setEditorMsg({
      kind:
        verdict === "pass" ? "ok" : verdict === "pending" ? "warn" : "error",
      text:
        (verdict === "pass"
          ? copy.editorPass
          : verdict === "pending"
            ? copy.editorPending
            : copy.editorReject) +
        (res.data.reason ? ` ${res.data.reason}` : ""),
    });
    if (verdict === "pass") {
      setEditor({ ...editor, original: editor.content, isNew: false });
    }
    void refresh();
    if (verdict === "pass") {
      const list = await api<{ files: SiteFile[] }>("files", {
        method: "POST",
        body: JSON.stringify({ slug: filesSite.slug }),
      });
      if (list.ok) setSiteFiles(list.data.files ?? []);
    }
  }

  async function deleteFile(path: string) {
    if (!filesSite) return;
    if (!window.confirm(`${copy.fileDeleteConfirm}\n${path}`)) return;
    setEditorBusy(true);
    setEditorMsg(null);
    const res = await api<{ verdict: string; reason?: string }>("file-save", {
      method: "POST",
      body: JSON.stringify({ slug: filesSite.slug, path, delete: true }),
    });
    setEditorBusy(false);
    if (!res.ok) {
      setEditorMsg({ kind: "error", text: res.data.error ?? copy.loadError });
      return;
    }
    const verdict = res.data.verdict;
    setEditorMsg({
      kind:
        verdict === "pass" ? "ok" : verdict === "pending" ? "warn" : "error",
      text:
        (verdict === "pass"
          ? copy.editorPass
          : verdict === "pending"
            ? copy.editorPending
            : copy.editorReject) +
        (res.data.reason ? ` ${res.data.reason}` : ""),
    });
    void refresh();
    if (verdict === "pass") void loadFiles(filesSite.slug);
  }

  async function renameFile(path: string) {
    if (!filesSite) return;
    const input = window.prompt(`${copy.fileRenamePrompt}\n${path}`, path);
    if (input === null) return;
    const renameTo = input.trim().replace(/\\/g, "/");
    if (!renameTo || renameTo === path) return;
    setEditorBusy(true);
    setEditorMsg(null);
    const res = await api<{ verdict: string; reason?: string }>("file-save", {
      method: "POST",
      body: JSON.stringify({ slug: filesSite.slug, path, renameTo }),
    });
    setEditorBusy(false);
    if (!res.ok) {
      setEditorMsg({ kind: "error", text: res.data.error ?? copy.loadError });
      return;
    }
    const verdict = res.data.verdict;
    setEditorMsg({
      kind:
        verdict === "pass" ? "ok" : verdict === "pending" ? "warn" : "error",
      text:
        (verdict === "pass"
          ? copy.editorPass
          : verdict === "pending"
            ? copy.editorPending
            : copy.editorReject) +
        (res.data.reason ? ` ${res.data.reason}` : ""),
    });
    void refresh();
    if (verdict === "pass") void loadFiles(filesSite.slug);
  }

  // Upload one local file into the site (same-name overwrites), so
  // updating a single file needs no zip re-publish. Bytes go as
  // base64 through file-save, which republishes the whole tree
  // through the same review chain as every other save.
  async function uploadFile(picked: File) {
    if (!filesSite) return;
    const input = window.prompt(copy.fileUploadPrompt, picked.name);
    if (input === null) return;
    const path = parseRenamePath(input);
    if (!path) {
      setEditorMsg({ kind: "error", text: copy.fileUploadBadPath });
      return;
    }
    const exists = (siteFiles ?? []).some(
      (f) => f.path.toLowerCase() === path.toLowerCase(),
    );
    if (exists && !window.confirm(`${copy.fileUploadOverwrite}\n${path}`)) {
      return;
    }
    setEditorBusy(true);
    setEditorMsg(null);
    const buf = new Uint8Array(await picked.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) {
      bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    }
    const res = await api<{ verdict: string; reason?: string }>("file-save", {
      method: "POST",
      body: JSON.stringify({
        slug: filesSite.slug,
        path,
        contentB64: btoa(bin),
      }),
    });
    setEditorBusy(false);
    if (!res.ok) {
      setEditorMsg({ kind: "error", text: res.data.error ?? copy.loadError });
      return;
    }
    const verdict = res.data.verdict;
    setEditorMsg({
      kind:
        verdict === "pass" ? "ok" : verdict === "pending" ? "warn" : "error",
      text:
        (verdict === "pass"
          ? copy.editorPass
          : verdict === "pending"
            ? copy.editorPending
            : copy.editorReject) +
        (res.data.reason ? ` ${res.data.reason}` : ""),
    });
    void refresh();
    if (verdict === "pass") void loadFiles(filesSite.slug);
  }

  async function copyText(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 1600);
    } catch {
      setCopied("");
    }
  }

  // Pre-check the chosen file in the browser, mirroring the server rules
  // (entry file at zip root, one wrapping folder unwrapped), so a bad
  // zip is flagged where it was picked instead of after publishing.
  async function checkFile(picked: File, forMode: typeof mode) {
    const seq = ++checkSeq.current;
    const ext = (picked.name.split(".").pop() ?? "").toLowerCase();
    if (forMode === "zip" && ext !== "zip") {
      setFileCheck({ kind: "error", text: copy.fileNeedZip });
      return;
    }
    if (ext !== "zip") {
      setFileCheck(
        ["html", "htm", "php"].includes(ext)
          ? { kind: "ok", text: copy.fileSingleOk }
          : { kind: "error", text: copy.fileSingleBad },
      );
      return;
    }
    setFileCheck({ kind: "checking", text: copy.fileChecking });
    try {
      const { unzipSync } = await import("fflate");
      const bytes = new Uint8Array(await picked.arrayBuffer());
      const entries: Array<{ path: string; size: number }> = [];
      unzipSync(bytes, {
        filter: (entry) => {
          const path = entry.name.replace(/\\/g, "/").replace(/^\.\//, "");
          const base = (path.split("/").pop() ?? "").toLowerCase();
          if (
            path &&
            !path.endsWith("/") &&
            !path.includes("__MACOSX/") &&
            ![".ds_store", "thumbs.db", "desktop.ini"].includes(base)
          ) {
            entries.push({ path, size: entry.originalSize ?? 0 });
          }
          return false; // list only, never decompress in the browser
        },
      });
      if (seq !== checkSeq.current) return;
      let paths = entries.map((e) => e.path);
      const tops = new Set(paths.map((p) => p.split("/")[0]));
      if (
        tops.size === 1 &&
        paths.every((p) => p.includes("/")) &&
        !paths.some((p) => p === "index.html" || p === "index.php")
      ) {
        const prefix = `${[...tops][0]}/`;
        paths = paths.map((p) => p.slice(prefix.length));
      }
      const total = entries.reduce((sum, e) => sum + e.size, 0);
      setFileCheck(
        paths.some((p) => ["index.html", "index.htm", "index.php"].includes(p))
          ? {
              kind: "ok",
              text: copy.fileZipOk(entries.length, formatBytes(total)),
            }
          : { kind: "error", text: copy.fileNoIndex },
      );
    } catch {
      if (seq === checkSeq.current) {
        setFileCheck({ kind: "error", text: copy.fileBadZip });
      }
    }
  }

  function chooseFile(picked: File | null) {
    setFile(picked);
    setPublishError(null);
    if (picked) void checkFile(picked, mode);
    else {
      checkSeq.current += 1;
      setFileCheck(null);
    }
  }

  // Publish errors render next to the publish button; bring them into
  // view so a tap at the bottom never fails silently off-screen.
  useEffect(() => {
    if (publishError) {
      publishErrorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [publishError]);

  async function publish() {
    const value = slug.trim().toLowerCase();
    if (!value) {
      setNotice({ kind: "error", text: copy.slugHint });
      setPublishError(copy.slugHint);
      return;
    }
    if (
      mode !== "paste" &&
      mode !== "wordpress" &&
      fileCheck?.kind === "error"
    ) {
      setPublishError(fileCheck.text);
      return;
    }
    setBusy(true);
    setNotice(null);
    setPublishError(null);
    try {
      let payload: Record<string, unknown> = {
        slug: value,
        primaryDomain: domainChoice,
        phpVersion: phpChoice,
        mysqlVersion: MYSQL_VERSION,
      };
      if (mode === "wordpress") {
        const res = await api<{ url: string; adminUrl: string }>(
          "install-wordpress",
          {
            method: "POST",
            body: JSON.stringify({
              ...payload,
              title: wpTitle,
              adminUser: wpAdminUser,
              adminEmail: wpAdminEmail,
              adminPassword: wpAdminPassword,
            }),
          },
        );
        if (!res.ok) {
          setNotice({
            kind: "error",
            text: res.data.error ?? copy.loadError,
          });
          setPublishError(res.data.error ?? copy.loadError);
          return;
        }
        setNotice({ kind: "ok", text: copy.wpOk, url: res.data.adminUrl });
        await refresh();
        return;
      }
      if (mode === "paste") {
        payload = { ...payload, mode: "paste", code, codeType };
      } else {
        if (!file) {
          setNotice({ kind: "error", text: copy.dropHint });
          setPublishError(copy.dropHint);
          return;
        }
        const buf = new Uint8Array(await file.arrayBuffer());
        let bin = "";
        for (let i = 0; i < buf.length; i += 0x8000) {
          bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
        }
        const isZip = file.name.toLowerCase().endsWith(".zip");
        payload = {
          ...payload,
          mode: isZip || mode === "zip" ? "zip" : "single",
          fileName: file.name,
          contentB64: btoa(bin),
        };
      }
      const res = await api<{
        verdict: string;
        reason: string;
        url: string;
      }>("publish", { method: "POST", body: JSON.stringify(payload) });
      if (!res.ok) {
        setNotice({
          kind: "error",
          text: res.data.error ?? copy.loadError,
        });
        setPublishError(res.data.error ?? copy.loadError);
        return;
      }
      if (res.data.verdict === "pass") {
        setNotice({ kind: "ok", text: copy.publishOk, url: res.data.url });
      } else if (res.data.verdict === "pending") {
        // Show why it did not pass auto-review, not just "in review".
        setNotice({
          kind: "warn",
          text: res.data.reason
            ? `${copy.publishPending}。${copy.reviewReasonLabel}：${res.data.reason}`
            : copy.publishPending,
        });
      } else {
        setNotice({
          kind: "error",
          text: `${copy.publishRejected}：${res.data.reason}`,
        });
        setPublishError(`${copy.publishRejected}：${res.data.reason}`);
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function removeSite(site: Site) {
    const res = await api("delete", {
      method: "POST",
      body: JSON.stringify({ slug: site.slug }),
    });
    setConfirmDelete("");
    if (!res.ok) {
      setNotice({ kind: "error", text: res.data.error ?? copy.loadError });
      return;
    }
    await refresh();
  }

  async function domainAction(site: Site, action: string) {
    const res = await api<{
      instruction?: string;
      message?: string;
      domainStatus?: string;
    }>(action, {
      method: "POST",
      body: JSON.stringify({
        slug: site.slug,
        domain: domainDraft[site.slug] ?? site.customDomain ?? "",
      }),
    });
    setDomainMsg((prev) => ({
      ...prev,
      [site.slug]:
        res.data.instruction ??
        res.data.message ??
        res.data.error ??
        (res.ok ? "OK" : copy.loadError),
    }));
    await refresh();
  }

  async function sslAction(
    site: Site,
    action: string,
    extra: Record<string, unknown> = {},
  ) {
    if (action === "ssl-force" && extra.forceHttps === true) {
      if (!window.confirm(copy.sslForceConfirm)) return;
    }
    const res = await api<{ message?: string }>(action, {
      method: "POST",
      body: JSON.stringify({ slug: site.slug, ...extra }),
    });
    setDomainMsg((prev) => ({
      ...prev,
      [site.slug]: res.data.message ?? res.data.error ?? "",
    }));
    await refresh();
  }

  const sslPolling = (me?.sites ?? [])
    .filter(
      (s) =>
        s.sslEnabled &&
        (s.sslStatus === "issuing" ||
          s.sslStatus === "challenge" ||
          s.sslStatus === "pending_dns"),
    )
    .map((s) => s.slug)
    .join(",");
  useEffect(() => {
    if (!sslPolling) return;
    const slugs = sslPolling.split(",");
    const timer = setInterval(() => {
      void (async () => {
        for (const slug of slugs) {
          await api("ssl-status", {
            method: "POST",
            body: JSON.stringify({ slug }),
          });
        }
        await refresh();
      })();
    }, 10_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sslPolling]);

  async function saveSettings(site: Site) {
    const version = phpDraft[site.slug] ?? asPhpVersion(site.phpVersion);
    const catalog = me ? extCatalogFor(me, version) : [];
    const available = new Set(
      catalog.filter((e) => e.available).map((e) => e.name),
    );
    const extensions = (extDraft[site.slug] ?? site.extensions ?? []).filter(
      (name) => catalog.length === 0 || available.has(name),
    );
    const res = await api<{ message?: string }>("site-settings", {
      method: "POST",
      body: JSON.stringify({
        slug: site.slug,
        rootDir: rootDraft[site.slug] ?? site.rootDir ?? "",
        extensions,
        phpVersion: version,
      }),
    });
    setSettingsMsg((prev) => ({
      ...prev,
      [site.slug]: res.ok
        ? copy.settingsSaved
        : (res.data.error ?? copy.loadError),
    }));
    await refresh();
  }

  async function dbAction(action: string) {
    const res = await api<Record<string, string>>(action, {
      method: "POST",
      body: "{}",
    });
    if (res.ok) setDbInfo(res.data);
    else setNotice({ kind: "error", text: res.data.error ?? copy.loadError });
    await refresh();
  }

  const navItems = [
    ["overview", copy.navOverview],
    ["sites", copy.navSites],
    ["publish", copy.navPublish],
    ["files", copy.navFiles],
    ["domain", copy.navDomain],
    ["settings", copy.navSettings],
    ["db", copy.navDb],
  ] as const;

  const domainBlock = (site: Site) => (
    <article key={site.slug} className="hosting-panel-card">
      <div className="hosting-card-top">
        <strong className="hosting-card-url">{primaryAddress(site)}</strong>
        <span className="hosting-badge" data-status={site.status}>
          {statusLabel(copy, site.status)}
        </span>
      </div>
      <div className="hosting-domain">
        <strong>{copy.domainTitle}</strong>
        {site.customDomain ? (
          <p className="hosting-card-meta">
            {site.customDomain} ·{" "}
            {site.domainStatus === "active"
              ? copy.domainActive
              : site.domainStatus === "pending_activation"
                ? copy.domainPendingActivation
                : copy.domainPendingDns}
          </p>
        ) : (
          <p className="hosting-card-meta">{copy.domainHint}</p>
        )}
        <div className="hosting-domain-row">
          <input
            value={domainDraft[site.slug] ?? site.customDomain ?? ""}
            onChange={(e) =>
              setDomainDraft((prev) => ({
                ...prev,
                [site.slug]: e.target.value,
              }))
            }
            placeholder={copy.domainPlaceholder}
            aria-label={copy.domainTitle}
          />
          <button
            type="button"
            onClick={() => void domainAction(site, "domain")}
          >
            {copy.domainBind}
          </button>
          <button
            type="button"
            onClick={() => void domainAction(site, "domain-verify")}
          >
            {copy.domainVerify}
          </button>
          {site.customDomain ? (
            <button
              type="button"
              onClick={() => void domainAction(site, "domain-remove")}
            >
              {copy.domainRemove}
            </button>
          ) : null}
        </div>
        {domainMsg[site.slug] ? (
          <p className="hosting-hint">{domainMsg[site.slug]}</p>
        ) : null}
        <div className="hosting-ssl">
          <p className="hosting-card-meta">{copy.sslFreeDomain}</p>
        </div>
        {site.customDomain ? (
          <div className="hosting-ssl">
            <strong>{copy.sslTitle}</strong>
            <p className="hosting-card-meta">
              {!site.sslEnabled
                ? copy.sslHint
                : site.sslStatus === "issued"
                  ? `${copy.sslIssued}${site.sslExpiresAt ? ` · ${copy.sslExpires} ${new Date(site.sslExpiresAt).toLocaleDateString()}` : ""}。${copy.sslIssuedNote}`
                  : site.sslStatus === "failed"
                    ? `${copy.sslFailed}：${site.sslError ?? ""}`
                    : site.sslStatus === "pending_dns"
                      ? `${copy.sslPendingDns}：${site.sslError ?? ""}`
                      : copy.sslIssuing}
            </p>
            {site.sslDnsName && site.sslDnsValue ? (
              <p className="hosting-card-meta">
                {copy.sslTxtLabel}
                <br />
                <code>{site.sslDnsName}</code>
                <br />
                <code>{site.sslDnsValue}</code>
              </p>
            ) : null}
            <div className="hosting-domain-row">
              {!site.sslEnabled || site.sslStatus === "failed" ? (
                <button
                  type="button"
                  onClick={() => void sslAction(site, "ssl-enable")}
                >
                  {site.sslStatus === "failed" ? copy.sslRetry : copy.sslEnable}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void sslAction(site, "ssl-status")}
                  >
                    {copy.domainVerify}
                  </button>
                  <button
                    type="button"
                    onClick={() => void sslAction(site, "ssl-disable")}
                  >
                    {copy.sslDisable}
                  </button>
                </>
              )}
            </div>
            {site.sslStatus === "issued" ? (
              <label className="hosting-ssl-force">
                <input
                  type="checkbox"
                  checked={site.forceHttps === true}
                  onChange={(e) =>
                    void sslAction(site, "ssl-force", {
                      forceHttps: e.target.checked,
                    })
                  }
                />
                {copy.sslForce}
              </label>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );

  const dbZh = locale.startsWith("zh");
  const dbGuideName =
    dbInfo?.name ?? me?.database?.name ?? (dbZh ? "你的库名" : "your-db-name");
  const dbGuideUser =
    dbInfo?.user ?? me?.database?.user ?? (dbZh ? "你的用户名" : "your-username");
  const dbGuidePassword = dbZh ? "你的密码" : "your-password";
  const dbPdoCode = `<?php
$pdo = new PDO(
    'mysql:host=127.0.0.1;port=3307;dbname=${dbGuideName};charset=utf8mb4',
    '${dbGuideUser}',
    '${dbGuidePassword}',
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);`;
  const dbMysqliCode = `<?php
$db = new mysqli('127.0.0.1', '${dbGuideUser}', '${dbGuidePassword}', '${dbGuideName}', 3307);
$db->set_charset('utf8mb4');`;

  return (
    <div className="hosting-page">
      <header className="hosting-heading">
        <h1>{copy.title}</h1>
        <p>{copy.intro}</p>
        <div className="hosting-facts">
          {copy.facts.map(([big, small]) => (
            <div key={big} className="hosting-fact">
              <strong>{big}</strong>
              <span>{small}</span>
            </div>
          ))}
        </div>
        <div className="hosting-hero-actions">
          {signedIn ? (
            <Button
              onClick={() => {
                setTab("publish");
                setStep(1);
              }}
            >
              {copy.start}
            </Button>
          ) : (
            <a
              className={buttonClass({ variant: "primary" })}
              href="/login?redirectTo=/hosting"
            >
              {copy.loginFirst}
            </a>
          )}
          <a
            className={buttonClass({ variant: "regular" })}
            href="https://hello.host.chengbuwan.xyz/"
            target="_blank"
            rel="noreferrer"
          >
            {copy.demo}
          </a>
          <a
            className={buttonClass({ variant: "regular" })}
            href="/hosting/status"
          >
            {copy.statusEntry}
          </a>
        </div>
        {!signedIn && !sessionPending ? (
          <p className="hosting-hint">{copy.loginHint}</p>
        ) : null}
      </header>

      {notice ? (
        <div className="hosting-notice" data-kind={notice.kind} role="status">
          <span>{notice.text}</span>
          {notice.url ? (
            <span className="hosting-notice-url">
              <a href={notice.url} target="_blank" rel="noreferrer">
                {notice.url}
              </a>
              <button
                type="button"
                onClick={() => void copyText(notice.url ?? "", "notice")}
              >
                {copied === "notice" ? copy.copied : copy.copyLink}
              </button>
              <QrCode value={notice.url} size={104} />
            </span>
          ) : null}
        </div>
      ) : null}

      {signedIn ? (
        meQuery.isPending ? (
          <p className="hosting-hint">…</p>
        ) : meQuery.isError || !me ? (
          <p className="hosting-hint">{copy.loadError}</p>
        ) : (
          <div className="hosting-shell">
            <nav className="hosting-nav" aria-label={copy.title}>
              {navItems.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  data-active={tab === key || undefined}
                  aria-current={tab === key ? "page" : undefined}
                  onClick={() => setTab(key)}
                >
                  {label}
                  {key === "sites" ? (
                    <span className="hosting-nav-count">{me.sites.length}</span>
                  ) : null}
                </button>
              ))}
            </nav>
            <div className="hosting-main">
              {!me.originOk ? (
                <p className="hosting-notice" data-kind="warn">
                  {copy.originDown}
                </p>
              ) : null}
              {tab === "overview" ? (
                <section className="hosting-panel">
                  <h2>
                    {copy.usageTitle}
                    <span className="hosting-php">
                      PHP 8.1–8.5 · {me.mysqlVersionLabel ?? copy.mysqlLabel}
                    </span>
                  </h2>
                  <p className="hosting-hint">{copy.overviewHint}</p>
                  <UsageBar
                    label={copy.usageSites}
                    used={me.usage.sites}
                    max={me.usage.maxSites}
                    text={`${me.usage.sites} / ${me.usage.maxSites}`}
                  />
                  <UsageBar
                    label={copy.usageFiles}
                    used={me.usage.fileBytes}
                    max={me.usage.maxFileBytes}
                    text={`${formatBytes(me.usage.fileBytes)} / ${formatBytes(me.usage.maxFileBytes)}`}
                  />
                  <UsageBar
                    label={copy.usageDb}
                    used={me.usage.dbBytes}
                    max={me.usage.maxDbBytes}
                    text={`${formatBytes(me.usage.dbBytes)} / ${formatBytes(me.usage.maxDbBytes)}`}
                  />
                  {me.usage.dbReadonly ? (
                    <p className="hosting-hint">{copy.dbReadonly}</p>
                  ) : null}
                  <p className="hosting-hint">
                    {copy.planLine(
                      me.plan === "go"
                        ? "Go"
                        : me.plan === "plus"
                          ? "Plus"
                          : me.plan === "pro"
                            ? "Pro"
                            : copy.freePlanName,
                    )}
                    {me.planExpiresAt
                      ? ` · ${new Date(me.planExpiresAt).toLocaleDateString()}`
                      : ""}
                    {" · "}
                    <a href="/pricing">{copy.planUpgrade}</a>
                  </p>
                </section>
              ) : null}

              {tab === "sites" ? (
                <section className="hosting-panel">
                  <h2>{copy.mySites}</h2>
                  {me.sites.length === 0 ? (
                    <div className="hosting-empty">
                      <strong>{copy.emptyTitle}</strong>
                      <p>{copy.emptyHint}</p>
                      <div className="hosting-hero-actions hosting-empty-action">
                        <Button
                          onClick={() => {
                            setTab("publish");
                            setStep(1);
                          }}
                        >
                          {copy.start}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="hosting-table-wrap">
                      <table className="hosting-table">
                        <thead>
                          <tr>
                            <th>{copy.colSite}</th>
                            <th>{copy.colStatus}</th>
                            <th>{copy.colRuntime}</th>
                            <th>{copy.colUsage}</th>
                            <th>{copy.colViews}</th>
                            <th>{copy.colUpdated}</th>
                            <th>{copy.colActions}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {me.sites.map((site) => (
                            <tr key={site.slug}>
                              <td data-label={copy.colSite}>
                                <a
                                  className="hosting-card-url"
                                  href={site.url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {primaryAddress(site)}
                                </a>
                                {site.reviewReason ? (
                                  <span className="hosting-card-reason">
                                    {copy.reviewReasonLabel}：
                                    {site.reviewReason}
                                  </span>
                                ) : null}
                              </td>
                              <td data-label={copy.colStatus}>
                                <span
                                  className="hosting-badge"
                                  data-status={site.status}
                                >
                                  {statusLabel(copy, site.status)}
                                </span>
                              </td>
                              <td data-label={copy.colRuntime}>
                                PHP {asPhpVersion(site.phpVersion)}
                                <span className="hosting-legacy">
                                  {me.mysqlVersionLabel ?? copy.mysqlLabel}
                                </span>
                              </td>
                              <td data-label={copy.colUsage}>
                                {formatBytes(site.sizeBytes)} · {site.fileCount}{" "}
                                {copy.files}
                              </td>
                              <td data-label={copy.colViews}>{site.views}</td>
                              <td data-label={copy.colUpdated}>
                                {new Date(site.updatedAt).toLocaleDateString(
                                  locale === "en" ? "en-US" : "zh-CN",
                                )}
                              </td>
                              <td data-label={copy.colActions}>
                                <div className="hosting-row-actions">
                                  <a
                                    href={site.url}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    {copy.open}
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void copyText(site.url, site.slug)
                                    }
                                  >
                                    {copied === site.slug
                                      ? copy.copied
                                      : copy.copyLink}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSlug(site.slug);
                                      setDomainChoice(
                                        site.primaryDomain ?? "xyz",
                                      );
                                      setPhpChoice(
                                        asPhpVersion(site.phpVersion),
                                      );
                                      setTab("publish");
                                      setStep(3);
                                    }}
                                  >
                                    {copy.update}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setTab("domain")}
                                  >
                                    {copy.navDomain}
                                  </button>
                                  {confirmDelete === site.slug ? (
                                    <>
                                      <span className="hosting-confirm-text">
                                        {copy.removeConfirm}
                                      </span>
                                      <button
                                        type="button"
                                        className="hosting-danger"
                                        onClick={() => void removeSite(site)}
                                      >
                                        {copy.confirmRemove}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDelete("")}
                                      >
                                        {copy.cancel}
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      className="hosting-danger"
                                      onClick={() =>
                                        setConfirmDelete(site.slug)
                                      }
                                    >
                                      {copy.remove}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              ) : null}
              {tab === "publish" ? (
                <section className="hosting-panel">
                  <h2>{copy.publishTitle}</h2>
                  <ol className="hosting-steps">
                    {[copy.step1, copy.stepRuntime, copy.step2, copy.step3].map(
                      (label, i) => (
                        <li
                          key={label}
                          data-active={step === i + 1 || undefined}
                          data-done={step > i + 1 || undefined}
                        >
                          <span>{i + 1}</span>
                          {label}
                        </li>
                      ),
                    )}
                  </ol>

                  {step === 1 ? (
                    <>
                      <div className="hosting-field">
                        <span>{copy.domainChoice}</span>
                        <div
                          className="hosting-domain-choice"
                          role="radiogroup"
                          aria-label={copy.domainChoice}
                        >
                          {(
                            [
                              ["xyz", copy.domainXyz, copy.domainXyzHint],
                              ["de5", copy.domainDe5, copy.domainDe5Hint],
                              ["dpdns", copy.domainDpdns, copy.domainDpdnsHint],
                            ] as const
                          ).map(([key, label, hint]) => (
                            <label
                              key={key}
                              className="hosting-domain-option"
                              data-active={domainChoice === key || undefined}
                            >
                              <input
                                type="radio"
                                name="hosting-domain"
                                value={key}
                                checked={domainChoice === key}
                                onChange={() => setDomainChoice(key)}
                              />
                              <span>
                                <strong>{label}</strong>
                                <small>{hint}</small>
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <label className="hosting-field">
                        <span>{copy.slugLabel}</span>
                        <span className="hosting-slug-row">
                          {domainChoice === "de5" ? (
                            <span className="hosting-slug-prefix">
                              chengbuwan.de5.net/
                            </span>
                          ) : null}
                          <input
                            value={slug}
                            onChange={(e) =>
                              setSlug(
                                e.target.value.toLowerCase().replace(/\s/g, ""),
                              )
                            }
                            placeholder="1"
                            maxLength={32}
                            autoCapitalize="none"
                            autoCorrect="off"
                          />
                          {domainChoice === "xyz" ? (
                            <span className="hosting-slug-prefix">
                              .host.chengbuwan.xyz
                            </span>
                          ) : domainChoice === "dpdns" ? (
                            <span className="hosting-slug-prefix">
                              .chengbuwan.dpdns.org
                            </span>
                          ) : null}
                        </span>
                        <small data-kind={slugState.kind}>
                          {slugState.text || copy.slugHint}
                        </small>
                      </label>
                      <div className="hosting-hero-actions">
                        <Button
                          disabled={!slug.trim() || slugState.kind === "bad"}
                          onClick={() => setStep(2)}
                        >
                          {copy.next}
                        </Button>
                      </div>
                    </>
                  ) : null}

                  {step === 2 ? (
                    <>
                      <p className="hosting-hint">{copy.runtimeHint}</p>
                      <div className="hosting-field">
                        <span>{copy.phpChoice}</span>
                        <PhpVersionCards
                          copy={copy}
                          patches={me.phpVersions}
                          value={phpChoice}
                          onChange={setPhpChoice}
                          name="hosting-php-publish"
                        />
                      </div>
                      <div className="hosting-field">
                        <span>{copy.dbChoice}</span>
                        <MysqlCard copy={copy} />
                      </div>
                      <div className="hosting-hero-actions">
                        <button
                          type="button"
                          className="hosting-ghost-btn"
                          onClick={() => setStep(1)}
                        >
                          {copy.prev}
                        </button>
                        <Button onClick={() => setStep(3)}>{copy.next}</Button>
                      </div>
                    </>
                  ) : null}

                  {step === 3 ? (
                    <>
                      <div className="hosting-mode-grid" role="tablist">
                        {(
                          [
                            ["single", copy.modeSingle, copy.modeSingleHint],
                            ["zip", copy.modeZip, copy.modeZipHint],
                            ["paste", copy.modePaste, copy.modePasteHint],
                            [
                              "wordpress",
                              copy.modeWordpress,
                              copy.modeWordpressHint,
                            ],
                          ] as const
                        ).map(([key, label, hint]) => (
                          <button
                            key={key}
                            type="button"
                            role="tab"
                            aria-selected={mode === key}
                            data-active={mode === key || undefined}
                            onClick={() => {
                              setMode(key);
                              if (
                                file &&
                                key !== "paste" &&
                                key !== "wordpress"
                              ) {
                                void checkFile(file, key);
                              }
                            }}
                          >
                            <strong>{label}</strong>
                            <span>{hint}</span>
                          </button>
                        ))}
                      </div>
                      {mode === "wordpress" ? (
                        <div className="hosting-wp-form">
                          <p className="hosting-hint">{copy.wpHint}</p>
                          <label className="hosting-field">
                            <span>{copy.wpTitle}</span>
                            <input
                              value={wpTitle}
                              onChange={(e) => setWpTitle(e.target.value)}
                              maxLength={80}
                            />
                          </label>
                          <label className="hosting-field">
                            <span>{copy.wpAdminUser}</span>
                            <input
                              value={wpAdminUser}
                              onChange={(e) => setWpAdminUser(e.target.value)}
                              autoCapitalize="none"
                              autoCorrect="off"
                            />
                          </label>
                          <label className="hosting-field">
                            <span>{copy.wpAdminEmail}</span>
                            <input
                              value={wpAdminEmail}
                              onChange={(e) => setWpAdminEmail(e.target.value)}
                              type="email"
                              autoCapitalize="none"
                              autoCorrect="off"
                            />
                          </label>
                          <label className="hosting-field">
                            <span>{copy.wpAdminPassword}</span>
                            <input
                              value={wpAdminPassword}
                              onChange={(e) =>
                                setWpAdminPassword(e.target.value)
                              }
                              type="password"
                              autoComplete="new-password"
                            />
                          </label>
                        </div>
                      ) : mode !== "paste" ? (
                        <>
                          <div
                            className="hosting-drop"
                            data-dragging={dragging || undefined}
                            data-invalid={
                              fileCheck?.kind === "error" || undefined
                            }
                            onDragOver={(e) => {
                              e.preventDefault();
                              setDragging(true);
                            }}
                            onDragLeave={() => setDragging(false)}
                            onDrop={(e) => {
                              e.preventDefault();
                              setDragging(false);
                              const dropped = e.dataTransfer.files[0];
                              if (dropped) chooseFile(dropped);
                            }}
                            onClick={() => fileInput.current?.click()}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") fileInput.current?.click();
                            }}
                          >
                            <input
                              ref={fileInput}
                              type="file"
                              accept={
                                mode === "zip" ? ".zip" : ".html,.htm,.php,.zip"
                              }
                              hidden
                              onChange={(e) =>
                                chooseFile(e.target.files?.[0] ?? null)
                              }
                            />
                            {file ? (
                              <span>
                                <strong>{file.name}</strong> ·{" "}
                                {formatBytes(file.size)}
                              </span>
                            ) : (
                              <span>{copy.dropHint}</span>
                            )}
                            <small>{copy.dropZipHint}</small>
                          </div>
                          {file && fileCheck ? (
                            <p
                              className="hosting-file-check"
                              data-kind={fileCheck.kind}
                              role={
                                fileCheck.kind === "error" ? "alert" : undefined
                              }
                            >
                              {fileCheck.text}
                            </p>
                          ) : null}
                        </>
                      ) : (
                        <div className="hosting-paste">
                          <div className="hosting-tabs">
                            {(["html", "php"] as const).map((t) => (
                              <button
                                key={t}
                                type="button"
                                data-active={codeType === t || undefined}
                                onClick={() => setCodeType(t)}
                              >
                                {t === "html" ? copy.codeHtml : copy.codePhp}
                              </button>
                            ))}
                            <span className="hosting-code-meta">
                              {code ? code.split("\n").length : 0} {copy.lines}{" "}
                              · {formatBytes(new Blob([code]).size)}
                            </span>
                          </div>
                          <textarea
                            value={code}
                            onChange={(e) => setCode(e.target.value)}
                            placeholder={
                              codeType === "php"
                                ? "<?php echo 'hello'; ?>"
                                : "<!doctype html>\n<h1>hello</h1>"
                            }
                            rows={12}
                            spellCheck={false}
                            aria-label={copy.modePaste}
                          />
                          <small>{copy.pasteHint}</small>
                        </div>
                      )}
                      <div className="hosting-hero-actions">
                        <button
                          type="button"
                          className="hosting-ghost-btn"
                          onClick={() => setStep(2)}
                        >
                          {copy.prev}
                        </button>
                        <Button
                          disabled={
                            mode === "wordpress"
                              ? !wpAdminUser.trim() ||
                                !wpAdminEmail.includes("@") ||
                                wpAdminPassword.length < 8
                              : mode === "paste"
                                ? !code.trim()
                                : !file || fileCheck?.kind !== "ok"
                          }
                          onClick={() => setStep(4)}
                        >
                          {copy.next}
                        </Button>
                      </div>
                    </>
                  ) : null}

                  {step === 4 ? (
                    <>
                      <dl className="hosting-confirm-grid">
                        <div>
                          <dt>{copy.confirmAddress}</dt>
                          <dd>
                            {domainChoice === "de5"
                              ? de5Address(slug.trim().toLowerCase())
                              : domainChoice === "dpdns"
                                ? dpdnsAddress(slug.trim().toLowerCase())
                                : xyzAddress(slug.trim().toLowerCase())}
                          </dd>
                        </div>
                        <div>
                          <dt>{copy.confirmContent}</dt>
                          <dd>
                            {mode === "wordpress"
                              ? copy.wpContent
                              : mode === "paste"
                                ? `${copy.modePaste} · ${codeType.toUpperCase()} · ${formatBytes(new Blob([code]).size)}`
                                : file
                                  ? `${file.name} · ${formatBytes(file.size)}`
                                  : copy.noContent}
                          </dd>
                        </div>
                        <div>
                          <dt>{copy.confirmRuntime}</dt>
                          <dd>
                            PHP {phpChoice} (
                            {me.phpVersions?.[phpChoice] ??
                              PHP_PATCH_FALLBACK[phpChoice]}
                            ) · {me.mysqlVersionLabel ?? copy.mysqlLabel}
                          </dd>
                        </div>
                      </dl>
                      <p className="hosting-hint">{copy.confirmReview}</p>
                      <p className="hosting-hint">{copy.rules}</p>
                      {publishError ? (
                        <div
                          ref={publishErrorRef}
                          className="hosting-notice hosting-publish-error"
                          data-kind="error"
                          role="alert"
                        >
                          {publishError}
                        </div>
                      ) : null}
                      <div className="hosting-hero-actions">
                        <button
                          type="button"
                          className="hosting-ghost-btn"
                          onClick={() => setStep(3)}
                        >
                          {copy.prev}
                        </button>
                        <Button
                          onClick={() => void publish()}
                          disabled={
                            busy ||
                            (mode !== "paste" &&
                              mode !== "wordpress" &&
                              fileCheck?.kind === "error")
                          }
                        >
                          {busy
                            ? mode === "wordpress"
                              ? copy.wpInstalling
                              : copy.publishing
                            : mode === "wordpress"
                              ? copy.wpInstall
                              : copy.publish}
                        </Button>
                      </div>
                    </>
                  ) : null}
                </section>
              ) : null}

              {tab === "files" ? (
                <section className="hosting-panel">
                  <h2>{copy.filesTitle}</h2>
                  {me.sites.length === 0 || !filesSite ? (
                    <p className="hosting-hint">{copy.filesEmpty}</p>
                  ) : (
                    <>
                      <p className="hosting-hint">{copy.filesHint}</p>
                      <div className="hosting-files-bar">
                        {me.sites.length > 1 ? (
                          <label className="hosting-files-pick">
                            <span>{copy.filesPickSite}</span>
                            <select
                              value={filesSite.slug}
                              onChange={(e) => setFilesSlug(e.target.value)}
                            >
                              {me.sites.map((site) => (
                                <option key={site.slug} value={site.slug}>
                                  {primaryAddress(site)}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : (
                          <strong className="hosting-card-url">
                            {primaryAddress(filesSite)}
                          </strong>
                        )}
                        <button
                          type="button"
                          className="hosting-ghost-btn"
                          disabled={editorBusy}
                          onClick={() => uploadInput.current?.click()}
                        >
                          {editorBusy ? copy.editorSaving : copy.fileUpload}
                        </button>
                        <input
                          ref={uploadInput}
                          type="file"
                          hidden
                          onChange={(e) => {
                            const picked = e.target.files?.[0];
                            e.target.value = "";
                            if (picked) void uploadFile(picked);
                          }}
                        />
                        <button
                          type="button"
                          className="hosting-ghost-btn"
                          onClick={() => setShowNew((v) => !v)}
                        >
                          {copy.fileNew}
                        </button>
                        <button
                          type="button"
                          className="hosting-ghost-btn"
                          onClick={() => void loadFiles(filesSite.slug)}
                        >
                          {copy.filesRefresh}
                        </button>
                      </div>
                      {showNew ? (
                        <div className="hosting-new-file">
                          <input
                            value={newPath}
                            onChange={(e) => setNewPath(e.target.value)}
                            placeholder={copy.fileNewPath}
                            aria-label={copy.fileNewPath}
                          />
                          <button
                            type="button"
                            className="hosting-ghost-btn"
                            onClick={startNewFile}
                          >
                            {copy.fileNewCreate}
                          </button>
                        </div>
                      ) : null}
                      {filesLoading ? (
                        <p className="hosting-hint">{copy.filesLoading}</p>
                      ) : filesError ? (
                        <p className="hosting-notice" data-kind="error">
                          {filesError}
                        </p>
                      ) : !siteFiles || siteFiles.length === 0 ? (
                        <p className="hosting-hint">{copy.filesNoFiles}</p>
                      ) : (
                        <ul className="hosting-file-list">
                          {siteFiles.map((file) => (
                            <li key={file.path}>
                              <button
                                type="button"
                                className="hosting-file-main"
                                data-active={
                                  preview?.path === file.path ||
                                  editor?.path === file.path ||
                                  undefined
                                }
                                onClick={() => void openPreview(file.path)}
                              >
                                <span className="hosting-file-path">
                                  {file.path}
                                </span>
                                <span className="hosting-file-size">
                                  {previewLoading === file.path
                                    ? copy.previewLoading
                                    : formatBytes(file.size)}
                                </span>
                              </button>
                              {isEditablePath(file.path) ? (
                                <button
                                  type="button"
                                  className="hosting-file-act"
                                  disabled={editorLoading === file.path}
                                  onClick={() => void openEditor(file.path)}
                                >
                                  {editorLoading === file.path
                                    ? copy.editorLoading
                                    : copy.fileEdit}
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="hosting-file-act"
                                disabled={editorBusy}
                                onClick={() => void renameFile(file.path)}
                              >
                                {copy.fileRename}
                              </button>
                              <button
                                type="button"
                                className="hosting-file-act"
                                data-kind="danger"
                                disabled={editorBusy}
                                onClick={() => void deleteFile(file.path)}
                              >
                                {copy.fileDelete}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {editorMsg ? (
                        <p
                          className="hosting-notice"
                          data-kind={
                            editorMsg.kind === "ok"
                              ? "ok"
                              : editorMsg.kind === "warn"
                                ? "warn"
                                : "error"
                          }
                        >
                          {editorMsg.text}
                        </p>
                      ) : null}
                      {editor ? (
                        <div className="hosting-editor-wrap">
                          <div className="hosting-preview-head">
                            <strong>{editor.path}</strong>
                            {editor.content !== editor.original ? (
                              <span>{copy.editorDirty}</span>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => setEditor(null)}
                            >
                              {copy.editorCancel}
                            </button>
                          </div>
                          <CodeEditor
                            value={editor.content}
                            disabled={editorBusy}
                            ariaLabel={editor.path}
                            onChange={(content) =>
                              setEditor({ ...editor, content })
                            }
                          />
                          <div className="hosting-editor-bar">
                            <span className="hosting-hint">
                              {copy.editorHint}
                            </span>
                            <button
                              type="button"
                              className="hosting-editor-save"
                              disabled={
                                editorBusy || editor.content === editor.original
                              }
                              onClick={() => void saveEditor()}
                            >
                              {editorBusy ? copy.editorSaving : copy.editorSave}
                            </button>
                          </div>
                        </div>
                      ) : null}
                      {previewError ? (
                        <p className="hosting-notice" data-kind="error">
                          {previewError}
                        </p>
                      ) : null}
                      {preview ? (
                        <div className="hosting-preview">
                          <div className="hosting-preview-head">
                            <strong>{preview.path}</strong>
                            <span>{formatBytes(preview.size)}</span>
                            <button
                              type="button"
                              onClick={() => setPreview(null)}
                            >
                              {copy.previewClose}
                            </button>
                          </div>
                          {preview.truncated ? (
                            <p className="hosting-hint">
                              {copy.previewTruncated}
                            </p>
                          ) : null}
                          {preview.kind === "text" ? (
                            <pre className="hosting-preview-text">
                              {preview.content.split("\n").map((line, i) => (
                                <span key={i} className="hosting-preview-line">
                                  <span className="hosting-preview-num">
                                    {i + 1}
                                  </span>
                                  {line}
                                  {"\n"}
                                </span>
                              ))}
                            </pre>
                          ) : preview.kind === "image" &&
                            preview.mime.startsWith("image/") ? (
                            <img
                              className="hosting-preview-img"
                              src={`data:${preview.mime};base64,${preview.content}`}
                              alt={preview.path}
                            />
                          ) : preview.kind === "pdf" ? (
                            <>
                              <iframe
                                className="hosting-preview-pdf"
                                src={`data:application/pdf;base64,${preview.content}`}
                                title={preview.path}
                              />
                              <p className="hosting-hint">
                                {copy.previewPdfHint}
                              </p>
                            </>
                          ) : (
                            <p className="hosting-hint">
                              {preview.reason || copy.previewBinary}
                            </p>
                          )}
                        </div>
                      ) : null}
                    </>
                  )}
                </section>
              ) : null}

              {tab === "domain" ? (
                <section className="hosting-panel">
                  <h2>{copy.navDomain}</h2>
                  {me.sites.length === 0 ? (
                    <p className="hosting-hint">{copy.domainEmpty}</p>
                  ) : (
                    <div className="hosting-cards">
                      {me.sites.map((site) => domainBlock(site))}
                    </div>
                  )}
                </section>
              ) : null}

              {tab === "settings" ? (
                <section className="hosting-panel">
                  <h2>{copy.navSettings}</h2>
                  {me.sites.length === 0 ? (
                    <p className="hosting-hint">{copy.settingsEmpty}</p>
                  ) : (
                    <div className="hosting-cards">
                      {me.sites.map((site) => {
                        const enabled =
                          extDraft[site.slug] ?? site.extensions ?? [];
                        const version =
                          phpDraft[site.slug] ?? asPhpVersion(site.phpVersion);
                        return (
                          <article
                            key={site.slug}
                            className="hosting-panel-card"
                          >
                            <div className="hosting-card-top">
                              <strong className="hosting-card-url">
                                {primaryAddress(site)}
                              </strong>
                              <span
                                className="hosting-badge"
                                data-status={site.status}
                              >
                                {statusLabel(copy, site.status)}
                              </span>
                            </div>
                            <div className="hosting-domain">
                              <strong>{copy.phpSwitchTitle}</strong>
                              <p className="hosting-card-meta">
                                {copy.phpSwitchHint}
                              </p>
                              <div className="hosting-runtime-block">
                                <PhpVersionCards
                                  copy={copy}
                                  patches={me.phpVersions}
                                  value={version}
                                  onChange={(v) =>
                                    setPhpDraft((prev) => ({
                                      ...prev,
                                      [site.slug]: v,
                                    }))
                                  }
                                  name={`hosting-php-${site.slug}`}
                                />
                              </div>
                              <p className="hosting-card-meta">
                                {copy.mysqlCurrent}：
                                {me.mysqlVersionLabel ?? copy.mysqlLabel}
                              </p>
                            </div>
                            <div className="hosting-domain">
                              <strong>{copy.rootDirTitle}</strong>
                              <p className="hosting-card-meta">
                                {copy.rootDirHint}
                              </p>
                              <div className="hosting-domain-row">
                                <span className="hosting-root-prefix">
                                  /{site.slug}/
                                </span>
                                <input
                                  value={
                                    rootDraft[site.slug] ?? site.rootDir ?? ""
                                  }
                                  onChange={(e) =>
                                    setRootDraft((prev) => ({
                                      ...prev,
                                      [site.slug]: e.target.value,
                                    }))
                                  }
                                  placeholder={copy.rootDirPlaceholder}
                                  aria-label={copy.rootDirTitle}
                                  autoCapitalize="none"
                                  autoCorrect="off"
                                />
                              </div>
                            </div>
                            <div className="hosting-domain">
                              <strong>{copy.extTitle}</strong>
                              <p className="hosting-card-meta">
                                {copy.extHint}
                              </p>
                              <div className="hosting-ext-grid">
                                {extCatalogFor(me, version).map((ext) => (
                                  <label
                                    key={ext.name}
                                    data-unavailable={
                                      !ext.available || undefined
                                    }
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={!ext.available}
                                      checked={
                                        ext.available &&
                                        enabled.includes(ext.name)
                                      }
                                      onChange={(e) =>
                                        setExtDraft((prev) => ({
                                          ...prev,
                                          [site.slug]: e.target.checked
                                            ? [...enabled, ext.name]
                                            : enabled.filter(
                                                (x) => x !== ext.name,
                                              ),
                                        }))
                                      }
                                    />
                                    {ext.name}
                                    {!ext.available ? (
                                      <span>{copy.extUnavailable}</span>
                                    ) : null}
                                  </label>
                                ))}
                              </div>
                            </div>
                            <div className="hosting-hero-actions">
                              <Button onClick={() => void saveSettings(site)}>
                                {copy.settingsSave}
                              </Button>
                              {settingsMsg[site.slug] ? (
                                <span className="hosting-hint">
                                  {settingsMsg[site.slug]}
                                </span>
                              ) : null}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              ) : null}

              {tab === "db" ? (
                <section className="hosting-panel">
                  <h2>{copy.dbTitle}</h2>
                  <p className="hosting-hint">{copy.dbHint}</p>
                  {dbInfo ? (
                    <dl className="hosting-db-grid">
                      <div>
                        <dt>{copy.dbHost}</dt>
                        <dd>{dbInfo.host}</dd>
                      </div>
                      <div>
                        <dt>{copy.dbPort}</dt>
                        <dd>{dbInfo.port}</dd>
                      </div>
                      <div>
                        <dt>{copy.dbName}</dt>
                        <dd>{dbInfo.name}</dd>
                      </div>
                      <div>
                        <dt>{copy.dbUser}</dt>
                        <dd>{dbInfo.user}</dd>
                      </div>
                      <div>
                        <dt>{copy.dbPassword}</dt>
                        <dd>
                          <code>{dbInfo.password}</code>{" "}
                          <button
                            type="button"
                            onClick={() =>
                              void copyText(dbInfo.password ?? "", "dbpw")
                            }
                          >
                            {copied === "dbpw" ? copy.copied : copy.copyLink}
                          </button>
                        </dd>
                      </div>
                    </dl>
                  ) : null}
                  <div className="hosting-card-actions">
                    <button
                      type="button"
                      onClick={() => void dbAction("db-ensure")}
                    >
                      {me.database ? copy.dbShow : copy.dbCreate}
                    </button>
                    {me.database ? (
                      <button
                        type="button"
                        onClick={() => void dbAction("db-reset-password")}
                      >
                        {copy.dbReset}
                      </button>
                    ) : null}
                  </div>
                  <div className="hosting-db-guide">
                    <h3>{copy.dbGuideTitle}</h3>
                    <p className="hosting-hint">{copy.dbGuideIntro}</p>
                    <p className="hosting-hint">{copy.dbGuideCreds}</p>
                    <div className="hosting-db-code-head">
                      <h4>{copy.dbPdoTitle}</h4>
                      <button
                        type="button"
                        onClick={() => void copyText(dbPdoCode, "dbpdo")}
                      >
                        {copied === "dbpdo" ? copy.copied : copy.dbCopyCode}
                      </button>
                    </div>
                    <pre className="hosting-db-code">
                      <code>{dbPdoCode}</code>
                    </pre>
                    <div className="hosting-db-code-head">
                      <h4>{copy.dbMysqliTitle}</h4>
                      <button
                        type="button"
                        onClick={() => void copyText(dbMysqliCode, "dbmysqli")}
                      >
                        {copied === "dbmysqli"
                          ? copy.copied
                          : copy.dbCopyCode}
                      </button>
                    </div>
                    <pre className="hosting-db-code">
                      <code>{dbMysqliCode}</code>
                    </pre>
                    <h4>{copy.dbErrorTitle}</h4>
                    <p className="hosting-hint">{copy.dbErrorBody}</p>
                  </div>
                </section>
              ) : null}
            </div>
          </div>
        )
      ) : null}
      <p className="hosting-powered-by">{copy.poweredBy}</p>
    </div>
  );
}
