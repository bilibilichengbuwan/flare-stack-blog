import { useQuery } from "@tanstack/react-query";
import {
  createFileRoute,
  Outlet,
  useLocation,
  useNavigate,
  useRouteContext,
} from "@tanstack/react-router";
import { useCallback, useEffect, useMemo } from "react";
import type { NavOption } from "@/components/layout/layout-props";
import { customNavOptions } from "@/components/layout/nav-options";
import { LazyToaster } from "@/components/layout/lazy-toaster";
import { AdSlot } from "@/features/ads/components/ad-slot";
import { NameGate } from "@/features/auth/components/name-gate";
import { categoriesQueryOptions } from "@/features/categories/queries";
import { useLogout } from "@/features/auth/hooks/use-logout";
import { useSession } from "@/features/auth/hooks/use-session";
import { CACHE_CONTROL } from "@/lib/constants";
import { clientEnv } from "@/lib/env/client.env";
import { useIsAdmin } from "@/features/moments/hooks/use-is-admin";
import { momentsExistQuery } from "@/features/moments/queries";
import { tagsQueryOptions } from "@/features/tags/queries";
import { PublicShell } from "@/features/theme/components/public-shell";
import { ThemePreviewBar } from "@/features/theme/components/theme-preview-bar";
import { activeTheme } from "@/features/theme/theme-preview";
import { useThemePreviewMessages } from "@/features/theme/utils/theme-preview-live";
import {
  carryThemePreview,
  isThemePreviewEmbedded,
  searchHasThemePreview,
  withoutThemePreview,
} from "@/features/theme/utils/theme-preview-params";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public")({
  component: PublicLayout,
  // While previewing, in-site navigation keeps the preview; a reload sends
  // the parameters to the server, which renders it again.
  search: {
    middlewares: [
      ({ search, next }) =>
        carryThemePreview(search, next(search) as Record<string, unknown>),
    ],
  },
  // The navigation shows the Moments entry only once a Moment exists, so the
  // answer is in the server-rendered page. A failed lookup only leaves the
  // entry out.
  //
  // So are the categories and the tags, which the sidebar cards show on
  // every page that has cards: a card is there from the first paint, and a
  // site without any never shows one. Left to load while the page streams,
  // a placeholder stood in for each and gave way, and on a site without
  // categories or tags what followed it jumped. A failed lookup leaves the
  // card to ask again by itself.
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.prefetchQuery(momentsExistQuery),
      context.queryClient.prefetchQuery(categoriesQueryOptions),
      context.queryClient.prefetchQuery(tagsQueryOptions),
    ]);
  },
  headers: () => {
    return CACHE_CONTROL.html;
  },
  head: ({ match }) => {
    const env = clientEnv();
    // Only the selected Theme's stylesheet, so a visitor never downloads the
    // others; in the server-rendered head, so the first paint has it.
    const { theme } = activeTheme(
      match.context.siteConfig,
      match.context.themePreview,
    );
    return {
      links: [{ rel: "stylesheet", href: theme.stylesheet }],
      scripts: env.VITE_UMAMI_WEBSITE_ID
        ? [
            {
              src: "/stats.js",
              defer: true,
              "data-website-id": env.VITE_UMAMI_WEBSITE_ID,
            },
          ]
        : [],
    };
  },
});

