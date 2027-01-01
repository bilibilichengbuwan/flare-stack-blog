import { ClientOnly, Link } from "@tanstack/react-router";
import { Clock, FileText, Pencil } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { PUBLIC_IMAGE_WIDTH } from "@/features/media/utils/media.utils";
import type { CommentTarget } from "@/features/comments/comment-target";
import { ContentRenderer } from "@/features/posts/components/content/content-renderer";
import type { PostWithToc } from "@/features/posts/schema/posts.schema";
import { useThemeRecipe } from "@/features/theme/components/theme-recipe";
import { useSession } from "@/features/auth/hooks/use-session";
import { m } from "@/paraglide/messages";
import { usePhotoSwipeGallery } from "./content/photo-swipe";
import { useHeadingAnchors } from "./content/use-heading-anchors";
import ZoomableImage from "./content/zoomable-image";
import { AdSlot } from "@/features/ads/components/ad-slot";
import { AdsterraPostAds } from "@/features/ads/components/adsterra-ads";
import { PostAdjacentNav } from "./post-adjacent-nav";
import { PostMeta } from "./post-meta";
import { PostOutdatedNotice } from "./post-outdated-notice";
import { PostPosterButton } from "./post-poster-button";
import { PostShareButton } from "./post-share-button";
import { PostSummary } from "./post-summary";
import TableOfContents from "./table-of-contents";

interface PostPageProps {
  post: Exclude<PostWithToc, null>;
  /** The post's canonical address, as the route's head has it. */
  canonicalHref: string;
}

const CommentSection = lazy(() =>
  import("@/features/comments/components/comment-section").then((mod) => ({
    default: mod.CommentSection,
  })),
);

function CommentsFallback() {
  return (
    <section id="comments" className="min-h-48" aria-busy="true">
      <Skeleton className="mb-4 h-6 w-24" />
      <Skeleton className="mb-4 h-20 w-full rounded-xl" />
      <Skeleton className="h-10 w-40 rounded-lg" />
    </section>
  );
}

/**
 * Defers loading the comment bundle and query until the section nears the
 * viewport, or immediately when the URL targets a comment.
 */
