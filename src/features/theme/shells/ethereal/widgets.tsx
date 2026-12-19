import { Link, useRouteContext } from "@tanstack/react-router";
import { Eye, FileText, Type } from "lucide-react";
import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import type { NavOption } from "@/components/layout/layout-props";
import { flattenNavOptions } from "@/components/layout/nav-options";
import { PublicNavLink } from "@/components/layout/public-nav-link";
import { orpcClient } from "@/lib/orpc";
import { getLocale } from "@/paraglide/runtime";
import { m } from "@/paraglide/messages";

/**
 * The widgets Ethereal adds around the Sidebar Cards: an announcement
 * and the site's numbers. They read
 * the public API from the browser, so the Shell itself stays presentational
 * (and renderable without a query client); each answer is kept for the
 * visit, and a failed read leaves the widget out rather than an error.
 */

/** Pages of fifty Posts the statistics read at most. */
const STATS_MAX_PAGES = 10;
/** Words a minute of reading stands for, as the Post page counts them. */
const WORDS_PER_MINUTE = 300;

/**
 * The announcement: the site's description under its own title, with a way
 * to the about page where the navigation has one, else to the friend
 * links. Nothing when the site has no description, and nothing while the
 * profile card stands on the page: it already carries the same
 * description, and the two side by side read as a repeat.
 */
export function Announcement({
  navOptions,
  profileShown,
}: {
  navOptions: Array<NavOption>;
  profileShown: boolean;
}) {
  const { siteConfig } = useRouteContext({ from: "__root__" });
  if (!siteConfig.description || profileShown) return null;
  const about = flattenNavOptions(navOptions).find(
    (option) => option.href === "/about",
  );
  return (
    <section className="ethereal-widget fuwari-card-base fuwari-card-widget fuwari-onload-animation">
      <h2 className="ethereal-widget-title">
        {m.theme_ethereal_announcement()}
      </h2>
      <p className="text-[0.9375rem] leading-relaxed fuwari-text-75">
        {siteConfig.description}
      </p>
      {about ? (
        <PublicNavLink option={about} className="ethereal-chip mt-3" />
      ) : (
        <Link to="/friend-links" className="ethereal-chip mt-3">
          {m.friend_links_title()}
        </Link>
      )}
    </section>
  );
}

interface SiteStatsData {
  posts: number;
  words: number;
  views: number | null;
}

/** Every published Post's reading time and views, page by page. */
async function fetchSiteStats(): Promise<SiteStatsData> {
  let cursor: number | undefined;
  let posts = 0;
  let minutes = 0;
  let views = 0;
  let hasViews = false;
  for (let page = 0; page < STATS_MAX_PAGES; page++) {
    const result = await orpcClient.posts.list({ cursor, limit: 50 });
    for (const post of result.items) {
      posts += 1;
      minutes += post.readTimeInMinutes;
      if (post.viewCount !== undefined) {
        views += post.viewCount;
        hasViews = true;
      }
    }
    if (result.nextCursor === null || result.nextCursor === undefined) break;
    cursor = result.nextCursor;
  }
  return {
    posts,
    words: minutes * WORDS_PER_MINUTE,
    views: hasViews ? views : null,
  };
}

let statsPromise: Promise<SiteStatsData> | null = null;

function loadSiteStats(): Promise<SiteStatsData> {
  statsPromise ??= fetchSiteStats().catch((error: unknown) => {
    statsPromise = null;
    throw error;
  });
  return statsPromise;
}

/** The site's numbers: Posts, words, and views where they are counted. */
export function SiteStats() {
  const [data, setData] = useState<SiteStatsData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    loadSiteStats()
      .then((loaded) => {
        if (live) setData(loaded);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, []);

  if (failed) return null;
  // The card's place is held while the numbers are counted, so the
  // column under it does not jump when they land.
  if (!data) {
    return (
      <section
        className="ethereal-widget fuwari-card-base fuwari-card-widget"
        aria-hidden="true"
      >
        <h2 className="ethereal-widget-title">{m.theme_ethereal_stats()}</h2>
        {[0, 1, 2].map((row) => (
          <div key={row} className="ethereal-stats-row">
            <Skeleton className="h-[1.0625rem] w-[1.0625rem] rounded" />
            <Skeleton className="h-[1.375rem] w-16" />
            <Skeleton className="ml-auto h-[1.375rem] w-10" />
          </div>
        ))}
      </section>
    );
  }
  const format = new Intl.NumberFormat(getLocale(), {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  return (
    <section className="ethereal-widget fuwari-card-base fuwari-card-widget fuwari-onload-animation">
      <h2 className="ethereal-widget-title">{m.theme_ethereal_stats()}</h2>
      <div className="ethereal-stats-row">
        <FileText size={17} aria-hidden="true" />
        <span>{m.theme_ethereal_stats_posts()}</span>
        <span className="ethereal-stats-value">
          {format.format(data.posts)}
        </span>
      </div>
      <div className="ethereal-stats-row">
        <Type size={17} aria-hidden="true" />
        <span>{m.theme_ethereal_stats_words()}</span>
        <span className="ethereal-stats-value">
          {format.format(data.words)}
        </span>
      </div>
      {data.views !== null ? (
        <div className="ethereal-stats-row">
          <Eye size={17} aria-hidden="true" />
          <span>{m.theme_ethereal_stats_views()}</span>
          <span className="ethereal-stats-value">
            {format.format(data.views)}
          </span>
        </div>
      ) : null}
    </section>
  );
}
