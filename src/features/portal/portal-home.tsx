import { Link } from "@tanstack/react-router";
import {
  Gamepad2,
  LayoutGrid,
  NotebookText,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { PostItem } from "@/features/posts/schema/posts.schema";
import { formatPublicPostDate } from "@/features/posts/utils/format-public-post-date";
import { m } from "@/paraglide/messages";
import "./portal.css";

/**
 * The portal home at `/`: product-site layout (2027-01-02) — big
 * left-aligned headline, a real search-box hero, quick-entry chips,
 * a product/service card grid, showcase tiles, latest posts and a
 * dark browser band, over the warm peach-to-lilac glow. The blog
 * itself lives at `/blog`. Liquid glass stays on controls; content
 * faces are solid, and without backdrop-filter everything falls
 * back opaque.
 */

interface ExploreCard {
  to: string;
  icon: LucideIcon;
  tone: string;
  title: () => string;
  text: () => string;
}

const EXPLORE: Array<ExploreCard> = [
  {
    to: "/blog",
    icon: NotebookText,
    tone: "peach",
    title: () => m.nav_blog(),
    text: () => m.portal_card_blog(),
  },
  {
    to: "/ai",
    icon: Sparkles,
    tone: "apricot",
    title: () => m.nav_ai(),
    text: () => m.portal_card_ai(),
  },
  {
    to: "/hosting",
    icon: LayoutGrid,
    tone: "lilac",
    title: () => m.nav_hosting(),
    text: () => m.portal_card_hosting(),
  },
  {
    to: "/games",
    icon: Gamepad2,
    tone: "pink",
    title: () => m.nav_games(),
    text: () => m.portal_card_games(),
  },
  {
    to: "/shop",
    icon: ShoppingBag,
    tone: "sky",
    title: () => m.nav_shop(),
    text: () => m.portal_card_shop(),
  },
  {
    to: "/ssl",
    icon: ShieldCheck,
    tone: "mint",
    title: () => m.nav_ssl(),
    text: () => m.portal_card_ssl(),
  },
  {
    to: "/tools",
    icon: Wrench,
    tone: "sky",
    title: () => m.nav_tools(),
    text: () => m.portal_card_tools(),
  },
  {
    to: "/chengbuwan-ui",
    icon: Sparkles,
    tone: "peach",
    title: () => m.nav_ui_skill(),
    text: () => m.portal_news_ui(),
  },
];

const ENTRIES: Array<ExploreCard> = [
  {
    to: "/ai",
    icon: Sparkles,
    tone: "apricot",
    title: () => m.portal_entry_ai(),
    text: () => "",
  },
  {
    to: "/games",
    icon: Gamepad2,
    tone: "pink",
    title: () => m.portal_entry_games(),
    text: () => "",
  },
  {
    to: "/hosting",
    icon: LayoutGrid,
    tone: "lilac",
    title: () => m.portal_entry_hosting(),
    text: () => "",
  },
];

const TOOLS: Array<{ to: string; label: () => string; hint: string }> = [
  { to: "/tools", label: () => m.nav_tools(), hint: "/tools" },
  { to: "/ssl", label: () => m.nav_ssl(), hint: "/ssl" },
  {
    to: "/chengbuwan-ui",
    label: () => m.nav_ui_skill(),
    hint: "/chengbuwan-ui",
  },
  { to: "/hosting", label: () => m.nav_hosting(), hint: "/hosting" },
  { to: "/ai", label: () => m.nav_ai(), hint: "/ai" },
  { to: "/games", label: () => m.nav_games(), hint: "/games" },
  { to: "/blog", label: () => m.nav_blog(), hint: "/blog" },
];

const NEWS: Array<{ date: string; text: () => string }> = [
  { date: "12-26", text: () => m.portal_news_browser() },
  { date: "12-25", text: () => m.portal_news_games() },
  { date: "12-25", text: () => m.portal_news_ui() },
  { date: "12-22", text: () => m.portal_news_shop() },
];

export function PortalHome({ posts }: { posts: Array<PostItem> }) {
  const latest = posts[0];
  return (
    <div className="portal">
      <div className="portal-hero-wrap">
        <header className="portal-hero portal-wrap">
          <div className="portal-eyebrow">
            chengbuwan<span className="portal-dot">.</span> {m.portal_eyebrow()}
          </div>
          <h1>{m.portal_hero_title()}</h1>
          <p className="portal-sub">{m.portal_sub()}</p>
          <form className="portal-search" action="/search" method="get" role="search">
            <input
              type="search"
              name="q"
              placeholder={m.portal_search_placeholder()}
              aria-label={m.portal_search_placeholder()}
            />
            <button type="submit">{m.portal_search_button()}</button>
          </form>
          <div className="portal-chips">
            {ENTRIES.map((entry) => {
              const Icon = entry.icon;
              return (
                <Link key={entry.to} to={entry.to} className="portal-chip">
                  <span className={`portal-ic portal-ic-${entry.tone}`}>
                    <Icon size={18} strokeWidth={1.8} aria-hidden />
                  </span>
                  {entry.title()}
                </Link>
              );
            })}
            <span className="portal-freebar">
              <span className="portal-free-tag">{m.portal_free_tag()}</span>
              {m.portal_free_text()}
            </span>
          </div>

          <div className="portal-wall">
            {latest ? (
              <Link
                to="/post/$slug"
                params={{ slug: latest.slug }}
                className="portal-tile portal-t-blog"
              >
                <div className="portal-tag">{m.portal_wall_latest()}</div>
                <h3>{latest.title}</h3>
                <div className="portal-meta">
                  {formatPublicPostDate(latest.publishedAt, {
                    monthDay: true,
                  })}
                </div>
              </Link>
            ) : null}
            <Link to="/ai" className="portal-tile portal-t-ai">
              <div className="portal-tag">{m.portal_float_ai()}</div>
              <div className="portal-bubble portal-bubble-me">
                {m.portal_entry_ai()}
              </div>
              <p>{m.portal_wall_ai_text()}</p>
            </Link>
            <Link to="/hosting" className="portal-tile portal-t-num">
              <div className="portal-tag">{m.nav_hosting()}</div>
              <div className="portal-big">
                5<small> MB</small>
              </div>
              <p>{m.portal_wall_hosting_text()}</p>
            </Link>
            <Link to="/ssl" className="portal-tile portal-t-cert">
              <div className="portal-tag">{m.nav_ssl()}</div>
              <div className="portal-seal">SSL</div>
              <p>{m.portal_wall_ssl_text()}</p>
            </Link>
            <Link to="/games" className="portal-tile portal-t-game">
              <div className="portal-tag">{m.portal_float_game()}</div>
              <h3>{m.portal_wall_game_title()}</h3>
              <div className="portal-stars" aria-hidden="true">
                ★★★★☆
              </div>
              <p>{m.portal_wall_game_text()}</p>
            </Link>
            <Link to="/chengbuwan-ui" className="portal-tile portal-t-type">
              <div className="portal-tag">{m.nav_ui_skill()}</div>
              <h3>
                chengbuwan-ui<span className="portal-dot">.</span>
              </h3>
            </Link>
            <Link to="/shop" className="portal-tile portal-t-num">
              <div className="portal-tag">{m.nav_shop()}</div>
              <div className="portal-big">¥0.20</div>
              <p>{m.portal_wall_shop_text()}</p>
            </Link>
          </div>
        </header>
      </div>

      <section id="portal-explore" className="portal-section portal-wrap">
        <div className="portal-sec-head">
          <h2>{m.portal_explore()}</h2>
          <span className="portal-note">{m.portal_explore_note()}</span>
        </div>
        <div className="portal-explore">
          {EXPLORE.map((card, i) => {
            const Icon = card.icon;
            return (
              <Link key={card.to} to={card.to} className="portal-card">
                <span className={`portal-ic portal-ic-${card.tone}`}>
                  <Icon size={22} strokeWidth={1.8} aria-hidden />
                </span>
                <div className="portal-no">
                  {String(i + 1).padStart(2, "0")}
                </div>
                <h3>{card.title()}</h3>
                <p>{card.text()}</p>
                <div className="portal-go">{m.portal_go()} →</div>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="portal-section portal-wrap">
        <div className="portal-sec-head">
          <h2>{m.portal_latest()}</h2>
          <Link to="/blog" className="portal-more">
            {m.portal_all_posts()} →
          </Link>
        </div>
        <div className="portal-articles">
          {posts.slice(0, 5).map((post, i) => (
            <Link
              key={post.slug}
              to="/post/$slug"
              params={{ slug: post.slug }}
              className="portal-art"
            >
              <span className="portal-no">
                {String(i + 1).padStart(2, "0")}
              </span>
              <h3>{post.title}</h3>
              {post.category ? (
                <span className="portal-cat">{post.category.name}</span>
              ) : null}
              <span className="portal-date">
                {formatPublicPostDate(post.publishedAt, { monthDay: true })}
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="portal-section portal-wrap">
        <div className="portal-two">
          <div>
            <div className="portal-sec-head">
              <h2>{m.portal_tools()}</h2>
            </div>
            <div className="portal-tools">
              {TOOLS.map((tool) => (
                <Link key={tool.hint} to={tool.to} className="portal-tool">
                  {tool.label()} <span>{tool.hint}</span>
                </Link>
              ))}
            </div>
          </div>
          <div>
            <div className="portal-sec-head">
              <h2>{m.portal_news()}</h2>
            </div>
            <ul className="portal-notice">
              {NEWS.map((item) => (
                <li key={item.date + item.text()}>
                  <span className="portal-d">{item.date}</span>
                  <span>{item.text()}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <div className="portal-band">
        <div className="portal-band-in">
          <div>
            <div className="portal-eyebrow portal-eyebrow-dark">
              {m.portal_browser_eyebrow()}
            </div>
            <h2>{m.portal_browser_title()}</h2>
            <p>{m.portal_browser_text()}</p>
            <a
              className="portal-btn"
              href="https://browser.chengbuwan.com"
              target="_blank"
              rel="noreferrer"
            >
              {m.portal_browser_download()}
            </a>
          </div>
          <div className="portal-phone" aria-hidden="true">
            <div className="portal-phone-bar">www.chengbuwan.com</div>
            <div className="portal-phone-grid">
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </div>
            <div className="portal-phone-dock">
              <i />
              <i />
              <i />
              <i />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
