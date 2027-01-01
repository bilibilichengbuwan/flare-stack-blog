import { Link, useLocation, useRouteContext } from "@tanstack/react-router";
import {
  Home,
  LogOut,
  Palette,
  PanelLeft,
  Search,
  Settings,
  UserIcon,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ColourSchemeToggle } from "@/components/common/colour-scheme-toggle";
import { LanguageSwitcher } from "@/components/layout/language-switcher";
import type { NavOption, UserInfo } from "@/components/layout/layout-props";
import { MobileMenu } from "@/components/layout/mobile-menu";
import { NavGroupMenu } from "@/components/layout/nav-group-menu";
import { isNavGroup } from "@/components/layout/nav-options";
import { PublicNavLink } from "@/components/layout/public-nav-link";
import { useMenuPanel } from "@/components/layout/use-menu-panel";
import { IconButton, iconButtonClass } from "@/components/ui/icon-button";
import { Skeleton } from "@/components/ui/skeleton";
import { resolveBrandMarkImage } from "@/features/config/utils/brand-mark";
import {
  getPublicImageSrc,
  PUBLIC_IMAGE_WIDTH,
} from "@/features/media/utils/media.utils";
import { m } from "@/paraglide/messages";
import { type EtherealStyle } from "./style-panel";

const StylePanel = lazy(() =>
  import("./style-panel").then((mod) => ({ default: mod.StylePanel })),
);

const BRAND_MARK_SIZE = 28;
const PANEL_ID = "ethereal-navigation-panel";
const STYLE_PANEL_ID = "ethereal-style-panel";
/** The bar thickens once the page has scrolled this far. */
const SCROLLED_PX = 24;

/** The mark before the title: the built-in icon unless the Site Config picks another. */
function BrandMark() {
  const { siteConfig } = useRouteContext({ from: "__root__" });
  if (siteConfig.brandMark === "none") return null;
  const image = resolveBrandMarkImage(siteConfig.brandMark, siteConfig);
  if (!image) {
    return (
      <span className="ethereal-brand-mark" data-mark="default">
        <Home size={16} strokeWidth={2} />
      </span>
    );
  }
  return (
    <img
      src={
        image.kind === "avatar"
          ? getPublicImageSrc(image.src, PUBLIC_IMAGE_WIDTH.avatar)
          : getPublicImageSrc(image.src, PUBLIC_IMAGE_WIDTH.thumbnail)
      }
      alt=""
      width={BRAND_MARK_SIZE}
      height={BRAND_MARK_SIZE}
      decoding="async"
      className="ethereal-brand-mark"
      data-mark={image.kind}
    />
  );
}

/**
 * One glass bar floating over the banner and the page: the brand, the
 * navigation as pills, then search, the style panel, the Colour Scheme
 * and language switches and the account. Below 80rem the navigation and
 * the switches move into the compact menu the burger opens.
 */
