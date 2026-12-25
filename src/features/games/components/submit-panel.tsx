import { useCallback, useEffect, useRef, useState } from "react";
import { getLocale } from "@/paraglide/runtime";
import { gamesCopy } from "../games-data";

export interface UserGameCard {
  slug: string;
  name: string;
  line: string;
  author: string;
}

interface MyGame extends UserGameCard {
  id: number;
  status: "pending" | "approved" | "rejected" | "removed";
  reviewReason: string | null;
}

const ART_PALETTES: Array<[string, string]> = [
  ["#1d3557", "#457b9d"],
  ["#3a0ca3", "#7209b7"],
  ["#0b3954", "#087e8b"],
  ["#5f0f40", "#9a031e"],
  ["#22223b", "#4a4e69"],
  ["#073b4c", "#118ab2"],
];

export function userGameArt(slug: string): { from: string; to: string } {
  let hash = 0;
  for (const ch of slug) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const [from, to] = ART_PALETTES[hash % ART_PALETTES.length];
  return { from, to };
}

export function useUserGames() {
  const [games, setGames] = useState<Array<UserGameCard>>([]);
  useEffect(() => {
    let live = true;
    fetch("/api/games/list")
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{ games?: Array<UserGameCard> }>)
          : Promise.resolve({ games: [] }),
      )
      .then((data: { games?: Array<UserGameCard> }) => {
        if (live) setGames(data.games ?? []);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return games;
}

/**
 * Publish-your-game panel: login gate, name + one-liner + single
 * HTML file, then the server reviews it. Own games list below with
 * status and rejection reason.
 */
export function SubmitPanel() {
  const copy = gamesCopy(getLocale());
  const [mine, setMine] = useState<Array<MyGame> | null>(null);
  const [name, setName] = useState("");
  const [line, setLine] = useState("");
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const htmlRef = useRef<string>("");

  const loadMine = useCallback(() => {
    fetch("/api/games/mine")
      .then(async (res) => {
        if (!res.ok) {
          setMine(null);
          return;
        }
        const data = (await res.json()) as { games: Array<MyGame> };
        setMine(data.games);
      })
      .catch(() => setMine(null));
  }, []);

  useEffect(loadMine, [loadMine]);

  const statusLabel = (status: MyGame["status"]) =>
    status === "pending"
      ? copy.statusPending
      : status === "approved"
        ? copy.statusApproved
        : status === "rejected"
          ? copy.statusRejected
          : copy.statusRemoved;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    if (file.size > 2 * 1024 * 1024) {
      setError("文件超过 2MB 上限。");
      return;
    }
    htmlRef.current = await file.text();
    setFileName(file.name);
    if (!name) setName(file.name.replace(/\.html?$/i, "").slice(0, 40));
  };

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/games/submit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, line, html: htmlRef.current }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "提交失败，请重试。");
        return;
      }
      setName("");
      setLine("");
      setFileName("");
      htmlRef.current = "";
      loadMine();
    } catch {
      setError("提交失败，请重试。");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    await fetch(`/api/games/mine?id=${id}`, { method: "DELETE" }).catch(
      () => {},
    );
    loadMine();
  };

  return (
    <section className="gm-submit">
      <h2>{copy.submitTitle}</h2>
      <p className="gm-submit-line">{copy.submitLine}</p>
      {mine === null ? (
        <a className="gm-btn" href="/login?redirectTo=/games">
          {copy.loginToSubmit}
        </a>
      ) : (
        <>
          <div className="gm-form">
            <input
              className="gm-input"
              value={name}
              maxLength={40}
              placeholder={copy.submitName}
              onChange={(e) => setName(e.target.value)}
            />
            <input
              className="gm-input"
              value={line}
              maxLength={80}
              placeholder={copy.submitIntro}
              onChange={(e) => setLine(e.target.value)}
            />
            <label className="gm-file">
              <span>{fileName || copy.submitFile}</span>
              <input
                type="file"
                accept=".html,.htm,text/html"
                hidden
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              className="gm-btn gm-submit-btn"
              disabled={busy || !name.trim() || !line.trim() || !fileName}
              onClick={() => void submit()}
            >
              {busy ? copy.submitting : copy.submitBtn}
            </button>
          </div>
          {error ? <p className="gm-error">{error}</p> : null}
          {mine.length > 0 ? (
            <div className="gm-mine">
              <h3>{copy.myGames}</h3>
              {mine.map((game) => (
                <div className="gm-mine-row" key={game.id}>
                  <div className="gm-mine-main">
                    <strong>{game.name}</strong>
                    <span className={`gm-status gm-status-${game.status}`}>
                      {statusLabel(game.status)}
                    </span>
                    {game.reviewReason ? (
                      <span className="gm-reason">{game.reviewReason}</span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="gm-delete"
                    onClick={() => void remove(game.id)}
                  >
                    {copy.deleteGame}
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
