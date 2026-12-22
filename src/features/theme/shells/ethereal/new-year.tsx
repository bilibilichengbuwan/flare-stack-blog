import { useEffect, useRef, useState, type CSSProperties } from "react";
import { getLocale } from "@/paraglide/runtime";

/**
 * The New Year dressing, kept year to year (owner, 2026-12-22): it
 * switches itself on and off by the visitor's local date, so nothing
 * needs deleting in January and it returns next December on its own.
 *
 * - Season (red home + countdown line): 1 Dec – 15 Jan.
 * - Fireworks: 1 Dec – 1 Jan; they stop on 2 Jan.
 * - Celebration (full-page China-E player): 31 Dec – 1 Jan; the music
 *   stops on 2 Jan with the fireworks. Closable, and a close is
 *   remembered for that New Year so it does not nag on every visit.
 *   `?newyear=1` previews it outside the window.
 *
 * The track is YUAN's "China-E"; playback is Apple's official preview
 * stream on loop, not a hosted copy of the recording. Browsers refuse
 * sound before a tap, so the player tries to start and otherwise
 * waits on its play button.
 */
const DAY_MS = 86_400_000;
const CHINA_E_PREVIEW =
  "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/8e/93/74/8e937433-cfba-cf78-2e19-4e045228bdee/mzaf_6236577601486710335.plus.aac.p.m4a";

/** 1 Dec – 15 Jan, any year: the red home and the countdown line. */
export function isNewYearSeason(now: Date): boolean {
  const month = now.getMonth();
  return month === 11 || (month === 0 && now.getDate() <= 15);
}

/** 1 Dec – 1 Jan, any year: fireworks stop on 2 Jan. */
export function isFireworksSeason(now: Date): boolean {
  const month = now.getMonth();
  return month === 11 || (month === 0 && now.getDate() === 1);
}

/** 31 Dec – 1 Jan, any year: the full-page celebration and its music. */
export function isNewYearCelebration(now: Date): boolean {
  const month = now.getMonth();
  const day = now.getDate();
  return (month === 11 && day === 31) || (month === 0 && day === 1);
}

/** The year being welcomed: next year on 31 Dec, this year on 1 Jan. */
export function celebrationYear(now: Date): number {
  return now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
}

function lineFor(now: Date): string | null {
  if (!isNewYearSeason(now)) return null;
  const zh = getLocale().startsWith("zh");
  const year = celebrationYear(now);
  if (now.getMonth() === 11) {
    const newYear = new Date(year, 0, 1);
    const days = Math.ceil((newYear.getTime() - now.getTime()) / DAY_MS);
    if (days <= 1) return zh ? "明天就跨年了" : "New Year's Eve is tomorrow";
    return zh ? `距 ${year} 还有 ${days} 天` : `${days} days to ${year}`;
  }
  if (now.getDate() === 1) {
    return zh ? `${year}，新年快乐` : `Happy New Year ${year}`;
  }
  return zh ? `${year} 年了，新年快乐` : `It's ${year} — Happy New Year`;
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

/**
 * The full-page celebration: the year, China-E on loop, a play/pause
 * and a close. Mounted by the shell only inside the celebration
 * window (or its preview); closing stops the music and is remembered
 * for this New Year.
 */
export function NewYearCelebration({ preview = false }: { preview?: boolean }) {
  const now = new Date();
  const year = celebrationYear(now);
  const zh = getLocale().startsWith("zh");
  const storageKey = `ethereal-new-year-closed-${year}`;
  const [closed, setClosed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (!preview && window.localStorage.getItem(storageKey)) {
      setClosed(true);
      return;
    }
    // Sound before a tap is refused by most browsers; try, and let
    // the play button carry it when refused.
    audioRef.current?.play().catch(() => setPlaying(false));
  }, [preview, storageKey]);

  if (closed) return null;

  const close = () => {
    audioRef.current?.pause();
    if (!preview) window.localStorage.setItem(storageKey, "1");
    setClosed(true);
  };
  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch(() => setPlaying(false));
    } else {
      audio.pause();
    }
  };

  return (
    <div
      className="ethereal-celebration"
      role="dialog"
      aria-modal="true"
      aria-label={zh ? `${year} 跨年` : `New Year ${year}`}
    >
      <button
        type="button"
        className="ethereal-celebration-close"
        onClick={close}
        aria-label={zh ? "关闭" : "Close"}
      >
        ×
      </button>
      <p className="ethereal-celebration-kicker">
        {zh ? "跨年快乐" : "HAPPY NEW YEAR"}
      </p>
      <p className="ethereal-celebration-year">{year}</p>
      <p className="ethereal-celebration-track">China-E · YUAN</p>
      <div className="ethereal-celebration-actions">
        <button
          type="button"
          className="ethereal-celebration-play"
          onClick={toggle}
        >
          {playing
            ? zh
              ? "暂停音乐"
              : "Pause"
            : zh
              ? "播放 China-E"
              : "Play China-E"}
        </button>
        <button
          type="button"
          className="ethereal-celebration-enter"
          onClick={close}
        >
          {zh ? "进入博客" : "Enter the blog"}
        </button>
      </div>
      <audio
        ref={audioRef}
        src={CHINA_E_PREVIEW}
        loop
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />
    </div>
  );
}
