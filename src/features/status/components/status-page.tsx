import { useEffect, useState } from "react";
import { getLocale } from "@/paraglide/runtime";
import "./status.css";

interface Item {
  id: string;
  online: boolean;
  latencyMs: number | null;
}
interface Payload {
  ok: boolean;
  checkedAt: number;
  items: Item[];
}

const NAMES: Record<string, [string, string]> = {
  blog: ["博客官网", "Blog website"],
  "hosting-server": ["托管服务器", "Hosting server"],
};

export function StatusPage() {
  const en = getLocale() === "en";
  const [data, setData] = useState<Payload | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/status")
        .then((r) => r.json())
        .then((d) => alive && setData(d as Payload))
        .catch(() => alive && setFailed(true));
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const onlineCount = data?.items.filter((i) => i.online).length ?? 0;
  const total = data?.items.length ?? 0;


  return (
    <div className="st-page">
      <header className="st-hero">
        <p className="st-eyebrow">{en ? "STATUS" : "运行状态"}</p>
        <h1>
          {en ? "Service status" : "服务运行状态"}
          <span className="st-orange">.</span>
        </h1>
        <p className="st-sub">
          {!data && !failed
            ? en
              ? "Checking…"
              : "正在获取运行状态…"
            : failed
              ? en
                ? "Could not load status."
                : "状态加载失败，稍后刷新。"
              : data?.ok
                ? en
                  ? `All ${total} services operational`
                  : `全部 ${total} 项服务运行正常`
                : en
                  ? `${onlineCount}/${total} services operational`
                  : `${onlineCount}/${total} 项服务运行正常`}
        </p>
        {data && (
          <p className="st-time">
            {en ? "Last checked " : "最近检查 "}
            {new Date(data.checkedAt).toLocaleTimeString(en ? "en-GB" : "zh-CN")}
            {en ? " · refreshes every minute" : " · 每分钟自动刷新"}
          </p>
        )}
      </header>
      {data && (
        <section className="st-group">
          <div className="st-list">
            {data.items.map((i) => (
              <div className="st-row" key={i.id}>
                <span className={`st-dot ${i.online ? "on" : "off"}`} />
                <span className="st-name">{NAMES[i.id]?.[en ? 1 : 0] ?? i.id}</span>
                <span className="st-lat">
                  {i.online && i.latencyMs != null ? `${i.latencyMs} ms` : ""}
                </span>
                <span className={`st-badge ${i.online ? "on" : "off"}`}>
                  {i.online ? (en ? "Operational" : "运行中") : en ? "Outage" : "故障"}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
