import { useEffect, useRef, useState } from "react";
import { getLocale } from "@/paraglide/runtime";
import { gameBySlug, gameText, gamesCopy } from "../games-data";
import type { UserGameCard } from "./submit-panel";
import "./games.css";

/**
 * One game (/games/:slug). Built-in games are static files under
 * public/play/. User games (ug-*) come from /api/games/list and run
 * in a sandboxed iframe — allow-scripts only, no allow-same-origin,
 * so the game gets an opaque origin and cannot touch blog cookies
 * or storage. The file response carries the same sandbox via CSP.
 */
export function GamePage({ slug }: { slug: string }) {
  const locale = getLocale();
  const copy = gamesCopy(locale);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const builtin = gameBySlug(slug);
  const isUserGame = slug.startsWith("ug-");
  const [userGame, setUserGame] = useState<UserGameCard | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!isUserGame) return;
    let live = true;
    fetch("/api/games/list")
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{ games?: Array<UserGameCard> }>)
          : Promise.resolve({ games: [] }),
      )
      .then((data: { games?: Array<UserGameCard> }) => {
        if (!live) return;
        const found = (data.games ?? []).find((g) => g.slug === slug);
        if (found) setUserGame(found);
        else setMissing(true);
      })
      .catch(() => live && setMissing(true));
    return () => {
      live = false;
    };
  }, [slug, isUserGame]);

  const name = builtin
    ? gameText(builtin, locale).name
    : (userGame?.name ?? "");
  const line = builtin
    ? gameText(builtin, locale).line
    : (userGame?.line ?? "");
  const controls = builtin
    ? gameText(builtin, locale).controls
    : copy.controlsUser;
  const file = builtin ? builtin.file : `/play/u/${slug}`;

  if ((!builtin && !isUserGame) || missing) {
    return (
      <div className="games-page">
        <p className="gm-lede gm-not-found">{copy.notFound}</p>
        <p className="gm-not-found">
          <a className="gm-link-more" href="/games">
            {copy.back} &gt;
          </a>
        </p>
      </div>
    );
  }

  const goFullscreen = () => {
    const frame = frameRef.current;
    if (!frame) return;
    if (frame.requestFullscreen) {
      void frame.requestFullscreen().catch(() => {
        window.open(file, "_blank", "noopener");
      });
    } else {
      window.open(file, "_blank", "noopener");
    }
  };

  return (
    <div className="games-page gm-play-page">
      <header className="gm-play-head">
        <div>
          <h1>{name}</h1>
          <p>{line}</p>
          {userGame ? (
            <p className="gm-controls">{copy.byAuthor(userGame.author)}</p>
          ) : null}
        </div>
        <div className="gm-play-actions">
          <button type="button" className="gm-btn" onClick={goFullscreen}>
            {copy.fullscreen}
          </button>
          <a
            className="gm-link-more"
            href={file}
            target="_blank"
            rel="noopener"
          >
            {copy.openDirect} &gt;
          </a>
        </div>
      </header>

      <div className="gm-stage">
        <iframe
          ref={frameRef}
          className="gm-frame"
          src={file}
          title={name}
          allow="fullscreen; autoplay"
          allowFullScreen
          {...(isUserGame
            ? { sandbox: "allow-scripts allow-pointer-lock allow-modals" }
            : {})}
        />
      </div>

      <p className="gm-controls gm-play-controls">{controls}</p>
      <p>
        <a className="gm-link-more" href="/games">
          &lt; {copy.back}
        </a>
      </p>
    </div>
  );
}
