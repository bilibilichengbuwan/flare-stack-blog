import { Fragment, type ReactNode } from "react";
import { useThemeRecipe } from "@/features/theme/components/theme-recipe";
import type { PrivacyCopy } from "../privacy-copy";
import "./privacy-page.css";

const CONTACT_EMAIL = "chengbuwan@chengbuwan.com";

/**
 * Links inside a legal paragraph: the contact address as a mail link,
 * and mentions of the AIGC policy as a link to /aigc.
 */
const INLINE_LINKS: Array<{ text: string; href: string }> = [
  { text: CONTACT_EMAIL, href: `mailto:${CONTACT_EMAIL}` },
  { text: "《AIGC 使用规范》", href: "/aigc" },
  { text: "AIGC 使用规范", href: "/aigc" },
  { text: "AIGC Usage Policy", href: "/aigc" },
];

function withInlineLinks(paragraph: string): ReactNode {
  const nodes: Array<ReactNode> = [];
  let rest = paragraph;
  let key = 0;
  while (rest) {
    let best: { at: number; text: string; href: string } | null = null;
    for (const link of INLINE_LINKS) {
      const at = rest.indexOf(link.text);
      if (at >= 0 && (best === null || at < best.at)) {
        best = { at, text: link.text, href: link.href };
      }
    }
    if (!best) {
      nodes.push(<Fragment key={key++}>{rest}</Fragment>);
      break;
    }
    if (best.at > 0) {
      nodes.push(<Fragment key={key++}>{rest.slice(0, best.at)}</Fragment>);
    }
    nodes.push(
      <a key={key++} href={best.href}>
        {best.text}
      </a>,
    );
    rest = rest.slice(best.at + best.text.length);
  }
  return nodes.length === 1 ? paragraph : <Fragment>{nodes}</Fragment>;
}

/** A legal text (privacy policy, terms, AIGC policy) set as prose, in the reader's language. */
export function LegalPage({ copy }: { copy: PrivacyCopy }) {
  const { headingAccent } = useThemeRecipe();
  return (
    <section className="privacy-page fuwari-card-base fuwari-card-panel fuwari-content-enter">
      <header
        className="privacy-heading"
        data-accent={headingAccent === "off" ? "off" : undefined}
      >
        <h1>{copy.title}</h1>
        <p>{withInlineLinks(copy.intro)}</p>
      </header>
      <div className="privacy-body">
        {copy.sections.map((section) => (
          <section key={section.heading}>
            <h2>{section.heading}</h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph}>{withInlineLinks(paragraph)}</p>
            ))}
          </section>
        ))}
        <p className="privacy-updated">{copy.updated}</p>
      </div>
    </section>
  );
}
