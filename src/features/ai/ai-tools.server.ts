import { desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { user as userTable } from "@/lib/db/tidb/auth.table";
import { PostsTable } from "@/lib/db/schema/posts.table";
import { serverEnv } from "@/lib/env/server.env";
import { TOOLS } from "@/features/tools/tools-data";

/**
 * Blog tool calling for the /ai page (2026-12-27, owner request): the
 * chat can operate the blog itself — posts, hosting sites/files/db,
 * SSL certs, shop, OAuth apps, profile, status, toolbox.
 *
 * Protocol: channels are plain OpenAI-compatible chat with no native
 * function calling, so the model emits one fenced block:
 *   ```tool
 *   {"name":"get_post","args":{"slug":"..."}}
 *   ```
 * Read tools execute immediately (scoped to the signed-in user by the
 * existing feature handlers, reused through synthetic requests that
 * carry the caller's session cookie) and the result is fed back for
 * the final answer. Write tools never execute from the model: they
 * become a signed pending confirmation the user taps in the page, and
 * only that confirmation POST executes them. Secrets produced by a
 * write (OAuth client secret, AI key, DB password, generated
 * WordPress admin password) return to the user directly and are
 * never fed to the model; read results are sanitised the same way.
 * The public /v1 API gets no tools.
 */

export interface AiToolDef {
  name: string;
  write: boolean;
  args: string;
  desc: string;
}

export const AI_TOOLS: AiToolDef[] = [
  {
    name: "list_posts",
    write: false,
    args: "{query?,limit?}",
    desc: "列/搜已发布文章（标题、slug、摘要）",
  },
  {
    name: "get_post",
    write: false,
    args: "{slug}",
    desc: "读一篇文章全文（总结/答疑用）",
  },
  {
    name: "my_sites",
    write: false,
    args: "{}",
    desc: "我托管的站点列表、套餐、数据库概况",
  },
  {
    name: "check_slug",
    write: false,
    args: "{slug}",
    desc: "查托管子域名能不能用",
  },
  {
    name: "site_files",
    write: false,
    args: "{slug}",
    desc: "列我某个站点的全部文件",
  },
  {
    name: "read_site_file",
    write: false,
    args: "{slug,path}",
    desc: "读我站点里一个文本文件",
  },
  {
    name: "my_certs",
    write: false,
    args: "{}",
    desc: "我的 SSL 证书订单与到期时间",
  },
  { name: "ssl_status", write: false, args: "{}", desc: "SSL 申请服务状态" },
  { name: "shop_products", write: false, args: "{}", desc: "商店在售商品" },
  { name: "my_orders", write: false, args: "{}", desc: "我的商店订单" },
  {
    name: "my_oauth_apps",
    write: false,
    args: "{}",
    desc: "我的 OAuth 应用与套餐名额",
  },
  {
    name: "my_profile",
    write: false,
    args: "{}",
    desc: "我的账号、套餐与到期",
  },
  {
    name: "list_ai_keys",
    write: false,
    args: "{}",
    desc: "我的 AI API Key 列表（不含明文）",
  },
  {
    name: "site_status",
    write: false,
    args: "{}",
    desc: "博客与托管服务器在线状态",
  },
  {
    name: "list_tools",
    write: false,
    args: "{}",
    desc: "工具箱全部工具与链接",
  },
  {
    name: "write_site_file",
    write: true,
    args: "{slug,path,content}",
    desc: "新建/覆盖我站点的一个文本文件（走发布审核）",
  },
  {
    name: "delete_site_file",
    write: true,
    args: "{slug,path}",
    desc: "删我站点的一个文件（走发布审核）",
  },
  {
    name: "delete_site",
    write: true,
    args: "{slug}",
    desc: "删除整个托管站点（不可恢复）",
  },
  {
    name: "site_settings",
    write: true,
    args: "{slug,phpVersion?,rootDir?,extensions?}",
    desc: "改站点 PHP 版本/根目录/扩展",
  },
  {
    name: "bind_domain",
    write: true,
    args: "{slug,domain}",
    desc: "给站点绑自定义域名",
  },
  {
    name: "remove_domain",
    write: true,
    args: "{slug}",
    desc: "解绑站点自定义域名",
  },
  {
    name: "site_ssl",
    write: true,
    args: "{slug,action:enable|disable|force|status}",
    desc: "站点免费证书开关/强制 HTTPS",
  },
  {
    name: "db_ensure",
    write: true,
    args: "{}",
    desc: "开通/查看我的托管数据库（密码只回用户）",
  },
  {
    name: "db_reset_password",
    write: true,
    args: "{}",
    desc: "重置托管数据库密码（新密码只回用户）",
  },
  {
    name: "install_wordpress",
    write: true,
    args: "{slug,title,adminUser,adminEmail}",
    desc: "一键装 WordPress（管理员密码系统生成，只回用户）",
  },
  {
    name: "create_oauth_app",
    write: true,
    args: "{clientId,name,redirectUris:[],scopes:[],description?,isPublic?}",
    desc: "创建 OAuth 应用（secret 只回用户，待管理员审核）",
  },
  {
    name: "update_oauth_app",
    write: true,
    args: "{clientId,name?,redirectUris?,scopes?,description?,disabled?}",
    desc: "改我的 OAuth 应用",
  },
  {
    name: "delete_oauth_app",
    write: true,
    args: "{clientId}",
    desc: "删除我的 OAuth 应用并吊销授权",
  },
  { name: "update_profile", write: true, args: "{name}", desc: "改我的昵称" },
  {
    name: "create_ai_key",
    write: true,
    args: "{name?}",
    desc: "生成 AI API Key（明文只回用户一次）",
  },
  {
    name: "revoke_ai_key",
    write: true,
    args: "{id}",
    desc: "吊销一个 AI API Key",
  },
];

export function aiToolByName(name: unknown): AiToolDef | undefined {
  return AI_TOOLS.find((t) => t.name === name);
}

export const AI_TOOLS_SYSTEM = [
  "你还能操作这个博客本身。需要博客数据或替用户办事时，只输出一个工具块，不要同时输出其他文字：",
  "```tool",
  '{"name":"工具名","args":{...}}',
  "```",
  "可用工具：",
  ...AI_TOOLS.map(
    (t) => `- ${t.name}${t.args} ${t.desc}${t.write ? "【写操作】" : ""}`,
  ),
  "规则：一次只调一个工具；读工具结果会回给你，再据此回答，不要编造结果里没有的数据；写工具不会直接执行，会弹给用户确认，你只需发出工具块，不要声称已完成；改文件前先 read_site_file 看原文，content 给完整新内容；总结文章先 get_post；不知道 slug 先 list_posts 或 my_sites 查；永远不要向用户索要任何密码或密钥。",
].join("\n");

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
}

