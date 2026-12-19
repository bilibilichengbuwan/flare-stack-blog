import { useEffect, useState, type CSSProperties } from "react";
import { getLocale } from "@/paraglide/runtime";

/**
 * A temporary New Year line under the home introduction: one quiet
 * sentence with a hairline either side, counting down to 2027.
 *
 * It renders nothing outside 1 Dec 2026 – 15 Jan 2027 (the visitor's
 * local dates), so it removes itself after mid-January; deleting this
 * file, its use in hero.tsx and the .ethereal-new-year rules in
 * hero.css removes it sooner. The text is set after mount only, so
 * the server markup never disagrees with the visitor's clock.
 */
const SHOW_FROM = new Date(2026, 11, 1);
const NEW_YEAR = new Date(2027, 0, 1);
const SHOW_UNTIL = new Date(2027, 0, 16);
const DAY_MS = 86_400_000;

/** The seasonal window the countdown line, the red home and the
 * fireworks share; all of them stop after 15 Jan 2027. */
export function isNewYearSeason(now: Date): boolean {
  return now >= SHOW_FROM && now < SHOW_UNTIL;
}

function lineFor(now: Date): string | null {
  if (now < SHOW_FROM || now >= SHOW_UNTIL) return null;
  const zh = getLocale().startsWith("zh");
  if (now < NEW_YEAR) {
    const days = Math.ceil((NEW_YEAR.getTime() - now.getTime()) / DAY_MS);
    if (days <= 1) return zh ? "明天就跨年了" : "New Year's Eve is tomorrow";
    return zh ? `距 2027 还有 ${days} 天` : `${days} days to 2027`;
  }
  const sameDay = now.getDate() === 1;
  if (sameDay) return zh ? "2027，新年快乐" : "Happy New Year 2027";
  return zh ? "2027 年了，新年快乐" : "It's 2027 — Happy New Year";
}

export function NewYearLine() {
  const [line, setLine] = useState<string | null>(null);

  useEffect(() => {
    setLine(lineFor(new Date()));
  }, []);

  if (!line) return null;
  return (
    <p
      className="ethereal-new-year ethereal-rise"
      style={{ "--ethereal-step": 3 } as CSSProperties}
    >
      <span aria-hidden="true" />
      {line}
      <span aria-hidden="true" />
    </p>
  );
}
