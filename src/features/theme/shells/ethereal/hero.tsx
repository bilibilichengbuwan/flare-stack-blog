import { useRouteContext } from "@tanstack/react-router";
import { ArrowDown } from "lucide-react";
import type { CSSProperties, Ref } from "react";
import { SocialLinks } from "@/components/layout/social-links";
import {
  focalObjectPosition,
  isFocalPointCentred,
} from "@/components/ui/focal-point";
import { IconButton } from "@/components/ui/icon-button";
import {
  getPublicImageSrc,
  PUBLIC_IMAGE_WIDTH,
} from "@/features/media/utils/media.utils";
import { useBannerFocus } from "@/features/theme/utils/theme-preview-live";
import { useMotionPresence, useReducedMotion } from "@/hooks/use-motion";
import { m } from "@/paraglide/messages";
import type { Wallpaper } from "./options";

/** How long the introduction takes to fade once the home page is left. */
const INTRO_FADE_MS = 260;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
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
  const typeSteps = Math.min(
    60,
    Math.max(8, [...graphemes.segment(typedLine)].length),
  );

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
                alt="banner"
                fetchPriority={home ? "high" : "auto"}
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
                <span
                  className="ethereal-typewriter"
                  style={
                    { "--ethereal-type-steps": typeSteps } as CSSProperties
                  }
                >
                  {typedLine}
                </span>
              </p>
            ) : null}
            <div
              className="ethereal-intro-socials ethereal-rise"
              style={step(2)}
            >
              <SocialLinks />
            </div>
            <IconButton
              size="lg"
              className="ethereal-cue ethereal-rise"
              style={step(3)}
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