/** Extract one ```tool JSON block from a model reply, if present. */
export function parseToolCall(text: string): ToolCall | null {
  const match = /```tool\s*\n([\s\S]*?)```/.exec(text);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1].trim()) as {
      name?: unknown;
      args?: unknown;
    };
    if (typeof parsed.name !== "string" || !aiToolByName(parsed.name)) {
      return null;
    }
    return {
      name: parsed.name,
      args:
        parsed.args && typeof parsed.args === "object"
          ? (parsed.args as Record<string, unknown>)
          : {},
    };
  } catch {
    return null;
  }
}

const SECRET_KEY =
  /password|secret|token|private|keypem|certpem|csr|authorization/i;

/** Strip secret-bearing fields before a result reaches the model. */
export function sanitizeForModel(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeForModel);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEY.test(k)) continue;
      out[k] = sanitizeForModel(v);
    }
    return out;
  }
  return value;
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** Human line for the confirmation card. Never includes file content. */
export function describeToolCall(call: ToolCall): string {
  const a = call.args;
  switch (call.name) {
    case "write_site_file":
      return `把文件 ${str(a.path)} 写入站点 ${str(a.slug)}（${str(a.content).length} 字符，走发布审核）`;
    case "delete_site_file":
      return `删除站点 ${str(a.slug)} 的文件 ${str(a.path)}`;
    case "delete_site":
      return `删除整个站点 ${str(a.slug)}（不可恢复）`;
    case "site_settings":
      return `修改站点 ${str(a.slug)} 设置${a.phpVersion ? `（PHP ${str(a.phpVersion)}）` : ""}`;
    case "bind_domain":
      return `给站点 ${str(a.slug)} 绑定域名 ${str(a.domain)}`;
    case "remove_domain":
      return `解绑站点 ${str(a.slug)} 的自定义域名`;
    case "site_ssl":
      return `站点 ${str(a.slug)} 证书操作：${str(a.action)}`;
    case "db_ensure":
      return "开通/查看托管数据库";
    case "db_reset_password":
      return "重置托管数据库密码（旧密码立即失效）";
    case "install_wordpress":
      return `在 ${str(a.slug)} 一键安装 WordPress（管理员 ${str(a.adminUser)}，密码系统生成）`;
    case "create_oauth_app":
      return `创建 OAuth 应用 ${str(a.name)}（${str(a.clientId)}）`;
    case "update_oauth_app":
      return `修改 OAuth 应用 ${str(a.clientId)}`;
    case "delete_oauth_app":
      return `删除 OAuth 应用 ${str(a.clientId)} 并吊销全部授权`;
    case "update_profile":
      return `把昵称改成「${str(a.name)}」`;
    case "create_ai_key":
      return "生成一把新的 AI API Key";
    case "revoke_ai_key":
      return "吊销一把 AI API Key";
    default: {
      // Read tools: name plus a short arg summary for the process
      // timeline. Only locator args, never content or secrets.
      const parts = ["slug", "path", "id", "domain", "query", "name"]
        .map((k) => (str(a[k]) ? `${k}=${str(a[k]).slice(0, 60)}` : ""))
        .filter(Boolean);
      return parts.length ? `${call.name}（${parts.join("，")}）` : call.name;
    }
  }
}

