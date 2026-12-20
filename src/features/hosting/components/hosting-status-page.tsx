import { useQuery } from "@tanstack/react-query";
import { buttonClass } from "@/components/ui/button";
import { getLocale } from "@/paraglide/runtime";
import { hostingCopy } from "../hosting-copy";
import "./hosting.css";
import "./hosting-status.css";

interface Status {
  online: boolean;
  speed: "fast" | "normal" | "slow" | null;
  checkedAt: number;
}

export function HostingStatusPage() {
  const locale = getLocale();
  const copy = hostingCopy(locale);
  const query = useQuery({
    queryKey: ["hosting", "status"],
    queryFn: async (): Promise<Status> => {
      const res = await fetch("/api/hosting/status");
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()) as Status;
    },
    refetchInterval: 30_000,
    refetchOnMount: "always",
  });
  const status = query.data;
  const speedLabel =
    status?.speed === "fast"
      ? copy.statusSpeedFast
      : status?.speed === "normal"
        ? copy.statusSpeedNormal
        : status?.speed === "slow"
          ? copy.statusSpeedSlow
          : null;

  return (
    <div className="hosting-page">
      <header className="hosting-heading">
        <h1>{copy.statusTitle}</h1>
        <p>{copy.statusIntro}</p>
      </header>

      <section
        className="hosting-status-card"
        data-state={
          query.isPending ? "checking" : status?.online ? "online" : "offline"
        }
        aria-live="polite"
      >
        <div className="hosting-status-main">
          <span className="hosting-status-dot" aria-hidden="true" />
          <strong className="hosting-status-word">
            {query.isPending
              ? copy.statusChecking
              : status?.online
                ? copy.statusOnline
                : copy.statusOffline}
          </strong>
        </div>
        {!query.isPending ? (
          <p className="hosting-status-hint">
            {status?.online ? copy.statusOnlineHint : copy.statusOfflineHint}
          </p>
        ) : null}
        {status ? (
          <dl className="hosting-status-meta">
            <div>
              <dt>{copy.statusCheckedAt}</dt>
              <dd>
                {new Date(status.checkedAt).toLocaleString(
                  locale === "en" ? "en-GB" : "zh-CN",
                  { hour12: false },
                )}
              </dd>
            </div>
            {speedLabel ? (
              <div>
                <dt>{copy.statusSpeed}</dt>
                <dd>{speedLabel}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        <div className="hosting-status-actions">
          <button
            type="button"
            className={buttonClass({ variant: "regular" })}
            onClick={() => query.refetch()}
            disabled={query.isFetching}
          >
            {copy.statusRefresh}
          </button>
          <a className={buttonClass({ variant: "regular" })} href="/hosting">
            {copy.statusBack}
          </a>
        </div>
      </section>
    </div>
  );
}
