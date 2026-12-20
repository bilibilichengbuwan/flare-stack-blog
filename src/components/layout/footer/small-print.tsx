import { Link } from "@tanstack/react-router";
import { Network, Rss, ScrollText, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { m } from "@/paraglide/messages";

const LINK =
  "fuwari-expand-animation -mx-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-medium transition-colors hover:text-(--theme-accent) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--theme-accent) pointer-coarse:-mx-2.5 pointer-coarse:min-h-11 pointer-coarse:px-2.5";

/**
 * The small print two forms of the footer end in, the signature and the
 * colophon (signature.tsx, colophon.tsx): the feed, sitemap, privacy and terms
 * links, and the Footer Notes. Each form places the two itself and may add
 * to their classes; what they say and how they look is the same in both.
 */

/** The feed, sitemap, privacy and terms links on one line, each by name after its icon. */
export function FeedLinks({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-6 gap-y-1 text-sm fuwari-text-75",
        className,
      )}
    >
      <a href="/rss.xml" target="_blank" rel="noreferrer" className={LINK}>
        <Rss size={14} strokeWidth={2} aria-hidden="true" />
        RSS
      </a>
      <a href="/sitemap.xml" target="_blank" rel="noreferrer" className={LINK}>
        <Network size={14} strokeWidth={2} aria-hidden="true" />
        Sitemap
      </a>
      <Link to="/privacy" className={LINK}>
        <ShieldCheck size={14} strokeWidth={2} aria-hidden="true" />
        {m.footer_privacy()}
      </Link>
      <Link to="/terms" className={LINK}>
        <ScrollText size={14} strokeWidth={2} aria-hidden="true" />
        {m.footer_terms()}
      </Link>
      <Link to="/aigc" className={LINK}>
        <ScrollText size={14} strokeWidth={2} aria-hidden="true" />
        {m.footer_aigc()}
      </Link>
    </div>
  );
}

/** The small type of the Footer Notes (footer-notes.tsx) in the small print. */
export const SMALL_NOTES = "text-xs leading-relaxed fuwari-text-50";
