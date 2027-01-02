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
 * 前台公告弹窗：居中卡片 + 遮罩，置顶优先只弹一条未读。
 * 关闭后本地记住（按公告 id + 更新时间），同一条不再弹；
 * 公告被编辑后会重新出现。弹窗层级高于悬浮顶栏，不会被挡住。
 */
export function AnnouncementBar() {
  const [item, setItem] = useState<PublicAnnouncementItem | null>(null);
  const zh = getLocale().startsWith("zh");

  useEffect(() => {
    let alive = true;
    // Wait for idle so the announcement lookup never competes with
    // first paint or hydration on slow connections.
    const idle =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(() => load(), { timeout: 2000 })
        : window.setTimeout(load, 600);
    function load() {
      if (!alive) return;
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
    }
    return () => {
      alive = false;
      if (typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idle as number);
      } else {
        window.clearTimeout(idle as number);
      }
    };
  }, []);

  const dismiss = () => {
    if (!item) return;
    try {
      const dismissed = readDismissed();
      dismissed[String(item.id)] = item.updatedAt;
      localStorage.setItem(DISMISSED_KEY, JSON.stringify(dismissed));
    } catch {
      // 本地存储不可用时只关这一次
    }
    setItem(null);
  };

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item]);

  if (!item) return null;
  const { title, body } = pickText(item, zh);
  const date = new Date(item.createdAt).toLocaleDateString(
    zh ? "zh-CN" : "en-CA",
    { year: "numeric", month: "2-digit", day: "2-digit" },
  );
  const lines = body
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  return (
    <div
      className="ann-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      <div
        className="ann-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={zh ? "公告" : "Announcement"}
      >
        <div className="ann-dialog-head">
          <span className="ann-tag">
            {item.pinned
              ? zh
                ? "置顶公告"
                : "Pinned"
              : zh
                ? "公告"
                : "Notice"}
          </span>
          <span className="ann-dialog-date">{date}</span>
          <a
            className="ann-dialog-all"
            href="/announcements"
            aria-label={zh ? "全部公告" : "All announcements"}
          >
            ↗
          </a>
          <button
            type="button"
            className="ann-dialog-close"
            aria-label={zh ? "关闭公告" : "Dismiss"}
            onClick={dismiss}
          >
            ×
          </button>
        </div>
        <h2 className="ann-dialog-title">{title}</h2>
        <div className="ann-dialog-body">
          {lines.map((line, i) =>
            /^[-•·]\s*/.test(line) ? (
              <p className="ann-dialog-point" key={i}>
                {line.replace(/^[-•·]\s*/, "")}
              </p>
            ) : (
              <p key={i}>{line}</p>
            ),
          )}
        </div>
        <button type="button" className="ann-dialog-btn" onClick={dismiss}>
          {zh ? "知道了" : "Got it"}
        </button>
      </div>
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
