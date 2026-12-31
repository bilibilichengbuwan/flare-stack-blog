import { useRouteContext } from "@tanstack/react-router";
import { ArrowDown } from "lucide-react";
import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type Ref,
} from "react";
import { SocialLinks } from "@/components/layout/social-links";
import {
  focalObjectPosition,
  isFocalPointCentred,
} from "@/components/ui/focal-point";
import { IconButton } from "@/components/ui/icon-button";
import {
  getPublicImageSrc,
  getPublicImageSrcSet,
  PUBLIC_IMAGE_WIDTH,
} from "@/features/media/utils/media.utils";
import { useBannerFocus } from "@/features/theme/utils/theme-preview-live";
import { useMotionPresence, useReducedMotion } from "@/hooks/use-motion";
import { splitGraphemes } from "@/lib/text-graphemes";
import { m } from "@/paraglide/messages";
import { NewYearLine } from "./new-year";
import type { Wallpaper } from "./options";

/** How long the introduction takes to fade once the home page is left. */
const INTRO_FADE_MS = 260;

/** The tagline's typing: a short wait, then the whole line typed out. */
const TYPE_DELAY_MS = 500;
const TYPE_DURATION_MS = 2400;

/**
 * The tagline typed out a character at a time, in reading order — a
 * line that wraps types its first line before its second, where a
 * clipped reveal would show both at once. The whole line is in the
 * markup for a screen reader, and an invisible copy holds the typed
 * one's height so the links under it do not shift as it grows. A
 * reader who asked for less motion gets the line whole.
 */
function Typewriter({ text }: { text: string }) {
  const reducedMotion = useReducedMotion();
  const characters = useMemo(() => splitGraphemes(text), [text]);
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (reducedMotion) {
      setShown(characters.length);
      return;
    }
    setShown(0);
    const step = Math.max(
      16,
      TYPE_DURATION_MS / Math.max(1, characters.length),
    );
    let timer = 0;
    const start = window.setTimeout(() => {
      timer = window.setInterval(() => {
        setShown((count) => {
          if (count >= characters.length) {
            window.clearInterval(timer);
            return count;
          }
          return count + 1;
        });
      }, step);
    }, TYPE_DELAY_MS);
    return () => {
      window.clearTimeout(start);
      window.clearInterval(timer);
    };
  }, [characters, reducedMotion]);

  return (
    <span className="ethereal-typewriter">
      <span className="sr-only">{text}</span>
      <span className="ethereal-typewriter-sizer" aria-hidden="true">
        {characters.map((character, index) => (
          <span key={index}>{character}</span>
        ))}
      </span>
      <span className="ethereal-typewriter-line" aria-hidden="true">
        {characters.slice(0, shown).join("")}
      </span>
    </span>
  );
}
/** Where the scroll cue leaves the top of the body: under the navbar. */
const CUE_REST_PX = 84;

/** The place of an element in the entrance order. */
function step(index: number) {
  return { "--ethereal-step": index } as CSSProperties;
}

/**
 * The banner and, on the home page, the introduction over it: the site
 * title, the tagline typed out (the description when no tagline is set),
 * and the social links. With the wallpaper off the introduction stands on
 * the page ground instead, and the other pages have no hero at all.
 */
export function Hero({
  gaugeRef,
  home,
  wallpaper,
}: {
  /** Has the height the banner is on its way to, whatever its transition. */
  gaugeRef: Ref<HTMLDivElement>;
  home: boolean;
  wallpaper: Wallpaper;
}) {
  const { siteConfig } = useRouteContext({ from: "__root__" });
  const reducedMotion = useReducedMotion();
  const present = useMotionPresence(home, INTRO_FADE_MS);
  const bannerFocus = useBannerFocus();
  const bannerCentred = isFocalPointCentred(bannerFocus);
  const typedLine = siteConfig.tagline || siteConfig.description;

  if (wallpaper === "off" && !home) {
    return (
      <div ref={gaugeRef} className="ethereal-hero-gauge" aria-hidden="true" />
    );
  }

  return (
    <>
      <div ref={gaugeRef} className="ethereal-hero-gauge" aria-hidden="true" />
      <section className="ethereal-hero" data-home={home}>
        {wallpaper !== "off" ? (
          <>
            <div className="ethereal-hero-banner">
              <img
                src={getPublicImageSrc(
                  siteConfig.bannerImage,
                  PUBLIC_IMAGE_WIDTH.banner,
                )}
                srcSet={getPublicImageSrcSet(siteConfig.bannerImage, [
                  PUBLIC_IMAGE_WIDTH.cover,
                  PUBLIC_IMAGE_WIDTH.banner,
                ])}
                sizes="100vw"
                alt="banner"
                fetchPriority={home ? "high" : "auto"}
                decoding={home ? undefined : "async"}
                style={
                  bannerCentred
                    ? undefined
                    : {
                        objectPosition: focalObjectPosition(bannerFocus),
                      }
                }
              />
            </div>
            <div className="ethereal-hero-shade" aria-hidden="true" />
          </>
        ) : null}
        {present ? (
          <div className="ethereal-intro" inert={!home} aria-hidden={!home}>
            <h1 className="ethereal-intro-title ethereal-rise" style={step(0)}>
              {siteConfig.title}
            </h1>
            {typedLine ? (
              <p
                className="ethereal-intro-tagline ethereal-rise"
                style={step(1)}
              >
                <Typewriter text={typedLine} />
              </p>
            ) : null}
            <div
              className="ethereal-intro-socials ethereal-rise"
              style={step(2)}
            >
              <SocialLinks className="flex items-center gap-2" />
            </div>
            <NewYearLine />
            <IconButton
              size="lg"
              className="ethereal-cue ethereal-rise"
              style={step(4)}
              label={m.theme_ethereal_scroll_down()}
              onClick={(event) => {
                const body = event.currentTarget
                  .closest("[data-theme-shell]")
                  ?.querySelector('[data-shell-region="body"]');
                const top = body
                  ? body.getBoundingClientRect().top + window.scrollY
                  : window.innerHeight;
                window.scrollTo({
                  top: Math.max(0, top - CUE_REST_PX),
                  behavior: reducedMotion ? "auto" : "smooth",
                });
              }}
            >
              <ArrowDown size={18} strokeWidth={1.75} />
            </IconButton>
          </div>
        ) : null}
      </section>
    </>
  );
}
