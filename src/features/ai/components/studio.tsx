import { useId } from "react";
import { AI_PLANS } from "../ai-models";

const paths = {
  down: "m6 9 6 6 6-6",
  right: "M4 12h16m-6-6 6 6-6 6",
  up: "M12 20V4m-7 7 7-7 7 7",
  plus: "M12 5v14M5 12h14",
  copy: "M8 8h12v13H8zM16 5V3H4v13h1",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  edit: "m4 16 13-13 4 4-13 13-5 1zM14 6l4 4",
  history: "M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2",
  shuffle:
    "M3 10a9 9 0 0 1 15-5l2 2M20 2v5h-5M21 14a9 9 0 0 1-15 5l-2-2M4 22v-5h5",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      className="ai-icon"
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function StudioHeader<T extends string>({
  title,
  accent = true,
  tabs,
  current,
  onChange,
}: {
  title: string;
  accent?: boolean;
  tabs: [T, string][];
  current: T;
  onChange: (tab: T) => void;
}) {
  return (
    <header className="ai-heading">
      <h1>
        {accent ? (
          <svg width="25" height="26" viewBox="0 0 25 26" aria-hidden="true">
            <g fill="currentColor">
              <rect x="1" y="3" width="5" height="20" rx="2.5" />
              <rect
                x="8"
                y="6"
                width="3.5"
                height="17"
                rx="1.75"
                opacity=".7"
              />
              <rect
                x="12"
                y="3"
                width="5.5"
                height="21"
                rx="2.75"
                transform="rotate(-19 12 3)"
              />
            </g>
          </svg>
        ) : null}
        {title}
      </h1>
      {tabs.length > 0 ? (
        <nav className="ai-tabs" aria-label={title}>
          <span
            aria-hidden="true"
            className="ai-tab-glass"
            style={{
              transform: `translateX(${tabs.findIndex(([id]) => id === current) * 100}%)`,
            }}
          />
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={current === id}
              onClick={() => onChange(id)}
            >
              {label}
            </button>
          ))}
        </nav>
      ) : null}
    </header>
  );
}

/** Overlapping, translucent ridges on the welcome pages. */
export function Landscape() {
  const id = useId();
  return (
    <svg className="ai-landscape" viewBox="0 0 300 126" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-sun`} cx=".36" cy=".18" r=".85">
          <stop stopColor="#ffebad" />
          <stop offset=".52" stopColor="#ffad65" />
          <stop offset="1" stopColor="#ec7047" />
        </radialGradient>
        <linearGradient id={`${id}-ridge`} x2=".25" y2="1">
          <stop stopColor="#d7f3e8" />
          <stop offset=".32" stopColor="#91c8be" />
          <stop offset="1" stopColor="#347179" />
        </linearGradient>
        <radialGradient id={`${id}-lake`}>
          <stop stopColor="#80c5be" stopOpacity=".52" />
          <stop offset="1" stopColor="#80c5be" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="178" cy="49" r="45" fill="var(--ai-sun)" opacity=".08" />
      <circle cx="178" cy="49" r="35" fill="var(--ai-sun)" opacity=".14" />
      <circle
        cx="178"
        cy="49"
        r="28"
        fill={`url(#${id}-sun)`}
        stroke="var(--ai-glint)"
      />
      <ellipse cx="150" cy="90" rx="145" ry="36" fill={`url(#${id}-lake)`} />
      <g
        fill={`url(#${id}-ridge)`}
        stroke="#fff"
        strokeWidth="1.3"
        strokeOpacity=".8"
      >
        <path opacity=".58" d="M51 87C92 81 106 43 140 50S183 78 246 87" />
        <path opacity=".78" d="M15 88C61 78 67 40 99 44S142 82 195 88" />
        <path opacity=".86" d="M106 88C173 83 191 40 223 51S256 81 282 88" />
        <path d="M5 89C32 86 49 64 72 66S106 84 133 89M174 89C205 85 214 66 239 68S270 85 295 89" />
      </g>
      <g
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path
          strokeWidth="1.6"
          d="M101 24q6 0 8 5 2-6 9-7m3 11q4 0 6 3 1-4 5-5M82 32q3 0 5 3 1-4 5-5"
        />
        <path
          opacity=".55"
          d="M26 93h54m-19 5h38m-13-6h30m-15 13h23m-38 3h8m60 11h12m-42-6h21m57-8h27m-12-7h42m-62-5h14m19-1h53"
        />
      </g>
      <path
        stroke="#ffb469"
        strokeWidth="2"
        strokeLinecap="round"
        d="M149 89h55m-41 5h22m-9 5h17m-32 5h12m-6 6h8"
      />
      <path
        fill="currentColor"
        d="M132 100q13 3 28-1l-6 6h-16zM146 98V73q-4 12-13 24z"
      />
      <path fill="var(--ai-sun)" d="M149 79v19l10-2q-2-10-10-17" />
    </svg>
  );
}

export type Quota = {
  plan: string;
  windows: Array<{
    name: string;
    limit: number;
    used: number;
    remaining: number;
    resetAt: number | null;
  }>;
} | null;

export function StudioFooter({
  quota,
  lang,
  copy,
}: {
  quota: Quota;
  lang: "zh" | "en";
  copy: {
    quotaToday: string;
    limits: string;
    termsLink: string;
    aigcLink: string;
    privacyLink: string;
  };
}) {
  return (
    <footer className="ai-footer">
      {quota?.windows.length ? (
        <div className="ai-quota" role="group" aria-label={copy.quotaToday}>
          {quota.windows.map((w) => {
            const pct = Math.min(
              100,
              Math.round((w.used / Math.max(1, w.limit)) * 100),
            );
            const label =
              AI_PLANS.free.windows?.find((x) => x.name === w.name)?.label[
                lang
              ] ?? w.name;
            return (
              <div key={w.name} className="ai-quota-row">
                <span>{label}</span>
                <span className="ai-quota-pct">{pct}%</span>
                <span
                  className="ai-quota-bar"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={label}
                >
                  <span
                    className="ai-quota-fill"
                    data-full={pct >= 90 || undefined}
                    style={{ width: `${pct}%` }}
                  />
                </span>
                <span className="ai-quota-num">
                  {w.used.toLocaleString()} / {w.limit.toLocaleString()} token
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
      <p>{copy.limits}</p>
      <div className="ai-legal">
        <a href="/terms">{copy.termsLink}</a>
        <span aria-hidden="true">·</span>
        <a href="/aigc">{copy.aigcLink}</a>
        <span aria-hidden="true">·</span>
        <a href="/privacy">{copy.privacyLink}</a>
        <span className="ai-wordmark" aria-hidden="true">
          chengbuwan<span>.</span>
        </span>
      </div>
    </footer>
  );
}
