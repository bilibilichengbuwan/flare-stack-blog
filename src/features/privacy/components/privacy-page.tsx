import { Fragment } from "react";
import { useThemeRecipe } from "@/features/theme/components/theme-recipe";
import { getLocale } from "@/paraglide/runtime";
import { privacyCopy } from "../privacy-copy";
import "./privacy-page.css";

const CONTACT_EMAIL = "chengbuwan@chengbuwan.com";

/** The contact address in a paragraph, as a mail link. */
function withContactLink(paragraph: string) {
  const at = paragraph.indexOf(CONTACT_EMAIL);
  if (at < 0) return paragraph;
  return (
    <Fragment>
      {paragraph.slice(0, at)}
      <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
      {paragraph.slice(at + CONTACT_EMAIL.length)}
    </Fragment>
  );
}

/** The privacy policy: the copy for the reader's language, set as prose. */
export function PrivacyPage() {
  const { headingAccent } = useThemeRecipe();
  const copy = privacyCopy(getLocale());
  return (
    <section className="privacy-page fuwari-card-base fuwari-card-panel fuwari-content-enter">
      <header
        className="privacy-heading"
        data-accent={headingAccent === "off" ? "off" : undefined}
      >
        <h1>{copy.title}</h1>
        <p>{copy.intro}</p>
      </header>
      <div className="privacy-body">
        {copy.sections.map((section) => (
          <section key={section.heading}>
            <h2>{section.heading}</h2>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph}>{withContactLink(paragraph)}</p>
            ))}
          </section>
        ))}
        <p className="privacy-updated">{copy.updated}</p>
      </div>
    </section>
  );
}
