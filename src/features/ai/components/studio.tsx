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
            <path
              fill="currentColor"
              d="M1 3h5v20H1zM8 6h3v17H8zM12 4l5-1.5L24 22l-5 1.5z"
            />
          </svg>
        ) : null}
        {title}
      </h1>
      {tabs.length > 0 ? (
        <nav className="ai-tabs" aria-label={title}>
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

/** A small two-ink landscape for the welcome pages. */
export function Landscape() {
  return (
    <svg className="ai-landscape" viewBox="0 0 260 96" aria-hidden="true">
      <circle cx="161" cy="29" r="21" fill="var(--ai-sun)" />
      <path fill="var(--ai-bg)" d="m124 45 23-9 8 3 15-7 13 4 25 24h-84z" />
      <g fill="currentColor">
        <path
          opacity=".17"
          d="m45 64 39-14 13 2 25-16 9 3 13-6 11 5 15-7 14 5 7-2 37 26-40 2z"
        />
        <path
          opacity=".36"
          d="m17 66 47-22 9 2 23-15 16 11 7-1 32 17 20 3-14 4z"
        />
        <path
          opacity=".68"
          d="m119 67 33-13 9 1 19-10 8 1 14-6 22 14 19 9-63 4z"
        />
        <path d="m6 70 20-6 12-1 21-8 17 3 12-2 18 8 22 6zm142-1 27-5 29-9 17 4 11 5 23 5z" />
      </g>
      <g
        stroke="currentColor"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m33 58 31-14 9 2 23-15 16 11 7-1 30 16m1-2 12-1 18-9 8 1 14-6 20 13M96 18q6-1 8 4 0-5 6-7m5 10q4-1 5 2 1-4 5-5M69 28q4 0 5 3 0-4 4-5" />
        <path
          strokeWidth=".8"
          d="M27 74h51m-16 4h37m-14-4h23m72-1h53m-25 4h-47m-16 4h22m-74 3h26m-61-3h12m50 8h26m-48 2h10m67-7h13m-52-11h20"
        />
        <path
          strokeWidth="1.4"
          d="M50 62V42m-5 15 5-6 5 6m-11 4 6-6 6 6m-10-9 4-6 4 6M37 65V51m-4 9 4-6 4 6m-9 4 5-6 5 6m174-3V45m-5 12 5-7 5 7m-10 4 5-6 6 6"
        />
      </g>
      <path fill="var(--ai-sun)" d="M126 78q11 2 22-1l-5 5h-13z" />
      <path fill="currentColor" d="M137 77V61l-9 15zm2-11v11l6-1z" />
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
