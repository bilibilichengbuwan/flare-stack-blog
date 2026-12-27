import { useCallback, useEffect, useState } from "react";
import { AI_MODELS } from "../ai-models";

/**
 * Profile "AI API" tab: issue/revoke personal keys for the public
 * OpenAI-compatible API. Plaintext is shown once at creation; the
 * server stores only its hash.
 */
interface KeyRow {
  id: string;
  name: string;
  prefix: string;
  createdAt: number;
  lastUsedAt: number | null;
  revoked: boolean;
}

export function AiApiKeys() {
  const [keys, setKeys] = useState<KeyRow[]>([]);
  const [name, setName] = useState("");
  const [freshKey, setFreshKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/ai/keys");
    if (!res.ok) return;
    const data = (await res.json()) as { keys?: KeyRow[] };
    setKeys(data.keys ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/ai/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim() || undefined }),
      });
      const data = (await res.json()) as { key?: string; error?: string };
      if (!res.ok || !data.key) {
        setError(data.error ?? "生成失败，过会儿再试。");
        return;
      }
      setFreshKey(data.key);
      setName("");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    await fetch(`/api/ai/keys?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await load();
  };

  const models = AI_MODELS.filter((m) => m.kind === "chat")
    .map((m) => m.apiModel)
    .join("、");

  return (
    <div>
      <p>
        用自己的 Key 调本站 AI，OpenAI 格式，额度与网页版共用。接口地址{" "}
        <code>https://www.chengbuwan.com/v1</code>，请求头{" "}
        <code>Authorization: Bearer 你的Key</code>，模型名：{models}。
      </p>
      <pre style={{ overflowX: "auto", fontSize: 12 }}>
        {`curl https://www.chengbuwan.com/v1/chat/completions \\
  -H "Authorization: Bearer sk-cbw-..." \\
  -H "Content-Type: application/json" \\
  -d '{"model":"qwen4-35b-a3b","messages":[{"role":"user","content":"你好"}]}'`}
      </pre>
      {freshKey && (
        <p>
          新 Key（只显示这一次，存好）：<code>{freshKey}</code>{" "}
          <button
            type="button"
            onClick={() => void navigator.clipboard?.writeText(freshKey)}
          >
            复制
          </button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Key 名字（可选）"
          maxLength={40}
        />
        <button type="button" disabled={busy} onClick={() => void create()}>
          生成 Key
        </button>
      </div>
      <ul>
        {keys.map((k) => (
          <li key={k.id}>
            {k.name} · <code>{k.prefix}…</code> ·{" "}
            {new Date(k.createdAt).toLocaleDateString()}
            {k.lastUsedAt
              ? ` · 上次使用 ${new Date(k.lastUsedAt).toLocaleString()}`
              : " · 未使用"}
            {k.revoked ? (
              " · 已吊销"
            ) : (
              <>
                {" "}
                <button type="button" onClick={() => void revoke(k.id)}>
                  吊销
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