function PublicLayout() {
  const navigate = useNavigate();
  const { siteConfig, themePreview } = useRouteContext({ from: "__root__" });
  const { theme, options } = useMemo(
    () => activeTheme(siteConfig, themePreview),
    [siteConfig, themePreview],
  );
  // An embedding Admin page moves the banner focus and the hue in place.
  useThemePreviewMessages(Boolean(themePreview));
  const hasPreviewParams = useLocation({
    select: (location) => searchHasThemePreview(location.search),
  });
  // Inside an Admin page's preview panel the bar is redundant, and its link
  // would take the frame out of the preview.
  const embedded = useLocation({
    select: (location) => isThemePreviewEmbedded(location.search),
  });
  // One restrained footer ad, only on the home and post-list pages.
  const showFooterAd = useLocation({
    select: (location) =>
      location.pathname === "/blog" || location.pathname === "/posts",
  });
  const exitPreview = useCallback(
    () =>
      void navigate({
        to: ".",
        search: (previous: Record<string, unknown>) =>
          withoutThemePreview(previous),
        replace: true,
      }),
    [navigate],
  );
  const { data: session, isPending: isSessionPending } = useSession();
  const { logout } = useLogout();
  const isAdmin = useIsAdmin();
  const { data: moments } = useQuery(momentsExistQuery);
  // The Admin always has the entry, to post the first Moment.
  const showMoments = moments?.exists === true || isAdmin;

  const navOptions: Array<NavOption> = useMemo(
    () => [
      { id: "home", label: m.nav_home(), href: "/", external: false },
      { id: "blog", label: m.nav_blog(), href: "/blog", external: false },
      ...(showMoments
        ? [
            {
              id: "moments",
              label: m.moments_title(),
              href: "/moments",
              external: false,
            },
          ]
        : []),
      {
        id: "ai",
        label: m.nav_ai(),
        children: [
          {
            id: "ai-chat",
            label: m.nav_ai_chat(),
            href: "/ai",
            external: false,
          },
          {
            id: "ai-draw",
            label: m.nav_ai_draw(),
            href: "/draw",
            external: false,
          },
        ],
      },
      {
        id: "pricing",
        label: m.nav_pricing(),
        href: "/pricing",
        external: false,
      },
      {
        id: "hosting",
        label: m.nav_hosting(),
        href: "/hosting",
        external: false,
      },
      {
        id: "ssl",
        label: m.nav_ssl(),
        href: "/ssl",
        external: false,
      },
      {
        id: "ui-skill",
        label: m.nav_ui_skill(),
        href: "/chengbuwan-ui",
        external: false,
      },
      {
        id: "games",
        label: m.nav_games(),
        href: "/games",
        external: false,
      },
      {
        id: "tools",
        label: m.nav_tools(),
        href: "/tools",
        external: false,
      },
      // The built-in shop, as a group under Free Hosting in the sidebar
      // menu (like the custom 项目集 group): the shop itself and the
      // reader's order lookup.
      {
        id: "shop",
        label: m.nav_shop(),
        children: [
          {
            id: "shop-home",
            label: m.nav_shop(),
            href: "/shop",
            external: false,
          },
          {
            id: "shop-orders",
            label: m.nav_shop_orders(),
            href: "/shop/orders",
            external: false,
          },
        ],
      },
      {
        id: "friend-links",
        label: m.nav_friend_links(),
        href: "/friend-links",
        external: false,
      },
      ...customNavOptions(siteConfig.navLinks),
    ],
    [showMoments, siteConfig.navLinks],
  );

  // Someone who may not preview keeps the plain address, so the parameters
  // do not follow them around the site.
  useEffect(() => {
    if (hasPreviewParams && !themePreview) exitPreview();
  }, [hasPreviewParams, themePreview, exitPreview]);

  // Global shortcut: Cmd/Ctrl + K to navigate to search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const isToggle = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k";
      if (isToggle) {
        e.preventDefault();
        void navigate({ to: "/search" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);

  return (
    <>
      <PublicShell
        theme={theme}
        options={options}
        navOptions={navOptions}
        user={session?.user}
        isSessionLoading={isSessionPending}
        logout={logout}
      >
        <Outlet />
        {showFooterAd ? <AdSlot slot="footer" /> : null}
      </PublicShell>
      {themePreview && !embedded ? (
        <ThemePreviewBar themeName={theme.name()} onExit={exitPreview} />
      ) : null}
      <NameGate user={session?.user} logout={logout} />
      <LazyToaster />
    </>
  );
}
