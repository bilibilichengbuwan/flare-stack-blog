import {
  ScriptOnce,
  useLocation,
  useRouter,
  useRouteContext,
} from "@tanstack/react-router";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { FirstScreenProvider } from "@/features/theme/components/first-screen";
import {
  ThemeRecipeProvider,
  useThemeRecipe,
} from "@/features/theme/components/theme-recipe";
import { TocSlot } from "@/features/theme/components/toc-slot";
import type {
  SidebarCard,
  ThemeShell,
  ThemeShellProps,
} from "@/features/theme/theme-shell";
import { useReducedMotion } from "@/hooks/use-motion";
import { Hero } from "./hero";
import { MobileDock } from "./mobile-dock";
import { Navbar } from "./navbar";
import {
  DEFAULT_LAYOUT,
  DEFAULT_TOC_PLACE,
  DEFAULT_WALLPAPER,
  isLayout,
  isTocPlace,
  isWallpaper,
} from "./options";
import {
  isFireworksSeason,
  isNewYearMusicSeason,
  isNewYearSeason,
} from "./new-year";
import { etherealStyleScript, useEtherealStyle } from "./style-panel";
import { Announcement, CategoryChips, SiteStats } from "./widgets";

const Fireworks = lazy(() =>
  import("./fireworks").then((mod) => ({ default: mod.Fireworks })),
);
const Sakura = lazy(() =>
  import("./sakura").then((mod) => ({ default: mod.Sakura })),
);
const NewYearMusicPlayer = lazy(() =>
  import("./new-year").then((mod) => ({ default: mod.NewYearMusicPlayer })),
);

/** The ticker comes in first; the cards after it, 50ms apart. */
const TICKER_DELAY_MS = 100;
const CARD_DELAY_MS = 150;
const CARD_STEP_MS = 50;
/** How fast the ticker drifts, in pixels a second. */
const TICKER_SPEED = 36;

/**
 * 「Ethereal」: a full-screen hero under a glass navbar, the latest Moments
 * as a ticker under it, then three columns of soft cards — the profile
 * card left of the content, the ways into the Posts right of it with the
 * announcement and the site's numbers — as AloneNanNan's Halo theme of the
 * name lays its pages out. The options set the wallpaper's height, whether
 * the profile card stands left or leads the right column, and which column
 * a Post's table of contents stands in.
 *
 * Below 80rem the body is two columns (the profile card in a row under the
 * content), below 64rem one: the content first, then the ticker and the
 * columns in the order the cards were given. A focused page is one column
 * with no cards. The visitor's own style (style-panel.tsx) overrides the
 * recipe's Post form for the list/grid choice and sets the hue and the
 * card switches on <html> for the stylesheet to read.
 */
