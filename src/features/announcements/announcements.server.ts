import { desc, eq } from "drizzle-orm";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { announcement } from "@/lib/db/schema";
import {
  isAnnouncementActive,
  sortAnnouncements,
  validWindow,
} from "./announcement-rules";

/**
 * 公告系统。
 *
 * 写入节制（2027-01-01 D1 额度事故的教训）：
 * - 只有管理员发布/编辑/下线才写 D1，一次一行。
 * - 前台读取：isolate 内存缓存 60 秒 + HTTP 缓存头，普通请求零写入；
 *   表还不存在时直接返回空列表，不在访客请求里建表。
 * - 管理员改动后清内存缓存，新公告最迟 60 秒内全站可见。
 */

let tablesReady: Promise<void> | null = null;

function ensureTables(env: Env): Promise<void> {
  tablesReady ??= (async () => {
    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS announcement (id integer PRIMARY KEY AUTOINCREMENT NOT NULL, title text NOT NULL, body text NOT NULL, title_en text, body_en text, pinned integer DEFAULT 0 NOT NULL, status text DEFAULT 'published' NOT NULL, starts_at integer, ends_at integer, created_by text, created_at integer NOT NULL, updated_at integer NOT NULL)`,
    ).run();
    await env.DB.prepare(
      `CREATE INDEX IF NOT EXISTS announcement_status_idx ON announcement (status, pinned)`,
    ).run();
  })().catch((error) => {
    tablesReady = null;
    throw error;
  });
  return tablesReady;
}

interface PublicAnnouncement {
  id: number;
  title: string;
  body: string;
  titleEn: string | null;
  bodyEn: string | null;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

let publicCache: { items: Array<PublicAnnouncement>; at: number } | null = null;
const PUBLIC_CACHE_MS = 60 * 1000;

async function loadPublic(env: Env): Promise<Array<PublicAnnouncement>> {
  const now = Date.now();
  if (publicCache && now - publicCache.at < PUBLIC_CACHE_MS) {
    return publicCache.items;
  }
  let items: Array<PublicAnnouncement> = [];
  try {
    const db = getDb(env);
    const rows = await db
      .select()
      .from(announcement)
      .where(eq(announcement.status, "published"))
      .orderBy(desc(announcement.createdAt))
      .limit(50);
    items = sortAnnouncements(
      rows
        .map((r) => ({
          id: r.id,
          title: r.title,
          body: r.body,
          titleEn: r.titleEn,
          bodyEn: r.bodyEn,
          pinned: r.pinned,
          status: r.status,
          startsAt: r.startsAt?.getTime() ?? null,
          endsAt: r.endsAt?.getTime() ?? null,
          createdAt: r.createdAt.getTime(),
          updatedAt: r.updatedAt.getTime(),
        }))
        .filter((r) => isAnnouncementActive(r, now)),
    )
      .slice(0, 20)
      .map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        titleEn: r.titleEn,
        bodyEn: r.bodyEn,
        pinned: r.pinned === 1,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      }));
  } catch {
    items = []; // 表未建或读取故障时前台静默无公告
  }
  publicCache = { items, at: now };
  return items;
}

/** GET /api/announcements — 访客可见公告，缓存读取零写入。 */
export async function handlePublicAnnouncements(env: Env): Promise<Response> {
  const items = await loadPublic(env);
  return Response.json(
    { items },
    {
      headers: {
        "Cache-Control":
          "public, max-age=60, s-maxage=300, stale-while-revalidate=600",
      },
    },
  );
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function parseTime(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : Number.NaN;
}

function parseFields(body: Record<string, unknown>) {
  const title = String(body.title ?? "")
    .trim()
    .slice(0, 200);
  const text = String(body.body ?? "")
    .trim()
    .slice(0, 5000);
  const titleEn =
    String(body.titleEn ?? "")
      .trim()
      .slice(0, 200) || null;
  const bodyEn =
    String(body.bodyEn ?? "")
      .trim()
      .slice(0, 5000) || null;
  const pinned = body.pinned ? 1 : 0;
  const status =
    body.status === "draft" || body.status === "offline"
      ? body.status
      : "published";
  const startsAt = parseTime(body.startsAt);
  const endsAt = parseTime(body.endsAt);
  return {
    title,
    body: text,
    titleEn,
    bodyEn,
    pinned,
    status,
    startsAt,
    endsAt,
  };
}

/** GET/POST /api/admin/announcements — 管理员发布/编辑/下线/删除。 */
export async function handleAdminAnnouncements(
  request: Request,
  env: Env,
): Promise<Response> {
  const db = getDb(env);
  let session: Awaited<
    ReturnType<ReturnType<typeof getAuth>["api"]["getSession"]>
  >;
  try {
    session = await getAuth({ db, env }).api.getSession({
      headers: request.headers,
    });
  } catch {
    session = null;
  }
  if (!session?.user?.id)
    return json({ error: "请先登录。", code: "LOGIN_REQUIRED" }, 401);
  if ((session.user as { role?: string }).role !== "admin") {
    return json({ error: "需要管理员权限。", code: "FORBIDDEN" }, 403);
  }
  await ensureTables(env);
  const now = Date.now();

  if (request.method === "GET") {
    const rows = await db
      .select()
      .from(announcement)
      .orderBy(desc(announcement.pinned), desc(announcement.createdAt))
      .limit(100);
    return json({
      items: rows.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        titleEn: r.titleEn,
        bodyEn: r.bodyEn,
        pinned: r.pinned === 1,
        status: r.status,
        startsAt: r.startsAt?.getTime() ?? null,
        endsAt: r.endsAt?.getTime() ?? null,
        createdAt: r.createdAt.getTime(),
        updatedAt: r.updatedAt.getTime(),
        active: isAnnouncementActive(
          {
            status: r.status,
            startsAt: r.startsAt?.getTime() ?? null,
            endsAt: r.endsAt?.getTime() ?? null,
            pinned: r.pinned,
            createdAt: r.createdAt.getTime(),
          },
          now,
        ),
      })),
    });
  }

  if (request.method !== "POST")
    return json({ error: "method not allowed" }, 405);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "请求体不合法。" }, 400);
  }
  const action = String(body.action ?? "");

  if (action === "create" || action === "update") {
    const fields = parseFields(body);
    if (!fields.title || !fields.body)
      return json({ error: "标题和正文不能为空。" }, 400);
    if (!validWindow(fields.startsAt, fields.endsAt))
      return json({ error: "过期时间必须晚于生效时间。" }, 400);
    const values = {
      title: fields.title,
      body: fields.body,
      titleEn: fields.titleEn,
      bodyEn: fields.bodyEn,
      pinned: fields.pinned,
      status: fields.status as "draft" | "published" | "offline",
      startsAt: fields.startsAt ? new Date(fields.startsAt) : null,
      endsAt: fields.endsAt ? new Date(fields.endsAt) : null,
      updatedAt: new Date(now),
    };
    if (action === "create") {
      await db.insert(announcement).values({
        ...values,
        createdBy: session.user.id,
        createdAt: new Date(now),
      });
    } else {
      const id = Number(body.id);
      if (!Number.isInteger(id)) return json({ error: "id 不合法。" }, 400);
      await db.update(announcement).set(values).where(eq(announcement.id, id));
    }
    publicCache = null;
    return json({ ok: true });
  }

  if (action === "offline" || action === "publish" || action === "delete") {
    const id = Number(body.id);
    if (!Number.isInteger(id)) return json({ error: "id 不合法。" }, 400);
    if (action === "delete") {
      await db.delete(announcement).where(eq(announcement.id, id));
    } else {
      await db
        .update(announcement)
        .set({
          status: action === "offline" ? "offline" : "published",
          updatedAt: new Date(now),
        })
        .where(eq(announcement.id, id));
    }
    publicCache = null;
    return json({ ok: true });
  }

  return json({ error: "未知操作。" }, 400);
}
