import { Link, useLocation } from "@tanstack/react-router";
import {
  CircleUserRound,
  House,
  LayoutGrid,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { m } from "@/paraglide/messages";

/**
 * The phone dock: 首页 / 分类 / 动态 / 我的 on a liquid-glass tab bar
 * (QyinGlass tabs). The pill slides between items and follows a drag
 * across the dock; releasing on an item follows its link. The stylesheet
 * shows the dock below 64rem only.
 */

interface DockItem {
  to: string;
  label: () => string;
  icon: LucideIcon;
  /** The paths this item stands for, beyond its own. */
  standsFor: (pathname: string) => boolean;
}

const ITEMS: DockItem[] = [
  {
    to: "/",
    label: () => m.nav_dock_home(),
    icon: House,
    standsFor: (pathname) => pathname === "/",
  },
  {
    to: "/blog",
    label: () => m.nav_blog(),
    icon: LayoutGrid,
    standsFor: (pathname) =>
      pathname === "/blog" ||
      pathname === "/posts" ||
      pathname.startsWith("/post/"),
  },
  {
    to: "/moments",
    label: () => m.moments_title(),
    icon: Sparkles,
    standsFor: (pathname) =>
      pathname === "/moments" || pathname.startsWith("/moments/"),
  },
  {
    to: "/profile",
    label: () => m.nav_dock_mine(),
    icon: CircleUserRound,
    standsFor: (pathname) =>
      pathname === "/profile" ||
      pathname === "/login" ||
      pathname === "/register" ||
      pathname === "/submit-friend-link",
  },
];

export function MobileDock() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const dockRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const query = window.matchMedia("(width < 64rem)");
    let cancelled = false;
    let handle: { destroy: () => void } | undefined;
    const sync = () => {
      if (!query.matches) {
        handle?.destroy();
        handle = undefined;
        return;
      }
      if (handle) return;
      void (async () => {
        await import("@/lib/liquid-glass/core.js");
        await import("@/lib/liquid-glass/tabs.js");
        if (cancelled || !query.matches || !dockRef.current) return;
        const glass = window.QyinGlass as
          | {
              tabs?: (
                el: Element,
                options?: Record<string, unknown>,
              ) => { destroy: () => void };
            }
          | undefined;
        handle = glass?.tabs?.(dockRef.current, {
          keyboard: true,
          accent: "var(--theme-accent)",
        });
      })();
    };
    sync();
    query.addEventListener("change", sync);
    return () => {
      cancelled = true;
      query.removeEventListener("change", sync);
      handle?.destroy();
    };
  }, []);

  return (
    <nav
      ref={dockRef}
      className="ethereal-dock"
      aria-label={m.nav_dock_label()}
    >
      {ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.to}
            to={item.to}
            data-qg-tab
            className="ethereal-dock-item"
            aria-current={item.standsFor(pathname) ? "page" : undefined}
          >
            <Icon size={20} strokeWidth={1.75} aria-hidden />
            <span>{item.label()}</span>
          </Link>
        );
      })}
    </nav>
  );
}
