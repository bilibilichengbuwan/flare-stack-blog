import { useEffect, useRef } from "react";
import { getLocale } from "@/paraglide/runtime";
import {
  UI_SKILL_DEMO_URL,
  UI_SKILL_REPO_URL,
  UI_SKILL_ZIP_URL,
  uiSkillCopy,
} from "../ui-skill-copy";
import "./ui-skill.css";

const CHART_BARS = [34, 48, 42, 58, 52, 66, 60, 74, 68, 86, 78, 100];

/**
 * The chengbuwan-ui skill's product page: hero, a CSS mock as the visual
 * subject, the three design languages with specimens, the AI-flavour
 * blacklist on a dark section, the Shiwu craft numbers, install steps.
 * Static content; the only script is a one-shot reveal for large blocks.
 */
export function UiSkillPage() {
  const copy = uiSkillCopy(getLocale());
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const blocks = root.querySelectorAll("[data-us-reveal]");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("us-in");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12 },
    );
    blocks.forEach((block) => {
      block.classList.add("us-reveal-init");
      observer.observe(block);
    });
    return () => observer.disconnect();
  }, []);

  const downloadCta = (
    <div className="us-cta">
      <a className="us-btn" href={UI_SKILL_ZIP_URL}>
        {copy.download}
      </a>
      <a className="us-link-more" href={UI_SKILL_REPO_URL}>
        {copy.github} &gt;
      </a>
    </div>
  );

  return (
    <div className="ui-skill-page" ref={rootRef}>
      <header className="us-hero">
        <p className="us-eyebrow">{copy.eyebrow}</p>
        <h1>{copy.headline}</h1>
        <p className="us-lede">{copy.lede}</p>
        {downloadCta}
      </header>

      <div data-us-reveal>
        <div className="us-mock" aria-hidden="true">
          <div className="us-mock-in">
            <div className="us-mock-bar">
              <i />
              <i />
              <i />
              <span>{copy.mock.title}</span>
            </div>
            <div className="us-mock-body">
              <div className="us-mock-side">
                <p>{copy.mock.sideLabel}</p>
                {copy.mock.side.map((item, index) => (
                  <span
                    key={item}
                    className={index === 0 ? "us-on" : undefined}
                  >
                    {item}
                    {index === 3 ? (
                      <span className="us-badge us-num">1</span>
                    ) : null}
                  </span>
                ))}
              </div>
              <div className="us-mock-main">
                <div className="us-mock-stats">
                  {copy.mock.stats.map(([value, label]) => (
                    <div className="us-stat" key={label}>
                      <b className="us-num">{value}</b>
                      <span>{label}</span>
                    </div>
                  ))}
                </div>
                <div className="us-mock-chart">
                  {CHART_BARS.map((height, index) => (
                    <i
                      key={index}
                      className={
                        index === CHART_BARS.length - 1 ? "us-hot" : undefined
                      }
                      style={{ height: `${height}%` }}
                    />
                  ))}
                </div>
                <div className="us-mock-rows">
                  {copy.mock.rows.map(([name, value]) => (
                    <div className="us-mock-row" key={name}>
                      <span className="us-dot" />
                      <b>{name}</b>
                      <span className="us-num">{value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
        <p className="us-caption">
          {copy.mockCaption}{" "}
          <a href={UI_SKILL_DEMO_URL}>{copy.demoLink} &gt;</a>
        </p>
      </div>

      <div className="us-metrics" data-us-reveal>
        {copy.metrics.map(([value, label]) => (
          <div key={label}>
            <b className="us-num">{value}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>

      <section className="us-section" data-us-reveal>
        <div className="us-sec-head">
          <p className="us-eyebrow">{copy.langEyebrow}</p>
          <h2>{copy.langTitle}</h2>
          <p>{copy.langSub}</p>
        </div>
        <div className="us-langs">
          {copy.langs.map((lang, index) => (
            <article className="us-lang" key={lang.name}>
              <p className="us-lang-kind">{lang.kind}</p>
              <h3>{lang.name}</h3>
              <p className="us-lang-line">{lang.line}</p>
              {index === 0 ? (
                <div
                  className="us-specimen us-specimen-apple"
                  aria-hidden="true"
                >
                  {lang.specimen}
                  <i />
                </div>
              ) : index === 1 ? (
                <div
                  className="us-specimen us-specimen-paper"
                  aria-hidden="true"
                >
                  <b>{lang.specimen}</b>
                  <span>01</span>
                  <span>02</span>
                </div>
              ) : (
                <div
                  className="us-specimen us-specimen-panel"
                  aria-hidden="true"
                >
                  {copy.panelRows.map(([name, value]) => (
                    <div className="us-mock-row" key={name}>
                      <b>{name}</b>
                      <span className="us-num">{value}</span>
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      </section>

      <section className="us-dark" data-us-reveal>
        <div className="us-sec-head">
          <p className="us-eyebrow">{copy.blacklistEyebrow}</p>
          <h2>{copy.blacklistTitle}</h2>
          <p>{copy.blacklistSub}</p>
        </div>
        <ol className="us-blacklist">
          {copy.blacklist.map((item, index) => (
            <li key={item}>
              <span className="us-num">
                {String(index + 1).padStart(2, "0")}
              </span>
              {item}
            </li>
          ))}
        </ol>
        <div className="us-dark-cta">
          <a className="us-glass-btn" href={UI_SKILL_ZIP_URL}>
            {copy.download}
          </a>
        </div>
      </section>

      <section className="us-section" data-us-reveal>
        <div className="us-sec-head">
          <p className="us-eyebrow">{copy.craftEyebrow}</p>
          <h2>{copy.craftTitle}</h2>
          <p>{copy.craftSub}</p>
        </div>
        <div className="us-craft">
          {copy.craft.map(([name, line]) => (
            <div className="us-craft-row" key={name}>
              <b>{name}</b>
              <span>{line}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="us-section" data-us-reveal>
        <div className="us-sec-head">
          <p className="us-eyebrow">{copy.installEyebrow}</p>
          <h2>{copy.installTitle}</h2>
        </div>
        <div className="us-install">
          {copy.install.map((step) => (
            <article className="us-install-card" key={step.name}>
              <h3>{step.name}</h3>
              <p>{step.line}</p>
              <code className="us-code">{step.code}</code>
            </article>
          ))}
        </div>
      </section>

      <section className="us-final" data-us-reveal>
        <h2>{copy.finalTitle}</h2>
        <p>{copy.finalSub}</p>
        {downloadCta}
      </section>

      <p className="us-footnote">{copy.footnote}</p>
    </div>
  );
}
