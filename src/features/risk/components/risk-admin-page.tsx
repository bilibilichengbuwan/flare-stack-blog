import { useCallback, useEffect, useState } from "react";
import "./risk.css";

interface Rule {
  id: string;
  label: string;
  windowMinutes: number;
  threshold: number;
  subject: string;
}
interface Ban {
  id: number;
  subjectType: string;
  subject: string;
  rule: string;
  reason: string;
  level: number;
  createdAt: number;
  expiresAt: number;
  liftedAt: number | null;
  active: boolean;
}
interface RiskEvent {
  id: number;
  kind: string;
  subjectType: string;
  subject: string;
  rule: string | null;
  detail: string | null;
  createdAt: number;
}
interface Whitelist {
  id: number;
  subjectType: string;
  subject: string;
  note: string | null;
}

function fmt(ts: number): string {
  return new Date(ts).toLocaleString("zh-CN", { hour12: false });
}

/** 风控后台：规则、封禁列表、解封、白名单。管理员账号永不封禁。 */
export function RiskAdminPage() {
  const [rules, setRules] = useState<Array<Rule>>([]);
  const [bans, setBans] = useState<Array<Ban>>([]);
  const [events, setEvents] = useState<Array<RiskEvent>>([]);
  const [whitelist, setWhitelist] = useState<Array<Whitelist>>([]);
  const [error, setError] = useState("");
  const [wlSubject, setWlSubject] = useState("");

  const load = useCallback(() => {
    fetch("/api/admin/risk")
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          rules?: Array<Rule>;
          bans?: Array<Ban>;
          events?: Array<RiskEvent>;
          whitelist?: Array<Whitelist>;
          error?: string;
        };
        if (!res.ok) {
          setError(data.error ?? "加载失败。");
          return;
        }
        setRules(data.rules ?? []);
        setBans(data.bans ?? []);
        setEvents(data.events ?? []);
        setWhitelist(data.whitelist ?? []);
      })
      .catch(() => setError("加载失败。"));
  }, []);

  useEffect(load, [load]);

  const act = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/admin/risk", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (res && !res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error ?? "操作失败。");
    } else {
      setError("");
    }
    load();
  };

  const active = bans.filter((b) => b.active);

  return (
    <div className="risk-page">
      <header>
        <h1>风控</h1>
        <p>自动封禁中 {active.length} 个 · 到期自动解封 · 管理员账号永不封禁</p>
      </header>
      {error ? <p className="risk-error">{error}</p> : null}

      <section className="risk-card">
        <h2>规则</h2>
        {rules.map((r) => (
          <div className="risk-row" key={r.id}>
            <span>{r.label}</span>
            <span className="risk-muted">
              {r.windowMinutes} 分钟内 {r.threshold} 次 → 封
              {r.subject === "ip" ? " IP" : "账号"}（1 小时 / 24 小时 / 7
              天分级）
            </span>
          </div>
        ))}
      </section>

      <section className="risk-card">
        <h2>封禁记录</h2>
        {bans.length === 0 ? (
          <p className="risk-muted">还没有封禁记录。</p>
        ) : null}
        {bans.map((b) => (
          <div className="risk-row" key={b.id}>
            <div>
              <strong>
                {b.subjectType === "ip" ? "IP" : "账号"} {b.subject}
              </strong>
              <div className="risk-muted">
                {b.reason} · {fmt(b.createdAt)} → {fmt(b.expiresAt)}
                {b.liftedAt
                  ? " · 已解封"
                  : b.active
                    ? " · 封禁中"
                    : " · 已到期"}
              </div>
            </div>
            {b.active ? (
              <button
                type="button"
                className="risk-btn"
                onClick={() => void act({ action: "lift", id: b.id })}
              >
                解封
              </button>
            ) : null}
          </div>
        ))}
      </section>

      <section className="risk-card">
        <h2>白名单 IP</h2>
        <div className="risk-row">
          <input
            value={wlSubject}
            onChange={(e) => setWlSubject(e.target.value)}
            placeholder="输入 IP，永不自动封禁"
            className="risk-input"
          />
          <button
            type="button"
            className="risk-btn"
            onClick={() => {
              if (!wlSubject.trim()) return;
              void act({
                action: "whitelist-add",
                subjectType: "ip",
                subject: wlSubject.trim(),
              });
              setWlSubject("");
            }}
          >
            加入
          </button>
        </div>
        {whitelist.map((w) => (
          <div className="risk-row" key={w.id}>
            <span>
              {w.subjectType === "ip" ? "IP" : "账号"} {w.subject}
              {w.note ? <span className="risk-muted"> · {w.note}</span> : null}
            </span>
            <button
              type="button"
              className="risk-btn risk-btn-ghost"
              onClick={() =>
                void act({
                  action: "whitelist-remove",
                  subjectType: w.subjectType,
                  subject: w.subject,
                })
              }
            >
              移出
            </button>
          </div>
        ))}
      </section>

      <section className="risk-card">
        <h2>最近事件</h2>
        {events.length === 0 ? <p className="risk-muted">暂无事件。</p> : null}
        {events.slice(0, 30).map((e) => (
          <div className="risk-row" key={e.id}>
            <span>
              {e.kind === "ban"
                ? "封禁"
                : e.kind === "lift"
                  ? "解封"
                  : e.kind === "whitelist-add"
                    ? "加白名单"
                    : "移出白名单"}{" "}
              {e.subject}
              {e.detail ? (
                <span className="risk-muted"> · {e.detail}</span>
              ) : null}
            </span>
            <span className="risk-muted">{fmt(e.createdAt)}</span>
          </div>
        ))}
      </section>
    </div>
  );
}