function EtherealShell({
  pageKind,
  pageOnScreen,
  options,
  navOptions,
  sidebarCards,
  user,
  isSessionLoading,
  logout,
  children,
  footer,
  floatingActions,
}: ThemeShellProps) {
  const { siteConfig } = useRouteContext({ from: "__root__" });
  // The portal front page brings its own hero; the shell only frames it.
  const isPortal = useLocation({
    select: (location) => location.pathname === "/",
  });
  const wallpaper = isWallpaper(options.wallpaper)
    ? options.wallpaper
    : DEFAULT_WALLPAPER;
  const layout = isLayout(options.layout) ? options.layout : DEFAULT_LAYOUT;
  const tocPlace = isTocPlace(options.toc) ? options.toc : DEFAULT_TOC_PLACE;
  const { style, update, reset } = useEtherealStyle();
  const hostRecipe = useThemeRecipe();
  const recipe = useMemo(
    () => ({ ...hostRecipe, postCard: style.grid ? "tile" : "card" }) as const,
    [hostRecipe, style.grid],
  );

  // The New Year dressing (new-year.tsx), kept year to year: on the
  // home page only, the hue turns vermilion in season and fireworks
  // run 1 Dec – 1 Jan and stop on 2 Jan; the floating China-E player
  // rides every page in the same window (`?newyear=1` previews it). The
  // clock is re-read every half minute so an open page switches itself
  // off at midnight on 2 Jan; set after mount so the server markup
  // never disagrees with the visitor's clock.
  // The clock is re-read every half minute so an open page switches itself
  // off at midnight on 2 Jan; only state changes trigger a re-render instead
  // of re-rendering the whole shell tree every 30 seconds.
  const [season, setSeason] = useState<{
    preview: boolean;
    newYear: boolean;
    fireworks: boolean;
    music: boolean;
  } | null>(null);
  useEffect(() => {
    const readSeason = () => {
      const now = new Date();
      const next = {
        preview:
          new URLSearchParams(window.location.search).get("newyear") === "1",
        newYear: isNewYearSeason(now),
        fireworks: isFireworksSeason(now),
        music: isNewYearMusicSeason(now),
      };
      setSeason((prev) =>
        prev &&
        prev.preview === next.preview &&
        prev.newYear === next.newYear &&
        prev.fireworks === next.fireworks &&
        prev.music === next.music
          ? prev
          : next,
      );
    };
    readSeason();
    const timer = window.setInterval(readSeason, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const preview = season?.preview === true;
  const newYearHome =
    season !== null && (pageKind === "home" || isPortal) && season.newYear;
  const fireworksHome =
    season !== null && (pageKind === "home" || isPortal) && season.fireworks;
  const musicPlayer = season !== null && (preview || season.music);

  // The visitor's hue and card switches, on <html> where the stylesheet
  // reads them; put back when the shell goes.
  useEffect(() => {
    const root = document.documentElement;
    if (newYearHome) {
      root.style.setProperty("--fuwari-hue", "24");
    } else if (style.hue !== null) {
      root.style.setProperty("--fuwari-hue", String(style.hue));
    }
    root.dataset.etherealCards = style.cardBorder ? "bordered" : "flat";
    root.dataset.etherealFollow = style.cardFollow ? "on" : "off";
    return () => {
      root.style.setProperty("--fuwari-hue", String(siteConfig.primaryHue));
      delete root.dataset.etherealCards;
      delete root.dataset.etherealFollow;
    };
  }, [
    newYearHome,
    style.hue,
    style.cardBorder,
    style.cardFollow,
    siteConfig.primaryHue,
  ]);

  const gaugeRef = useRef<HTMLDivElement>(null);
  const firstScreenHeight = useCallback(
    () => gaugeRef.current?.offsetHeight ?? 0,
    [],
  );
  // Going back or forward resizes the banner at once: the router restores
  // the scroll position then, and needs the page at its final height.
  const router = useRouter();
  const [traversing, setTraversing] = useState(false);
  useEffect(
    () =>
      router.history.subscribe(({ action }) =>
        setTraversing(action.type !== "PUSH" && action.type !== "REPLACE"),
      ),
    [router],
  );

  // The columns stand while the page on screen has cards: a focused page
  // has none, and neither does the moment on the way into one.
  const focused = pageOnScreen === "focused" || sidebarCards.length === 0;
  const { identity, feed, leftCards, rightCards } = useMemo(() => {
    const idCards = sidebarCards.filter((card) => card.kind === "identity");
    const feedCards = sidebarCards.filter((card) => card.kind === "feed");
    const indexCards = sidebarCards.filter((card) => card.kind === "index");
    return {
      identity: idCards,
      feed: feedCards,
      leftCards: layout === "three" ? idCards : [],
      rightCards:
        layout === "three" ? indexCards : [...idCards, ...indexCards],
    };
  }, [sidebarCards, layout]);
  const tocInLeft = tocPlace === "left" && layout === "three";
  const tocBox = (
    <div className="ethereal-toc-box">
      <TocSlot className="ethereal-toc-slot" />
    </div>
  );

  return (
    <FirstScreenProvider height={firstScreenHeight}>
      <ScriptOnce>{etherealStyleScript}</ScriptOnce>
      <div
        className="ethereal-shell"
        data-theme-shell="ethereal"
        data-wallpaper={wallpaper}
        data-layout={layout}
        data-toc={tocPlace}
        data-home={pageKind === "home"}
        data-new-year={newYearHome || undefined}
        data-focused={pageKind === "focused" || undefined}
        data-portal={isPortal || undefined}
        data-instant={traversing}
      >
        <Navbar
          navOptions={navOptions}
          user={user}
          isLoading={isSessionLoading}
          logout={logout}
          style={style}
          siteHue={siteConfig.primaryHue}
          onStyleChange={update}
          onStyleReset={reset}
        />

        <Hero
          gaugeRef={gaugeRef}
          home={pageKind === "home"}
          wallpaper={wallpaper}
        />

        <ThemeRecipeProvider recipe={recipe}>
          <div className="ethereal-body" data-shell-region="body">
            <div className="ethereal-grid">
              {focused ? null : (
                <>
                  {feed.length > 0 ? (
                    <aside
                      className="ethereal-ticker"
                      data-shell-region="sidebar"
                    >
                      {feed.map((card) => (
                        <TickerSlot key={card.id}>{card.content}</TickerSlot>
                      ))}
                    </aside>
                  ) : null}

                  {leftCards.length > 0 || tocInLeft ? (
                    <aside
                      className="ethereal-column ethereal-left"
                      data-shell-region="sidebar"
                    >
                      <CardSlots cards={leftCards} />
                      {tocInLeft ? tocBox : null}
                    </aside>
                  ) : null}
                </>
              )}

              <main className="ethereal-main" data-shell-region="main">
                {pageOnScreen === "home" ? <CategoryChips /> : null}
                {children}
              </main>

              {focused ? null : (
                <aside
                  className="ethereal-column ethereal-right"
                  data-shell-region="sidebar"
                >
                  {tocInLeft ? null : tocBox}
                  <Announcement
                    navOptions={navOptions}
                    profileShown={identity.length > 0}
                  />
                  <SiteStats />
                  <CardSlots cards={rightCards} />
                </aside>
              )}
            </div>

            <div
              className="ethereal-footer fuwari-onload-animation"
              style={{ animationDelay: "250ms" }}
              data-shell-region="footer"
            >
              {footer}
            </div>
          </div>
        </ThemeRecipeProvider>

        {floatingActions}
        <MobileDock />
        {style.sakura ? (
          <Suspense fallback={null}>
            <Sakura />
          </Suspense>
        ) : null}
        {musicPlayer ? (
          <Suspense fallback={null}>
            <NewYearMusicPlayer preview={preview} />
          </Suspense>
        ) : null}
        {fireworksHome || (preview && (pageKind === "home" || isPortal)) ? (
          <Suspense fallback={null}>
            <Fireworks />
          </Suspense>
        ) : null}
      </div>
    </FirstScreenProvider>
  );
}

/**
 * The cards of one column, in the given order; every card a slot of its
 * own, which the stylesheet makes a `card` container.
 */
function CardSlots({ cards }: { cards: Array<SidebarCard> }) {
  return (
    <>
      {cards.map((card, position) => (
        <div
          key={card.id}
          className="ethereal-card fuwari-onload-animation"
          data-kind={card.kind}
          style={{
            animationDelay: `${CARD_DELAY_MS + position * CARD_STEP_MS}ms`,
          }}
        >
          {card.content}
        </div>
      ))}
    </>
  );
}

/**
 * The feed card's slot in the ticker strip: the card's entries drift
 * sideways and back, pausing while the pointer rests on them or the
 * keyboard is in them. The row scrolls by hand too; a reader who asked
 * for less motion gets it still.
 */
function TickerSlot({ children }: { children: ReactNode }) {
  const slotRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const slot = slotRef.current;
    if (!slot || reducedMotion) return;
    const row = slot.querySelector<HTMLElement>(
      ".fuwari-card-widget > div:last-of-type",
    );
    if (!row) return;
    let frame = 0;
    let previous = performance.now();
    let direction = 1;
    let paused = false;
    let inView = true;
    let visible = !document.hidden;
    const isActive = () => !paused && inView && visible;
    const startLoop = () => {
      if (frame || !isActive()) return;
      previous = performance.now();
      frame = requestAnimationFrame(drift);
    };
    const stopLoop = () => {
      if (!frame) return;
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const pause = () => {
      paused = true;
      stopLoop();
    };
    const resume = () => {
      paused = false;
      startLoop();
    };
    const drift = (now: number) => {
      frame = 0;
      if (!isActive()) return;
      const delta = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      const room = row.scrollWidth - row.clientWidth;
      if (room > 0) {
        row.scrollLeft += direction * TICKER_SPEED * delta;
        if (row.scrollLeft >= room) direction = -1;
        if (row.scrollLeft <= 0) direction = 1;
        frame = requestAnimationFrame(drift);
      }
    };
    const onVisibility = () => {
      visible = !document.hidden;
      if (visible) startLoop();
      else stopLoop();
    };
    const observer =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver((entries) => {
            inView = entries.some((entry) => entry.isIntersecting);
            if (inView) startLoop();
            else stopLoop();
          })
        : null;
    observer?.observe(slot);
    document.addEventListener("visibilitychange", onVisibility);
    startLoop();
    row.addEventListener("pointerenter", pause);
    row.addEventListener("pointerleave", resume);
    // A finger dragging the row by hand must not fight the drift: the
    // drift stands down from the press until the hand lets go.
    row.addEventListener("pointerdown", pause);
    row.addEventListener("pointerup", resume);
    row.addEventListener("pointercancel", resume);
    row.addEventListener("focusin", pause);
    row.addEventListener("focusout", resume);
    return () => {
      stopLoop();
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      row.removeEventListener("pointerenter", pause);
      row.removeEventListener("pointerleave", resume);
      row.removeEventListener("pointerdown", pause);
      row.removeEventListener("pointerup", resume);
      row.removeEventListener("pointercancel", resume);
      row.removeEventListener("focusin", pause);
      row.removeEventListener("focusout", resume);
    };
  }, [reducedMotion]);

  return (
    <div
      ref={slotRef}
      className="ethereal-card fuwari-onload-animation"
      data-kind="feed"
      style={{ animationDelay: `${TICKER_DELAY_MS}ms` }}
    >
      {children}
    </div>
  );
}

export const etherealShell: ThemeShell = {
  id: "ethereal",
  Shell: EtherealShell,
  identityInFirstScreen: [],
  taglineOn: ["home"],
};
