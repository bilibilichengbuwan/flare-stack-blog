import { ScriptOnce, useRouter, useRouteContext } from "@tanstack/react-router";
import {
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
import { Fireworks } from "./fireworks";
import { isNewYearSeason } from "./new-year";
import { Sakura } from "./sakura";
import { etherealStyleScript, useEtherealStyle } from "./style-panel";
import { Announcement, SiteStats } from "./widgets";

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

  // The New Year season (new-year.tsx): on the home page only, the hue
  // turns vermilion and fireworks go up, until 15 Jan 2027. Set after
  // mount so the server markup never disagrees with the visitor's
  // clock; every other page keeps the visitor's own hue.
  const [season, setSeason] = useState(false);
  useEffect(() => {
    setSeason(isNewYearSeason(new Date()));
  }, []);
  const newYearHome = season && pageKind === "home";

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
  const identity = sidebarCards.filter((card) => card.kind === "identity");
  const feed = sidebarCards.filter((card) => card.kind === "feed");
  const index = sidebarCards.filter((card) => card.kind === "index");
  const leftCards = layout === "three" ? identity : [];
  const rightCards = layout === "three" ? index : [...identity, ...index];
  const tocInLeft = tocPlace === "left" && layout === "three";
  const tocBox = (
    <div className="ethereal-toc-box">
      <TocSlot className="ethereal-toc-slot" />
    </div>
  );

  // The home page is the hand-made personal home, not the blog UI: no
  // hero banner, no columns of cards — the glass navbar, the page
  // itself, the footer and the dock. The blog interface (list, posts,
  // moments) keeps the full Ethereal shell below. The New Year red
  // ground and fireworks live on this branch only.
  if (pageKind === "home") {
    return (
      <FirstScreenProvider height={firstScreenHeight}>
        <ScriptOnce>{etherealStyleScript}</ScriptOnce>
        <div
          className="ethereal-shell"
          data-theme-shell="ethereal"
          data-wallpaper={wallpaper}
          data-layout={layout}
          data-toc={tocPlace}
          data-home="true"
          data-new-year={newYearHome || undefined}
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
          <div
            className="ethereal-body ethereal-body-home"
            data-shell-region="body"
          >
            <main data-shell-region="main">{children}</main>
            <div
              className="ethereal-footer fuwari-onload-animation"
              style={{ animationDelay: "250ms" }}
              data-shell-region="footer"
            >
              {footer}
            </div>
          </div>
          {floatingActions}
          <MobileDock />
          {newYearHome ? <Fireworks /> : null}
        </div>
      </FirstScreenProvider>
    );
  }

  return (
    <FirstScreenProvider height={firstScreenHeight}>
      <ScriptOnce>{etherealStyleScript}</ScriptOnce>
      <div
        className="ethereal-shell"
        data-theme-shell="ethereal"
        data-wallpaper={wallpaper}
        data-layout={layout}
        data-toc={tocPlace}
        data-home="false"
        data-focused={pageKind === "focused" || undefined}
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
          home={false}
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
        {style.sakura ? <Sakura /> : null}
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
    const pause = () => {
      paused = true;
    };
    const resume = () => {
      paused = false;
      previous = performance.now();
    };
    const drift = (now: number) => {
      const delta = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      const room = row.scrollWidth - row.clientWidth;
      if (!paused && room > 0) {
        row.scrollLeft += direction * TICKER_SPEED * delta;
        if (row.scrollLeft >= room) direction = -1;
        if (row.scrollLeft <= 0) direction = 1;
      }
      frame = requestAnimationFrame(drift);
    };
    frame = requestAnimationFrame(drift);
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
      cancelAnimationFrame(frame);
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
