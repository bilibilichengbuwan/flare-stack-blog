import { useCallback, useEffect, useState } from "react";
import "./games.css";

interface AdminGame {
  id: number;
  slug: string;
  name: string;
  line: string;
  author: string;
  status: "pending" | "approved" | "rejected" | "removed";
  reviewReason: string | null;
  sizeBytes: number;
}

const STATUS_LABEL: Record<AdminGame["status"], string> = {
  pending: "审核中",
  approved: "已发布",
  rejected: "未通过",
  removed: "已下架",
};

/** Admin review queue for user games: preview sandboxed, then decide. */
export function GamesAdminPage() {
  const [games, setGames] = useState<Array<AdminGame>>([]);
  const [error, setError] = useState("");
  const [previewId, setPreviewId] = useState<number | null>(null);

  const load = useCallback(() => {
    fetch("/api/games/admin")
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          games?: Array<AdminGame>;
          error?: string;
        };
        if (!res.ok) {
          setError(data.error ?? "加载失败。");
          return;
        }
        setGames(data.games ?? []);
      })
      .catch(() => setError("加载失败。"));
  }, []);

  useEffect(load, [load]);

  const act = async (path: string, body: Record<string, unknown>) => {
    await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => {});
    load();
  };

  return (
    <div className="games-page">
      <header className="gm-play-head">
        <div>
          <h1>用户游戏审核</h1>
          <p>待审核 {games.filter((g) => g.status === "pending").length} 个</p>
        </div>
      </header>
      {error ? <p className="gm-error">{error}</p> : null}
      {games.map((game) => (
        <article className="gm-card gm-admin-card" key={game.id}>
          <div className="gm-card-body">
            <h2>{game.name}</h2>
            <p>{game.line}</p>
            <p className="gm-controls">
              作者 {game.author} · {(game.sizeBytes / 1024).toFixed(0)}KB ·{" "}
              {STATUS_LABEL[game.status]}
              {game.reviewReason ? ` · ${game.reviewReason}` : ""}
            </p>
            <div className="gm-admin-actions">
              <button
                type="button"
                className="gm-btn gm-btn-ghost"
                onClick={() =>
                  setPreviewId(previewId === game.id ? null : game.id)
                }
              >
                预览
              </button>
              {game.status === "pending" ? (
                <>
                  <button
                    type="button"
                    className="gm-btn"
                    onClick={() =>
                      void act("/api/games/admin/review", {
                        id: game.id,
                        approve: true,
                      })
                    }
                  >
                    通过
                  </button>
                  <button
                    type="button"
                    className="gm-btn gm-btn-danger"
                    onClick={() =>
                      void act("/api/games/admin/review", {
                        id: game.id,
                        approve: false,
                      })
                    }
                  >
                    拒绝
                  </button>
                </>
              ) : null}
              {game.status === "approved" ? (
                <button
                  type="button"
                  className="gm-btn gm-btn-danger"
                  onClick={() =>
                    void act("/api/games/admin/remove", { id: game.id })
                  }
                >
                  下架
                </button>
              ) : null}
            </div>
            {previewId === game.id ? (
              <div className="gm-stage gm-admin-stage">
                <iframe
                  className="gm-frame"
                  src={`/api/games/admin/preview?id=${game.id}`}
                  title={game.name}
                  sandbox="allow-scripts allow-pointer-lock allow-modals"
                />
              </div>
            ) : null}
          </div>
        </article>
      ))}
      {games.length === 0 && !error ? (
        <p className="gm-lede">还没有用户提交游戏。</p>
      ) : null}
    </div>
  );
}
