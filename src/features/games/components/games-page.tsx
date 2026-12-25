import { useEffect, useRef } from "react";
import { getLocale } from "@/paraglide/runtime";
import { GAMES, gameText, gamesCopy } from "../games-data";
import { SubmitPanel, useUserGames, userGameArt } from "./submit-panel";
import "./games.css";

/**
 * The mini-game zone (/games): Apple-flavour product page per the
 * chengbuwan-ui skill — centred oversized headline, one sentence,
 * cards read straight from the registry in games-data.ts.
 */
export function GamesPage() {
  const locale = getLocale();
  const copy = gamesCopy(locale);
  const userGames = useUserGames();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const blocks = root.querySelectorAll("[data-gm-reveal]");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("gm-in");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12 },
    );
    blocks.forEach((block) => {
      block.classList.add("gm-reveal-init");
      observer.observe(block);
    });
    return () => observer.disconnect();
  }, []);

  return (
    <div className="games-page" ref={rootRef}>
      <header className="gm-hero" data-gm-reveal>
        <p className="gm-eyebrow">{copy.eyebrow}</p>
        <h1>{copy.headline}</h1>
        <p className="gm-lede">{copy.lede}</p>
      </header>

      <section className="gm-grid" data-gm-reveal>
        {GAMES.map((game) => {
          const text = gameText(game, locale);
          return (
            <article className="gm-card" key={game.slug}>
              <a
                className="gm-art"
                href={`/games/${game.slug}`}
                style={{
                  background: `linear-gradient(135deg, ${game.art.from}, ${game.art.to})`,
                }}
                aria-label={text.name}
              >
                <span>{game.art.mark}</span>
              </a>
              <div className="gm-card-body">
                <h2>{text.name}</h2>
                <p>{text.line}</p>
                <p className="gm-controls">{text.controls}</p>
                <a className="gm-btn" href={`/games/${game.slug}`}>
                  {copy.play}
                </a>
              </div>
            </article>
          );
        })}
        {userGames.map((game) => {
          const art = userGameArt(game.slug);
          return (
            <article className="gm-card" key={game.slug}>
              <a
                className="gm-art"
                href={`/games/${game.slug}`}
                style={{
                  background: `linear-gradient(135deg, ${art.from}, ${art.to})`,
                }}
                aria-label={game.name}
              >
                <span>{game.name.slice(0, 4)}</span>
              </a>
              <div className="gm-card-body">
                <h2>{game.name}</h2>
                <p>{game.line}</p>
                <p className="gm-controls">{copy.byAuthor(game.author)}</p>
                <a className="gm-btn" href={`/games/${game.slug}`}>
                  {copy.play}
                </a>
              </div>
            </article>
          );
        })}
      </section>

      <SubmitPanel />

      <p className="gm-footnote">{copy.footNote}</p>
    </div>
  );
}