export function Navbar({
  navOptions,
  user,
  isLoading,
  logout,
  style,
  siteHue,
  onStyleChange,
  onStyleReset,
}: {
  navOptions: Array<NavOption>;
  user?: UserInfo;
  isLoading?: boolean;
  logout: () => Promise<void>;
  style: EtherealStyle;
  siteHue: number;
  onStyleChange: (patch: Partial<EtherealStyle>) => void;
  onStyleReset: () => void;
}) {
  const { siteConfig } = useRouteContext({ from: "__root__" });
  const pathname = useLocation({ select: (location) => location.pathname });
  const [scrolled, setScrolled] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const styleTriggerRef = useRef<HTMLButtonElement>(null);
  const stylePanelRef = useRef<HTMLDivElement>(null);
  const {
    open,
    mobile,
    present,
    toggle,
    close,
    openPanel,
    clickGuarded,
    panelProps,
  } = useMenuPanel(pathname);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > SCROLLED_PX);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setStyleOpen(false);
  }, [pathname]);
  // Swipe to open (owner request 2026-12-31, dock retired): browser
  // horizontal swipe navigation is disabled site-wide in styles.css
  // (overscroll-behavior-x + touch-action pan-y), and this handler
  // claims the swipe during touchmove with preventDefault, so Via's
  // back gesture gets as little chance as the page can give it.
  // Start in the left half, swipe right past 50px, horizontally
  // dominant. Starts inside horizontal scrollers or editable fields
  // never count; a leftward swipe closes the drawer while open.
  useEffect(() => {
    let startX = 0;
    let startY = 0;
    let startAt = 0;
    let tracking = false;
    const blockedStart = (target: EventTarget | null) => {
      let node = target instanceof Element ? target : null;
      while (node && node !== document.body) {
        if (
          node instanceof HTMLInputElement ||
          node instanceof HTMLTextAreaElement ||
          node instanceof HTMLSelectElement ||
          (node as HTMLElement).isContentEditable
        ) {
          return true;
        }
        const overflowX = getComputedStyle(node).overflowX;
        if (
          (overflowX === "auto" || overflowX === "scroll") &&
          node.scrollWidth > node.clientWidth
        ) {
          return true;
        }
        node = node.parentElement;
      }
      return false;
    };
    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch || window.innerWidth >= 1280 || event.touches.length > 1) {
        tracking = false;
        return;
      }
      startX = touch.clientX;
      startY = touch.clientY;
      startAt = performance.now();
      tracking =
        open && mobile
          ? true
          : startX <= window.innerWidth * 0.5 && !blockedStart(event.target);
    };
    const onMove = (event: TouchEvent) => {
      if (!tracking) return;
      const touch = event.touches[0];
      if (!touch || performance.now() - startAt > 800) return;
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      // Claim horizontal-dominant movement early so the browser does
      // not turn it into back/forward navigation mid-swipe.
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        event.preventDefault();
      }
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      tracking = false;
      if (dx > 0 && !(open && mobile)) {
        setStyleOpen(false);
        openPanel(true);
      } else if (dx < 0 && open && mobile) {
        close();
      }
    };
    const onEnd = () => {
      tracking = false;
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, [open, mobile, openPanel, close]);

  // The style panel closes on a press beside it and on Escape, which gives
  // focus back to its button.
  useEffect(() => {
    if (!styleOpen) return;
    const pointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        !stylePanelRef.current?.contains(target) &&
        !styleTriggerRef.current?.contains(target)
      ) {
        setStyleOpen(false);
      }
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setStyleOpen(false);
      styleTriggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", pointer);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", pointer);
      document.removeEventListener("keydown", key);
    };
  }, [styleOpen]);

  return (
    <header
      className="ethereal-nav"
      data-scrolled={scrolled}
      data-brand={siteConfig.brandMark}
    >
      <div className="ethereal-bar">
        {/* Compact widths: the sidebar trigger sits at the bar's left
            edge, as the reference portal draws it; the brand follows. */}
        <IconButton
          size="lg"
          className="ethereal-tool ethereal-menu-trigger"
          label={open && mobile ? m.common_close() : m.common_open_menu()}
          aria-expanded={open && mobile}
          aria-controls={PANEL_ID}
          onClick={(event) => {
            setStyleOpen(false);
            toggle(event.currentTarget, true);
          }}
        >
          <PanelLeft size={19} strokeWidth={1.75} />
        </IconButton>
        <Link to="/" className="ethereal-brand" title={siteConfig.title}>
          <BrandMark />
          <span>{siteConfig.title}</span>
        </Link>

        <nav className="ethereal-links" aria-label={m.nav_main_label()}>
          {navOptions.map((option) =>
            isNavGroup(option) ? (
              <NavGroupMenu
                key={option.id}
                group={option}
                navOptions={navOptions}
                placement="bottom"
                className="ethereal-link ethereal-group"
                activeClassName="ethereal-link-active"
              />
            ) : (
              <PublicNavLink
                key={option.id}
                option={option}
                className="ethereal-link"
                activeClassName="ethereal-link-active"
              />
            ),
          )}
        </nav>

        <div className="ethereal-tools">
          <Link
            to="/search"
            className={iconButtonClass({
              size: "lg",
              className: "ethereal-tool",
            })}
            aria-label={m.nav_search()}
            title={m.nav_search()}
          >
            <Search size={18} strokeWidth={1.75} />
          </Link>
          <IconButton
            ref={styleTriggerRef}
            size="lg"
            className="ethereal-tool"
            label={m.theme_ethereal_style_panel()}
            aria-expanded={styleOpen}
            aria-controls={STYLE_PANEL_ID}
            onClick={() => {
              // One panel at a time: opening the style panel puts the
              // menu away, so the two never overlap under the bar.
              if (!styleOpen) close();
              setStyleOpen((openNow) => !openNow);
            }}
          >
            <Palette size={18} strokeWidth={1.75} />
          </IconButton>
          <div className="ethereal-desktop-tools">
            <ColourSchemeToggle className="ethereal-tool" />
            <LanguageSwitcher className="ethereal-tool" />
            <IconButton
              size="lg"
              className="ethereal-tool ethereal-account"
              label={user ? m.profile_title() : m.nav_login_register()}
              aria-expanded={open && !mobile}
              aria-controls={PANEL_ID}
              onClick={(event) => {
                setStyleOpen(false);
                toggle(event.currentTarget, false);
              }}
            >
              {isLoading ? (
                <Skeleton className="ethereal-account-skeleton" />
              ) : user?.image ? (
                <img src={user.image} alt="" />
              ) : (
                <UserIcon size={18} strokeWidth={1.75} />
              )}
            </IconButton>
          </div>
        </div>

        {styleOpen ? (
          <div ref={stylePanelRef} id={STYLE_PANEL_ID}>
            <Suspense fallback={null}>
              <StylePanel
                style={style}
                siteHue={siteHue}
                onChange={onStyleChange}
                onReset={onStyleReset}
              />
            </Suspense>
          </div>
        ) : null}
      </div>

      {/* Panel lives outside the bar: the bar's backdrop-filter would
          otherwise become the containing block for the fixed drawer,
          pinning it to the bar instead of the viewport's left edge. */}
      {present && mobile ? (
        <div
          className="ethereal-drawer-scrim"
          data-state={open ? "open" : "closing"}
          aria-hidden="true"
          onClick={() => {
            if (!clickGuarded()) close();
          }}
        />
      ) : null}
      {present ? (
        <div
          {...panelProps}
          id={PANEL_ID}
          className="ethereal-panel fuwari-popover-motion"
        >
          {mobile ? (
            <>
              <div className="ethereal-drawer-head">
                <Link
                  to="/"
                  className="ethereal-drawer-logo"
                  title={siteConfig.title}
                  onClick={close}
                >
                  <BrandMark />
                </Link>
                <Link
                  to="/search"
                  className="ethereal-drawer-search"
                  onClick={close}
                >
                  <Search size={17} strokeWidth={1.75} />
                  <span>{m.nav_search()}</span>
                </Link>
                <button
                  type="button"
                  className="ethereal-drawer-close"
                  aria-label={m.common_close()}
                  onClick={close}
                >
                  <X size={19} strokeWidth={1.75} />
                </button>
              </div>
              <div className="ethereal-drawer-scroll">
                <MobileMenu
                  navOptions={navOptions}
                  user={user}
                  isLoading={isLoading}
                  logout={logout}
                  mobile={mobile}
                  onClose={close}
                  hideAccount
                />
              </div>
              <div className="ethereal-drawer-account">
                {isLoading ? (
                  <Skeleton className="h-10 w-full" />
                ) : user ? (
                  <>
                    <Link
                      to="/profile"
                      className="ethereal-drawer-identity"
                      onClick={close}
                    >
                      {user.image ? (
                        <img src={user.image} alt="" />
                      ) : (
                        <span className="ethereal-drawer-avatar">
                          <UserIcon size={18} strokeWidth={1.75} />
                        </span>
                      )}
                      <span className="ethereal-drawer-who">
                        <span>{user.name}</span>
                        {user.email ? <small>{user.email}</small> : null}
                      </span>
                    </Link>
                    {user.role === "admin" ? (
                      <Link
                        to="/admin"
                        className="ethereal-drawer-action"
                        aria-label={m.profile_admin_dashboard_fuwari()}
                        title={m.profile_admin_dashboard_fuwari()}
                        onClick={close}
                      >
                        <Settings size={18} strokeWidth={1.75} />
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      className="ethereal-drawer-action"
                      aria-label={m.profile_logout_fuwari()}
                      title={m.profile_logout_fuwari()}
                      disabled={loggingOut}
                      onClick={async () => {
                        setLoggingOut(true);
                        try {
                          await logout();
                          close();
                        } finally {
                          setLoggingOut(false);
                        }
                      }}
                    >
                      <LogOut size={18} strokeWidth={1.75} />
                    </button>
                  </>
                ) : (
                  <Link
                    to="/login"
                    className="ethereal-drawer-login"
                    onClick={close}
                  >
                    <UserIcon size={18} strokeWidth={1.75} />
                    {m.nav_login_register()}
                  </Link>
                )}
              </div>
            </>
          ) : (
            <MobileMenu
              navOptions={navOptions}
              user={user}
              isLoading={isLoading}
              logout={logout}
              mobile={mobile}
              onClose={close}
            />
          )}
        </div>
      ) : null}
    </header>
  );
}
