import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  getSessionItem,
  getStoredItem,
  removeStoredItem,
  setSessionItem,
  setStoredItem,
} from "@/lib/safe-storage";
import { getLocale } from "@/paraglide/runtime";

/**
 * The New Year dressing, kept year to year (owner, 2026-12-22): it
 * switches itself on and off by the visitor's local date, so nothing
 * needs deleting in January and it returns next December on its own.
 *
 * - Season (red home + countdown line): 1 Dec – 15 Jan.
 * - Fireworks (home page): 1 Dec – 1 Jan; they stop on 2 Jan.
 * - Music: a small floating player in the corner of every page, like
 *   the players on other personal sites — not a full-screen page.
 *   It plays YUAN's "China-E" across the whole site 1 Dec – 1 Jan and
 *   stops with the fireworks on 2 Jan. The visitor can pause it or
 *   close it; a close is remembered for that New Year so it does not
 *   nag on every visit, but a lone disc stays in the corner so the
 *   player can always be brought back (owner, 2026-12-25: the icon
 *   was gone with no way back). `?newyear=1` previews it outside the
 *   window.
 *
 * Playback is the full track, self-hosted from the owner's own copy
 * (2026-12-25, replacing Apple's 90-second preview loop). Browsers
 * refuse sound before a tap, so the player tries to start on load,
 * then on the visitor's first tap or keypress anywhere — unless they
 * paused or closed it themselves.
 */
const DAY_MS = 86_400_000;
const CHINA_E_TRACK = "/audio/china-e.mp3";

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

/** 1 Dec – 1 Jan, any year: the floating China-E player, site-wide. */
export function isNewYearMusicSeason(now: Date): boolean {
  return isFireworksSeason(now);
}

/** The year being welcomed: next year in December, this year in January. */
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

function clockText(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * The floating New Year player: a spinning disc, the track, a thin
 * progress bar, play/pause and close, fixed in the bottom-left corner
 * of every page. Mounted by the shell only inside the music window
 * (or its preview). The playhead is kept in session storage so a full
 * page load picks the track up where it left off.
 */
export function NewYearMusicPlayer({ preview = false }: { preview?: boolean }) {
  const year = celebrationYear(new Date());
  const zh = getLocale().startsWith("zh");
  const closedKey = `ethereal-new-year-music-closed-${year}`;
  const positionKey = `ethereal-new-year-music-position-${year}`;
  const [closed, setClosed] = useState(
    () => !preview && getStoredItem(closedKey) === "1",
  );
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement>(null);
  const progressBarRef = useRef<HTMLSpanElement>(null);
  const timeTextRef = useRef<Text | null>(null);
  const timeContainerRef = useRef<HTMLParagraphElement>(null);
  // A pause or close by hand ends the autostart attempts for good.
  const stoppedByHand = useRef(false);
  const lastSaved = useRef(0);
  const lastSecond = useRef(-1);

  const syncTimeDom = (currentTime: number, totalDuration: number) => {
    if (progressBarRef.current) {
      progressBarRef.current.style.width = totalDuration
        ? `${(currentTime / totalDuration) * 100}%`
        : "0%";
    }
    const whole = Math.floor(currentTime);
    if (whole !== lastSecond.current) {
      lastSecond.current = whole;
      const text = `${clockText(currentTime)} / ${clockText(totalDuration)}`;
      if (timeTextRef.current) {
        timeTextRef.current.nodeValue = text;
      } else if (timeContainerRef.current?.firstChild) {
        timeTextRef.current = timeContainerRef.current.firstChild as Text;
        timeTextRef.current.nodeValue = text;
      }
    }
  };

  useEffect(() => {
    if (closed) return;
    const start = () => {
      if (!stoppedByHand.current) {
        audioRef.current?.play().catch(() => setPlaying(false));
      }
    };
    start();
    // Sound before a tap is refused by most browsers; the first tap
    // or keypress anywhere on the page is the visitor's go-ahead.
    window.addEventListener("pointerdown", start);
    window.addEventListener("keydown", start);
    return () => {
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
    };
  }, [closed]);

  if (closed) {
    // Closed for the season, but never gone for good: the disc alone
    // stays as the way back in.
    return (
      <button
        type="button"
        className="ethereal-music-reopen"
        onClick={() => {
          stoppedByHand.current = false;
          removeStoredItem(closedKey);
          setClosed(false);
        }}
        aria-label={
          zh ? "打开跨年音乐播放器" : "Open the New Year music player"
        }
      >
        <span aria-hidden="true" />
      </button>
    );
  }

  const close = () => {
    stoppedByHand.current = true;
    audioRef.current?.pause();
    if (!preview) setStoredItem(closedKey, "1");
    setClosed(true);
  };
  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      stoppedByHand.current = false;
      audio.play().catch(() => setPlaying(false));
    } else {
      stoppedByHand.current = true;
      audio.pause();
    }
  };
  const seek = (event: React.MouseEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(
      1,
      Math.max(0, (event.clientX - rect.left) / rect.width),
    );
    audio.currentTime = ratio * duration;
    syncTimeDom(audio.currentTime, duration);
    setPosition(audio.currentTime);
  };

  return (
    <div
      className="ethereal-music"
      data-playing={playing || undefined}
      role="region"
      aria-label={zh ? "跨年音乐" : "New Year music"}
    >
      <button
        type="button"
        className="ethereal-music-disc"
        onClick={toggle}
        aria-label={
          playing
            ? zh
              ? "暂停 China-E"
              : "Pause China-E"
            : zh
              ? "播放 China-E"
              : "Play China-E"
        }
      >
        <span aria-hidden="true" />
      </button>
      <div className="ethereal-music-body">
        <p className="ethereal-music-track">
          China-E <span>· YUAN</span>
        </p>
        <div
          className="ethereal-music-progress"
          onClick={seek}
          role="presentation"
        >
          <span
            ref={progressBarRef}
            style={{
              width: duration ? `${(position / duration) * 100}%` : "0%",
            }}
          />
        </div>
        <p ref={timeContainerRef} className="ethereal-music-time">
          {clockText(position)} / {clockText(duration)}
          <span>{zh ? ` · ${year} 跨年` : ` · New Year ${year}`}</span>
        </p>
      </div>
      <button
        type="button"
        className="ethereal-music-toggle"
        onClick={toggle}
        aria-label={playing ? (zh ? "暂停" : "Pause") : zh ? "播放" : "Play"}
      >
        {playing ? (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
        )}
      </button>
      <button
        type="button"
        className="ethereal-music-close"
        onClick={close}
        aria-label={zh ? "关闭音乐" : "Close the music player"}
      >
        ×
      </button>
      <audio
        ref={audioRef}
        src={CHINA_E_TRACK}
        loop
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={(event) => {
          const audio = event.currentTarget;
          setDuration(audio.duration);
          const saved = Number(getSessionItem(positionKey) ?? 0);
          if (saved > 0 && saved < audio.duration - 1) {
            audio.currentTime = saved;
            setPosition(saved);
            syncTimeDom(saved, audio.duration);
          } else {
            syncTimeDom(audio.currentTime, audio.duration);
          }
        }}
        onTimeUpdate={(event) => {
          const audio = event.currentTarget;
          // Update bar and clock directly via refs to avoid re-rendering 4x/sec.
          syncTimeDom(audio.currentTime, audio.duration || duration);
          if (Math.abs(audio.currentTime - lastSaved.current) >= 2) {
            lastSaved.current = audio.currentTime;
            setSessionItem(positionKey, String(audio.currentTime));
          }
        }}
      />
    </div>
  );
}
