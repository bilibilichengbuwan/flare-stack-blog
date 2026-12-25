import { useRef } from "react";
import { getLocale } from "@/paraglide/runtime";
import { gameBySlug, gameText, gamesCopy } from "../games-data";
import "./games.css";

/**
 * One game (/games/:slug): the single-file game runs in an iframe so
 * its fixed-position HUD and touch controls stay inside the frame.
 * Fullscreen expands the frame; phones can also open it directly.
 */
export function GamePage({ slug }: { slug: string }) {
  const locale = getLocale();
  const copy = gamesCopy(locale);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const game = gameBySlug(slug);

  if (!game) {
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

  const text = gameText(game, locale);

  const goFullscreen = () => {
    const frame = frameRef.current;
    if (!frame) return;
    if (frame.requestFullscreen) {
      void frame.requestFullscreen().catch(() => {
        window.open(game.file, "_blank", "noopener");
      });
    } else {
      window.open(game.file, "_blank", "noopener");
    }
  };

  return (
    <div className="games-page gm-play-page">
      <header className="gm-play-head">
        <div>
          <h1>{text.name}</h1>
          <p>{text.line}</p>
        </div>
        <div className="gm-play-actions">
          <button type="button" className="gm-btn" onClick={goFullscreen}>
            {copy.fullscreen}
          </button>
          <a
            className="gm-link-more"
            href={game.file}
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
          src={game.file}
          title={text.name}
          allow="fullscreen; autoplay"
          allowFullScreen
        />
      </div>

      <p className="gm-controls gm-play-controls">{text.controls}</p>
      <p>
        <a className="gm-link-more" href="/games">
          &lt; {copy.back}
        </a>
      </p>
    </div>
  );
}