/**
 * One-line, secret-free summary of a tool result for the process
 * timeline: counts and shape, never file bodies or credentials.
 * Reuses sanitizeForModel, then collapses long strings to lengths.
 */
export function summarizeToolResult(result: ToolResult): string {
  const data = sanitizeForModel(result.data);
  const shrink = (value: unknown, depth: number): unknown => {
    if (typeof value === "string") {
      return value.length > 80 ? `〈${value.length} 字符〉` : value;
    }
    if (Array.isArray(value)) {
      return depth >= 2
        ? `〈${value.length} 项〉`
        : value.slice(0, 3).map((v) => shrink(v, depth + 1));
    }
    if (value && typeof value === "object") {
      if (depth >= 3) return "〈…〉";
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value).slice(0, 8)) {
        out[k] = shrink(v, depth + 1);
      }
      return out;
    }
    return value;
  };
  const text = JSON.stringify(shrink(data, 0)) ?? "";
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
}

// ------------------------------------------------------- pending confirm
const PENDING_TTL_MS = 10 * 60_000;

async function hmacHex(env: Env, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(serverEnv(env).BETTER_AUTH_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function b64url(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
function unb64url(text: string): string {
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Signed, user-bound, expiring confirmation token for a write tool. */
export async function signPendingTool(
  env: Env,
  userId: string,
  call: ToolCall,
): Promise<string> {
  const payload = b64url(
    JSON.stringify({ u: userId, call, exp: Date.now() + PENDING_TTL_MS }),
  );
  return `${payload}.${await hmacHex(env, payload)}`;
}

export async function verifyPendingTool(
  env: Env,
  userId: string,
  token: unknown,
): Promise<ToolCall | null> {
  if (typeof token !== "string") return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  if ((await hmacHex(env, payload)) !== sig) return null;
  try {
    const data = JSON.parse(unb64url(payload)) as {
      u?: unknown;
      call?: ToolCall;
      exp?: unknown;
    };
    if (data.u !== userId) return null;
    if (typeof data.exp !== "number" || data.exp < Date.now()) return null;
    if (!data.call || !aiToolByName(data.call.name)?.write) return null;
    return data.call;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------ execution
/** Reuse a feature handler with the caller's session cookie. */
async function callHandler(
  request: Request,
  handler: (req: Request, env: Env) => Promise<Response>,
  env: Env,
  path: string,
  method: string,
  body?: unknown,
): Promise<{ status: number; data: unknown }> {
  const headers = new Headers();
  const cookie = request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  const origin = request.headers.get("origin");
  if (origin) headers.set("origin", origin);
  headers.set("content-type", "application/json");
  const url = new URL(path, request.url);
  const res = await handler(
    new Request(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
  );
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function docText(node: unknown, out: string[] = []): string {
  if (!node || typeof node !== "object") return out.join("\n");
  const n = node as { text?: unknown; content?: unknown };
  if (typeof n.text === "string") out.push(n.text);
  if (Array.isArray(n.content)) {
    for (const child of n.content) docText(child, out);
  }
  return out.join("\n");
}

const RESULT_CAP = 12_000;

export interface ToolResult {
  ok: boolean;
  /** JSON-able result; caller sanitises before feeding the model. */
  data: unknown;
}

/**
 * Execute one tool as the signed-in user. Read tools run during chat;
 * write tools run only from the confirmation endpoint. Ownership and
 * validation stay in the feature handlers / scoped queries.
 */
export async function executeAiTool(
  request: Request,
  env: Env,
  userId: string,
  call: ToolCall,
): Promise<ToolResult> {
  const a = call.args;
  const db = getDb(env);
  try {
    switch (call.name) {
      case "list_posts": {
        const rows = await db.query.PostsTable.findMany({
          where: eq(PostsTable.status, "published"),
          orderBy: desc(PostsTable.publishedAt),
          limit: 100,
          columns: {
            title: true,
            slug: true,
            summary: true,
            publishedAt: true,
          },
        });
        const q = str(a.query).toLowerCase();
        const limit = Math.min(30, Math.max(1, Number(a.limit) || 15));
        const posts = rows
          .filter(
            (r) =>
              !q ||
              r.title.toLowerCase().includes(q) ||
              (r.summary ?? "").toLowerCase().includes(q),
          )
          .slice(0, limit)
          .map((r) => ({
            title: r.title,
            slug: r.slug,
            summary: r.summary,
            url: `/post/${r.slug}`,
          }));
        return { ok: true, data: { posts } };
      }
      case "get_post": {
        const slug = str(a.slug).replace(/^\/post\//, "");
        const row = await db.query.PostsTable.findFirst({
          where: eq(PostsTable.slug, slug),
        });
        if (!row || row.status !== "published" || !row.publicSnapshotJson) {
          return { ok: false, data: { error: "文章不存在或未发布。" } };
        }
        const snap = row.publicSnapshotJson;
        return {
          ok: true,
          data: {
            title: snap.title,
            slug: snap.slug,
            summary: snap.summary,
            content: docText(snap.contentJson).slice(0, RESULT_CAP),
          },
        };
      }
      case "my_profile": {
        const row = await db.query.user.findFirst({
          where: eq(userTable.id, userId),
          columns: { name: true, email: true, role: true, createdAt: true },
        });
        const { resolvePlanBenefits } =
          await import("@/features/billing/billing.server");
        const benefits = await resolvePlanBenefits(env, userId);
        return {
          ok: true,
          data: {
            name: row?.name,
            email: row?.email,
            role: row?.role ?? "user",
            plan: benefits.plan,
            planExpiresAt: benefits.expiresAt,
          },
        };
      }
      case "update_profile": {
        const name = str(a.name).slice(0, 40);
        if (!name) return { ok: false, data: { error: "昵称不能为空。" } };
        await db
          .update(userTable)
          .set({ name, updatedAt: new Date() })
          .where(eq(userTable.id, userId));
        return { ok: true, data: { ok: true, name } };
      }
      case "site_status": {
        const { handleStatus } =
          await import("@/features/status/status.server");
        const res = await handleStatus(env);
        return { ok: res.ok, data: await res.json().catch(() => ({})) };
      }
      case "list_tools":
        return {
          ok: true,
          data: {
            tools: TOOLS.map((t) => ({
              name: t.zh.name,
              line: t.zh.line,
              url: `/tools/${t.slug}`,
            })),
          },
        };
      case "my_sites":
      case "check_slug":
      case "site_files":
      case "read_site_file":
      case "write_site_file":
      case "delete_site_file":
      case "delete_site":
      case "site_settings":
      case "bind_domain":
      case "remove_domain":
      case "site_ssl":
      case "db_ensure":
      case "db_reset_password":
      case "install_wordpress": {
        const { handleHosting } =
          await import("@/features/hosting/hosting.server");
        const slug = str(a.slug).toLowerCase();
        const map: Record<string, [string, string, unknown?]> = {
          my_sites: ["/api/hosting/me", "GET"],
          check_slug: [
            `/api/hosting/check-slug?slug=${encodeURIComponent(slug)}`,
            "GET",
          ],
          site_files: ["/api/hosting/files", "POST", { slug }],
          read_site_file: [
            "/api/hosting/file-edit",
            "POST",
            { slug, path: str(a.path) },
          ],
          write_site_file: [
            "/api/hosting/file-save",
            "POST",
            {
              slug,
              path: str(a.path),
              content: typeof a.content === "string" ? a.content : "",
            },
          ],
          delete_site_file: [
            "/api/hosting/file-save",
            "POST",
            { slug, path: str(a.path), delete: true },
          ],
          delete_site: ["/api/hosting/delete", "POST", { slug }],
          site_settings: [
            "/api/hosting/site-settings",
            "POST",
            {
              slug,
              ...(a.phpVersion !== undefined
                ? { phpVersion: a.phpVersion }
                : {}),
              ...(a.rootDir !== undefined ? { rootDir: a.rootDir } : {}),
              ...(a.extensions !== undefined
                ? { extensions: a.extensions }
                : {}),
            },
          ],
          bind_domain: [
            "/api/hosting/domain",
            "POST",
            { slug, domain: str(a.domain) },
          ],
          remove_domain: ["/api/hosting/domain-remove", "POST", { slug }],
          site_ssl: [
            `/api/hosting/ssl-${["enable", "disable", "force", "status"].includes(str(a.action)) ? str(a.action) : "status"}`,
            "POST",
            { slug },
          ],
          db_ensure: ["/api/hosting/db-ensure", "POST", {}],
          db_reset_password: ["/api/hosting/db-reset-password", "POST", {}],
        };
        if (call.name === "install_wordpress") {
          // Password generated here, returned to the user only.
          const adminPassword = [...crypto.getRandomValues(new Uint8Array(12))]
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
          const r = await callHandler(
            request,
            handleHosting,
            env,
            "/api/hosting/install-wordpress",
            "POST",
            {
              slug,
              title: str(a.title),
              adminUser: str(a.adminUser),
              adminEmail: str(a.adminEmail),
              adminPassword,
            },
          );
          return {
            ok: r.status === 200,
            data:
              r.status === 200
                ? { ...(r.data as object), adminPassword }
                : r.data,
          };
        }
        const [path, method, body] = map[call.name];
        const r = await callHandler(
          request,
          handleHosting,
          env,
          path,
          method,
          body,
        );
        return { ok: r.status === 200, data: r.data };
      }
      case "my_certs":
      case "ssl_status": {
        const { handleSsl } = await import("@/features/ssl/ssl.server");
        const r = await callHandler(
          request,
          handleSsl,
          env,
          call.name === "my_certs" ? "/api/ssl/orders" : "/api/ssl/status",
          "GET",
        );
        return { ok: r.status === 200, data: r.data };
      }
      case "shop_products":
      case "my_orders": {
        const { handleShop } = await import("@/features/shop/shop.server");
        const r = await callHandler(
          request,
          handleShop,
          env,
          call.name === "shop_products"
            ? "/api/shop/products"
            : "/api/shop/my-orders",
          "GET",
        );
        return { ok: r.status === 200, data: r.data };
      }
      case "my_oauth_apps":
      case "create_oauth_app":
      case "update_oauth_app":
      case "delete_oauth_app": {
        const { handleUserOAuthApps } =
          await import("@/features/oauth/oauth.server");
        if (call.name === "my_oauth_apps") {
          const r = await callHandler(
            request,
            handleUserOAuthApps,
            env,
            "/api/oauth/apps",
            "GET",
          );
          return { ok: r.status === 200, data: r.data };
        }
        if (call.name === "create_oauth_app") {
          const r = await callHandler(
            request,
            handleUserOAuthApps,
            env,
            "/api/oauth/apps",
            "POST",
            a,
          );
          return { ok: r.status === 200, data: r.data };
        }
        const r = await callHandler(
          request,
          handleUserOAuthApps,
          env,
          "/api/oauth/apps",
          call.name === "delete_oauth_app" ? "DELETE" : "PATCH",
          a,
        );
        return { ok: r.status === 200, data: r.data };
      }
      case "list_ai_keys":
      case "create_ai_key":
      case "revoke_ai_key": {
        const { handleAiKeys } = await import("./ai.server");
        if (call.name === "list_ai_keys") {
          const r = await callHandler(
            request,
            handleAiKeys,
            env,
            "/api/ai/keys",
            "GET",
          );
          return { ok: r.status === 200, data: r.data };
        }
        if (call.name === "create_ai_key") {
          const r = await callHandler(
            request,
            handleAiKeys,
            env,
            "/api/ai/keys",
            "POST",
            { name: str(a.name) || "AI API Key" },
          );
          return { ok: r.status === 200, data: r.data };
        }
        const r = await callHandler(
          request,
          handleAiKeys,
          env,
          `/api/ai/keys?id=${encodeURIComponent(str(a.id))}`,
          "DELETE",
        );
        return { ok: r.status === 200, data: r.data };
      }
      default:
        return { ok: false, data: { error: "未知工具。" } };
    }
  } catch (error) {
    console.log(
      `ai tool ${call.name} failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return { ok: false, data: { error: "工具执行失败，稍后再试。" } };
  }
}

/** Cap + stringify a tool result for the model. */
export function toolResultText(result: ToolResult): string {
  const text = JSON.stringify(sanitizeForModel(result.data));
  return text.length > RESULT_CAP
    ? `${text.slice(0, RESULT_CAP)}…（已截断）`
    : text;
}
