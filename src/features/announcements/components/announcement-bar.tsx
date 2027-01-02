import { useEffect, useState } from "react";
import { getLocale } from "@/paraglide/runtime";
import "./announcements.css";

export interface PublicAnnouncementItem {
  id: number;
  title: string;
  body: string;
  titleEn: string | null;
  bodyEn: string | null;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

const DISMISSED_KEY = "announcement-dismissed-v1";

function readDismissed(): Record<string, number> {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function pickText(
  item: PublicAnnouncementItem,
  zh: boolean,
): { title: string; body: string } {
  if (!zh && item.titleEn) {
    return { title: item.titleEn, body: item.bodyEn ?? item.body };
  }
  return { title: item.title, body: item.body };
}

/**
 * 前台公告条：全站顶部一条，置顶优先。关闭后本地记住
 * （按公告 id + 更新时间），同一条不再弹；公告被编辑后会重新出现。
 */
export function AnnouncementBar() {
  const [item, setItem] = useState<PublicAnnouncementItem | null>(null);
  const zh = getLocale().startsWith("zh");

  useEffect(() => {
    let alive = true;
    fetch("/api/announcements")
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json().catch(() => ({}))) as {
          items?: Array<PublicAnnouncementItem>;
        };
        if (!alive) return;
        const dismissed = readDismissed();
        const next = (data.items ?? []).find(
          (i) => dismissed[String(i.id)] !== i.updatedAt,
        );
        setItem(next ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!item) return null;
  const { title, body } = pickText(item, zh);
  const summary = body.replace(/\s+/g, " ").slice(0, 80);

  return (
    <div
      className="ann-bar"
      role="region"
      aria-label={zh ? "公告" : "Announcement"}
    >
      <span className="ann-bar-label">{zh ? "公告" : "Notice"}</span>
      <a className="ann-bar-text" href="/announcements">
        <strong>{title}</strong>
        {summary ? ` · ${summary}` : ""}
      </a>
      <a className="ann-bar-more" href="/announcements">
        {zh ? "全部" : "All"}
      </a>
      <button
        type="button"
        className="ann-bar-close"
        aria-label={zh ? "关闭公告" : "Dismiss"}
        onClick={() => {
          try {
            const dismissed = readDismissed();
            dismissed[String(item.id)] = item.updatedAt;
            localStorage.setItem(DISMISSED_KEY, JSON.stringify(dismissed));
          } catch {
            // 本地存储不可用时只关这一次
          }
          setItem(null);
        }}
      >
        ×
      </button>
    </div>
  );
}

/** 公告列表页 /announcements。 */
export function AnnouncementsPage() {
  const [items, setItems] = useState<Array<PublicAnnouncementItem> | null>(
    null,
  );
  const zh = getLocale().startsWith("zh");

  useEffect(() => {
    fetch("/api/announcements")
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          items?: Array<PublicAnnouncementItem>;
        };
        setItems(data.items ?? []);
      })
      .catch(() => setItems([]));
  }, []);

  return (
    <main className="ann-page">
      <h1>{zh ? "公告" : "Announcements"}</h1>
      {items === null ? (
        <p className="ann-empty">{zh ? "加载中…" : "Loading…"}</p>
      ) : items.length === 0 ? (
        <p className="ann-empty">
          {zh ? "暂时没有公告。" : "No announcements yet."}
        </p>
      ) : (
        items.map((item) => {
          const { title, body } = pickText(item, zh);
          return (
            <article className="ann-item" key={item.id}>
              <h2>
                {item.pinned ? (
                  <span className="ann-pin">{zh ? "置顶" : "Pinned"}</span>
                ) : null}
                {title}
              </h2>
              <p className="ann-date">
                {new Date(item.createdAt).toLocaleString(
                  zh ? "zh-CN" : "en-US",
                  { hour12: false },
                )}
              </p>
              <p className="ann-body">{body}</p>
            </article>
          );
        })
      )}
    </main>
  );
}
