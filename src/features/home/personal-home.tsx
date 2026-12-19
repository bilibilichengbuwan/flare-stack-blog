import { Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { SocialLinks } from "@/components/layout/social-links";
import type { PublicMoment } from "@/features/moments/schema/moments.schema";
import type { PostItem } from "@/features/posts/schema/posts.schema";
import { formatPublicPostDate } from "@/features/posts/utils/format-public-post-date";
import { NewYearLine } from "@/features/theme/shells/ethereal/new-year";
import { m } from "@/paraglide/messages";
import "./personal-home.css";

/**
 * The site's front door, made by hand: who chengbuwan is, what he is
 * building, the latest posts and moments. The blog itself (the list,
 * the articles) keeps the Ethereal UI behind the 博客 entry; this page
 * is deliberately not that UI — one reading column, hairlines, a
 * numbered list. The New Year red ground and fireworks hang on this
 * page only (ethereal-shell.tsx), until 15 Jan 2027.
 */

const PROJECTS: Array<{
  name: () => string;
  desc: () => string;
  href: string;
  external: boolean;
}> = [
  {
    name: () => m.home_project_browser(),
    desc: () => m.home_project_browser_desc(),
    href: "https://browser.chengbuwan.com",
    external: true,
  },
  {
    name: () => "yusea-GO",
    desc: () => m.home_project_yuseago_desc(),
    href: "https://github.com/bilibilichengbuwan/yusea-GO",
    external: true,
  },
  {
    name: () => m.home_project_blog(),
    desc: () => m.home_project_blog_desc(),
    href: "/posts",
    external: false,
  },
  {
    name: () => m.home_project_oss(),
    desc: () => m.home_project_oss_desc(),
    href: "https://github.com/bilibilichengbuwan",
    external: true,
  },
];

function SectionHead({
  title,
  moreTo,
  moreLabel,
}: {
  title: string;
  moreTo: string;
  moreLabel: string;
}) {
  return (
    <div className="personal-home-head">
      <h2>{title}</h2>
      <Link to={moreTo} className="personal-home-more">
        {moreLabel}
        <ArrowRight size={14} strokeWidth={1.75} aria-hidden />
      </Link>
    </div>
  );
}

export function PersonalHome({
  posts,
  moments,
}: {
  posts: Array<PostItem>;
  moments: Array<PublicMoment>;
}) {
  const latestPosts = posts.slice(0, 5);
  const latestMoments = moments
    .filter((moment) => moment.text.trim().length > 0)
    .slice(0, 3);

  return (
    <div className="personal-home">
      <header className="personal-home-intro">
        <h1>{m.home_intro_title()}</h1>
        <p>{m.home_intro_1()}</p>
        <p>{m.home_intro_2()}</p>
        <NewYearLine />
        <div className="personal-home-entries">
          <Link to="/posts" className="personal-home-enter">
            {m.home_enter_blog()}
            <ArrowRight size={16} strokeWidth={1.75} aria-hidden />
          </Link>
          <Link to="/moments" className="personal-home-entry-link">
            {m.moments_title()}
          </Link>
          <Link to="/friend-links" className="personal-home-entry-link">
            {m.nav_friend_links()}
          </Link>
          <SocialLinks className="personal-home-socials" />
        </div>
      </header>

      <section aria-label={m.home_projects_title()}>
        <div className="personal-home-head">
          <h2>{m.home_projects_title()}</h2>
        </div>
        <ol className="personal-home-projects">
          {PROJECTS.map((project, index) => {
            const inner = (
              <>
                <span className="personal-home-num" aria-hidden>
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="personal-home-project-text">
                  <span className="personal-home-project-name">
                    {project.name()}
                  </span>
                  <span className="personal-home-project-desc">
                    {project.desc()}
                  </span>
                </span>
                <ArrowUpRight
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden
                  className="personal-home-arrow"
                />
              </>
            );
            return (
              <li key={project.href}>
                {project.external ? (
                  <a href={project.href} target="_blank" rel="noreferrer">
                    {inner}
                  </a>
                ) : (
                  <Link to={project.href}>{inner}</Link>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {latestPosts.length > 0 ? (
        <section aria-label={m.home_latest_posts()}>
          <SectionHead
            title={m.home_latest_posts()}
            moreTo="/posts"
            moreLabel={m.home_all_posts()}
          />
          <ul className="personal-home-rows">
            {latestPosts.map((post) => (
              <li key={post.slug}>
                <Link
                  to="/post/$slug"
                  params={{ slug: post.slug }}
                  className="personal-home-row"
                >
                  <time dateTime={post.publishedAt?.toISOString()}>
                    {formatPublicPostDate(post.publishedAt)}
                  </time>
                  <span className="personal-home-row-text">
                    <span className="personal-home-row-title">
                      {post.title}
                    </span>
                    {post.summary ? (
                      <span className="personal-home-row-desc">
                        {post.summary}
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {latestMoments.length > 0 ? (
        <section aria-label={m.home_latest_moments()}>
          <SectionHead
            title={m.home_latest_moments()}
            moreTo="/moments"
            moreLabel={m.home_all_moments()}
          />
          <ul className="personal-home-rows">
            {latestMoments.map((moment) => (
              <li key={moment.id}>
                <Link to="/moments" className="personal-home-row">
                  <time dateTime={moment.postedAt.toISOString()}>
                    {formatPublicPostDate(moment.postedAt)}
                  </time>
                  <span className="personal-home-row-text">
                    <span className="personal-home-moment-text">
                      {moment.text.trim()}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export function PersonalHomeSkeleton() {
  return (
    <div className="personal-home" aria-hidden="true">
      <div className="personal-home-intro">
        <div className="personal-home-skel personal-home-skel-title" />
        <div className="personal-home-skel" />
        <div className="personal-home-skel personal-home-skel-short" />
      </div>
    </div>
  );
}