function LazyCommentSection({ target }: { target: CommentTarget }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    if (shouldLoad) return;
    const targetsComment = () =>
      window.location.hash === "#comments" ||
      new URLSearchParams(window.location.search).has("comment");
    if (targetsComment() || typeof IntersectionObserver === "undefined") {
      setShouldLoad(true);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: "400px" },
    );
    observer.observe(el);
    const onHashChange = () => {
      if (targetsComment()) {
        setShouldLoad(true);
        observer.disconnect();
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => {
      observer.disconnect();
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [shouldLoad]);

  return (
    <div ref={containerRef}>
      {shouldLoad ? (
        <Suspense fallback={<CommentsFallback />}>
          <CommentSection target={target} />
        </Suspense>
      ) : (
        <CommentsFallback />
      )}
    </div>
  );
}

function enterDelay(extraMs: number) {
  return `calc(var(--fuwari-content-delay) + ${extraMs}ms * var(--fuwari-stagger, 1))`;
}

export function PostPage({ post, canonicalHref }: PostPageProps) {
  const { data: session } = useSession();
  // The cover opens on its own; body images form one gallery.
  const coverRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  usePhotoSwipeGallery(coverRef, post.id);
  usePhotoSwipeGallery(contentRef, post.id);
  useHeadingAnchors(contentRef);
  // Approximate word count
  const wordCount = post.readTimeInMinutes * 300;
  const recipe = useThemeRecipe();
  const inlineMeta = recipe.meta === "inline";

  return (
    <div className="relative flex flex-col rounded-(--theme-card-radius) py-1 md:py-0 md:bg-transparent gap-4 mb-4 w-full">
      <TableOfContents headers={post.toc} />

      {/* Main Post Container */}
      <div className="fuwari-card-base fuwari-card-panel z-10 px-[var(--theme-panel-pad-x,1.5rem)] md:px-[var(--theme-panel-pad-x,2.25rem)] pt-6 pb-4 relative w-full">
        {/* Word count and reading time */}
        <div
          className={
            inlineMeta
              ? "flex flex-row flex-wrap fuwari-text-30 gap-x-2 gap-y-1 mb-3 transition fuwari-onload-animation fuwari-meta-inline"
              : "flex flex-row flex-wrap fuwari-text-30 gap-5 mb-3 transition fuwari-onload-animation"
          }
          style={{ animationDelay: enterDelay(0) }}
        >
          <div className="flex flex-row items-center">
            {inlineMeta ? null : (
              <div className="transition h-6 w-6 rounded-md bg-(--fuwari-ink-faint) fuwari-text-50 flex items-center justify-center mr-2">
                <FileText strokeWidth={1.5} size={16} />
              </div>
            )}
            <div className="text-sm">
              {m.post_word_count({ count: wordCount })}
            </div>
          </div>
          <div className="flex flex-row items-center">
            {inlineMeta ? null : (
              <div className="transition h-6 w-6 rounded-md bg-(--fuwari-ink-faint) fuwari-text-50 flex items-center justify-center mr-2">
                <Clock strokeWidth={1.5} size={16} />
              </div>
            )}
            <div className="text-sm">
              {m.read_time({ count: post.readTimeInMinutes })}
            </div>
          </div>
          <ClientOnly>
            {session?.user.role === "admin" && (
              <Link
                to="/admin/posts/edit/$id"
                params={{ id: String(post.id) }}
                className="flex flex-row items-center fuwari-text-30 hover:fuwari-text-90 transition animate-in fade-in duration-500"
              >
                {inlineMeta ? null : (
                  <div className="transition h-6 w-6 rounded-md bg-(--fuwari-ink-faint) fuwari-text-50 flex items-center justify-center mr-2">
                    <Pencil strokeWidth={1.5} size={16} />
                  </div>
                )}
                <div className="text-sm">{m.post_edit()}</div>
              </Link>
            )}
          </ClientOnly>
        </div>

        {/* Title */}
        <div
          className="relative fuwari-onload-animation"
          style={{ animationDelay: enterDelay(50) }}
        >
          <h1
            className={
              recipe.headingAccent === "on"
                ? "fuwari-heading fuwari-page-title transition w-full block font-bold mb-3 fuwari-text-90 md:before:w-1 before:h-5 before:rounded-md before:bg-(--theme-accent) before:absolute before:top-3 before:-left-4.5"
                : "fuwari-heading fuwari-page-title transition w-full block font-bold mb-3 fuwari-text-90"
            }
            style={{ viewTransitionName: `post-title-${post.slug}` }}
          >
            {post.title}
          </h1>
        </div>

        {/* Metadata */}
        <div
          className="fuwari-onload-animation"
          style={{
            animationDelay: enterDelay(100),
          }}
        >
          <PostMeta post={post} className="mb-5" />
          {!post.cover && <div className="fuwari-meta-rule mb-5" />}
        </div>

        {post.cover && (
          <div
            ref={coverRef}
            id="post-cover"
            className="mb-8 rounded-(--theme-cover-radius) overflow-hidden fuwari-onload-animation"
            style={{
              animationDelay: enterDelay(175),
            }}
          >
            <ZoomableImage
              src={post.cover.url}
              displayWidth={PUBLIC_IMAGE_WIDTH.cover}
              alt={post.title}
              width={post.cover.width ?? undefined}
              height={post.cover.height ?? undefined}
              className="w-full h-auto object-cover"
              loading="eager"
              fetchPriority="high"
            />
          </div>
        )}

        {/* Summary */}
        <PostSummary summary={post.summary} />

        {/* Markdown Content */}
        <div
          className="fuwari-onload-animation"
          style={{
            animationDelay: enterDelay(325),
          }}
        >
          <PostOutdatedNotice
            publishedAt={post.publishedAt}
            updatedAt={post.updatedAt}
          />
          <div
            ref={contentRef}
            className="mb-6 prose dark:prose-invert prose-base max-w-none! fuwari-custom-md"
          >
            <ContentRenderer content={post.contentJson} />
          </div>
          <div className="my-8 flex items-center justify-center w-full">
            <div className="h-px w-full bg-linear-to-r from-transparent via-(--theme-rule,var(--fuwari-meta-divider)) to-transparent opacity-20" />
            <span className="mx-4 text-sm font-mono tracking-widest text-(--theme-rule,var(--fuwari-meta-divider)) opacity-50 whitespace-nowrap">
              END
            </span>
            <div className="h-px w-full bg-linear-to-r from-(--theme-rule,var(--fuwari-meta-divider)) via-transparent to-transparent opacity-20" />
          </div>
          <div className="mb-4 flex flex-wrap justify-center gap-2">
            <PostShareButton title={post.title} url={canonicalHref} />
            {recipe.poster === "on" ? (
              <PostPosterButton post={post} url={canonicalHref} />
            ) : null}
          </div>
        </div>
      </div>

      <AdsterraPostAds />

      <AdSlot slot="post" />

      <PostAdjacentNav slug={post.slug} />

      {/* Comments Section */}
      <div
        className="fuwari-card-base fuwari-card-panel py-6 px-[var(--theme-panel-pad-x,1.5rem)] fuwari-onload-animation"
        style={{ animationDelay: enterDelay(450) }}
      >
        <LazyCommentSection target={{ type: "post", id: post.id }} />
      </div>
    </div>
  );
}
