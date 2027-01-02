import { useCallback, useEffect, useRef, useState } from "react";
import "./announcements.css";

interface Item {
  id: number;
  title: string;
  body: string;
  titleEn: string | null;
  bodyEn: string | null;
  pinned: boolean;
  status: string;
  startsAt: number | null;
  endsAt: number | null;
  createdAt: number;
  updatedAt: number;
  active: boolean;
}

function fmt(ts: number | null): string {
  return ts ? new Date(ts).toLocaleString("zh-CN", { hour12: false }) : "不限";
}

function toLocalInput(ts: number | null): string {
  if (!ts) return "";
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(value: string): number | null {
  if (!value) return null;
  const ts = new Date(value).getTime();
  return Number.isFinite(ts) ? ts : null;
}

const emptyForm = {
  title: "",
  body: "",
  titleEn: "",
  bodyEn: "",
  pinned: false,
  status: "published",
  startsAt: "",
  endsAt: "",
};

/** 公告后台：发布/编辑/下线，置顶与生效窗口，中英双语可选。 */
export function AnnouncementsAdminPage() {
  const [items, setItems] = useState<Array<Item>>([]);
  const [error, setError] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const scrollerRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    fetch("/api/admin/announcements")
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          items?: Array<Item>;
          error?: string;
        };
        if (!res.ok) {
          setError(data.error ?? "加载失败。");
          return;
        }
        setItems(data.items ?? []);
      })
      .catch(() => setError("加载失败。"));
  }, []);

  useEffect(load, [load]);

  const act = async (body: Record<string, unknown>): Promise<boolean> => {
    const res = await fetch("/api/admin/announcements", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!res || !res.ok) {
      const data = (await res?.json().catch(() => ({}))) as
        | { error?: string }
        | undefined;
      setError(data?.error ?? "操作失败。");
      return false;
    }
    setError("");
    load();
    return true;
  };

  const submit = async () => {
    if (!form.title.trim() || !form.body.trim()) {
      setError("标题和正文不能为空。");
      return;
    }
    setSaving(true);
    const ok = await act({
      action: editingId ? "update" : "create",
      id: editingId ?? undefined,
      title: form.title,
      body: form.body,
      titleEn: form.titleEn,
      bodyEn: form.bodyEn,
      pinned: form.pinned,
      status: form.status,
      startsAt: fromLocalInput(form.startsAt),
      endsAt: fromLocalInput(form.endsAt),
    });
    setSaving(false);
    if (ok) {
      setForm(emptyForm);
      setEditingId(null);
    }
  };

  const startEdit = (item: Item) => {
    setEditingId(item.id);
    setForm({
      title: item.title,
      body: item.body,
      titleEn: item.titleEn ?? "",
      bodyEn: item.bodyEn ?? "",
      pinned: item.pinned,
      status: item.status,
      startsAt: toLocalInput(item.startsAt),
      endsAt: toLocalInput(item.endsAt),
    });
    scrollerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const activeCount = items.filter((i) => i.active).length;

  return (
    <div className="ann-admin" ref={scrollerRef}>
      <header>
        <h1>公告</h1>
        <p>
          生效中 {activeCount} 条 · 前台顶部公告条 + /announcements 列表 ·
          发布后最迟 60 秒全站可见
        </p>
      </header>
      {error ? <p className="ann-error">{error}</p> : null}

      <section className="ann-card">
        <h2>{editingId ? "编辑公告" : "发布公告"}</h2>
        <label className="ann-field">
          标题
          <input
            className="ann-input"
            value={form.title}
            maxLength={200}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="比如：免费送域名抽奖开始了"
          />
        </label>
        <label className="ann-field">
          正文
          <textarea
            className="ann-textarea"
            value={form.body}
            maxLength={5000}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            placeholder="公告内容，换行会保留。"
          />
        </label>
        <label className="ann-field">
          英文标题（可选，不填则英文界面显示中文）
          <input
            className="ann-input"
            value={form.titleEn}
            maxLength={200}
            onChange={(e) => setForm({ ...form, titleEn: e.target.value })}
          />
        </label>
        <label className="ann-field">
          英文正文（可选）
          <textarea
            className="ann-textarea"
            value={form.bodyEn}
            maxLength={5000}
            onChange={(e) => setForm({ ...form, bodyEn: e.target.value })}
          />
        </label>
        <div className="ann-form-row">
          <label className="ann-field">
            状态
            <select
              className="ann-input"
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
            >
              <option value="published">发布</option>
              <option value="draft">草稿</option>
              <option value="offline">下线</option>
            </select>
          </label>
          <label className="ann-field">
            生效时间（可选）
            <input
              className="ann-input"
              type="datetime-local"
              value={form.startsAt}
              onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
            />
          </label>
          <label className="ann-field">
            过期时间（可选）
            <input
              className="ann-input"
              type="datetime-local"
              value={form.endsAt}
              onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
            />
          </label>
          <label className="ann-check">
            <input
              type="checkbox"
              checked={form.pinned}
              onChange={(e) => setForm({ ...form, pinned: e.target.checked })}
            />
            置顶
          </label>
        </div>
        <div className="ann-actions">
          <button
            type="button"
            className="ann-btn"
            disabled={saving}
            onClick={() => void submit()}
          >
            {saving ? "保存中…" : editingId ? "保存修改" : "发布"}
          </button>
          {editingId ? (
            <button
              type="button"
              className="ann-btn ann-btn-ghost"
              onClick={() => {
                setEditingId(null);
                setForm(emptyForm);
              }}
            >
              取消编辑
            </button>
          ) : null}
        </div>
      </section>

      <section className="ann-card">
        <h2>全部公告</h2>
        {items.length === 0 ? <p className="ann-muted">还没有公告。</p> : null}
        {items.map((item) => (
          <div className="ann-row" key={item.id}>
            <div>
              <strong>
                {item.pinned ? <span className="ann-pin">置顶</span> : null}
                {item.title}
              </strong>
              <span
                className={`ann-status${item.active ? "" : " ann-status-off"}`}
              >
                {item.active
                  ? "生效中"
                  : item.status === "published"
                    ? "未到生效/已过期"
                    : item.status === "draft"
                      ? "草稿"
                      : "已下线"}
              </span>
              <div className="ann-muted">
                {item.body.replace(/\s+/g, " ").slice(0, 100)}
              </div>
              <div className="ann-muted">
                {fmt(item.createdAt)} · 生效 {fmt(item.startsAt)} · 过期{" "}
                {fmt(item.endsAt)}
              </div>
            </div>
            <div className="ann-actions" style={{ marginTop: 0 }}>
              <button
                type="button"
                className="ann-btn ann-btn-ghost"
                onClick={() => startEdit(item)}
              >
                编辑
              </button>
              {item.status === "published" ? (
                <button
                  type="button"
                  className="ann-btn ann-btn-ghost"
                  onClick={() => void act({ action: "offline", id: item.id })}
                >
                  下线
                </button>
              ) : (
                <button
                  type="button"
                  className="ann-btn ann-btn-ghost"
                  onClick={() => void act({ action: "publish", id: item.id })}
                >
                  上线
                </button>
              )}
              <button
                type="button"
                className="ann-btn ann-btn-danger"
                onClick={() => {
                  if (window.confirm(`删除公告「${item.title}」？`)) {
                    void act({ action: "delete", id: item.id });
                  }
                }}
              >
                删除
              </button>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
