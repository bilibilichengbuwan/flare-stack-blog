import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getLocale } from "@/paraglide/runtime";
import { billingCopy, type BillingCopy } from "../billing-copy";
import {
  EXCLUDED_REGION_CODES,
  PAID_REGIONS,
  regionFlag,
  regionName,
} from "../regions";
import "./pricing.css";

interface HostingLimits {
  sites: number;
  fileMB: number;
  dbMB: number;
}

interface PaidPlanInfo {
  purchasable: boolean;
  priceCents: number | null;
  hosting: HostingLimits;
  oauthApps: number | null;
}

interface PlansData {
  paymentOpen: boolean;
  regionBlocked: boolean;
  plans: {
    free: {
      quotas: { h5: number; day: number; week: number };
      hosting: HostingLimits;
      oauthApps: number;
    };
    go: PaidPlanInfo;
    plus: PaidPlanInfo;
    pro: PaidPlanInfo;
  };
  me: {
    plan: "free" | "go" | "plus" | "pro";
    expiresAt: number | null;
  } | null;
}

function usd(fen: number): string {
  return (fen / 100).toFixed(2).replace(/\.00$/, "");
}

function formatDate(ms: number, locale: string): string {
  return new Date(ms).toLocaleDateString(locale === "en" ? "en-US" : "zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/**
 * Paid benefits only: hosting expansion, fast cloud review, OAuth app
 * allowance. AI quota is never listed here — it is a free service with
 * the same quota on every plan, stated once below the cards.
 */
function BenefitList({
  hosting,
  oauthApps,
  fastReview,
  copy,
}: {
  hosting: HostingLimits;
  oauthApps: number | null;
  fastReview: boolean;
  copy: BillingCopy;
}) {
  const rows = [
    copy.benefitSites(hosting.sites),
    copy.benefitFiles(hosting.fileMB),
    copy.benefitDb(hosting.dbMB),
    fastReview ? copy.benefitFastReview : copy.benefitReview,
    copy.benefitOauth(oauthApps),
  ];
  return (
    <ul className="pricing-benefits">
      {rows.map((row) => (
        <li key={row}>{row}</li>
      ))}
    </ul>
  );
}

function PaidPlanCard({
  planId,
  name,
  info,
  data,
  copy,
  locale,
  fastReview = true,
}: {
  planId: "go" | "plus" | "pro";
  name: string;
  info: PaidPlanInfo;
  data: PlansData;
  copy: BillingCopy;
  locale: string;
  fastReview?: boolean;
}) {
  const isCurrent = data.me?.plan === planId;
  const [buying, setBuying] = useState(false);
  const [buyError, setBuyError] = useState("");
  const buy = async () => {
    setBuying(true);
    setBuyError("");
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ plan: planId }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        checkoutUrl?: string;
        error?: string;
      };
      if (res.ok && body.checkoutUrl) {
        window.open(body.checkoutUrl, "_blank", "noopener,noreferrer");
      } else {
        setBuyError(body.error ?? copy.loadError);
      }
    } catch {
      setBuyError(copy.loadError);
    } finally {
      setBuying(false);
    }
  };
  return (
    <section className="pricing-card" data-current={isCurrent || undefined}>
      <header>
        <h2>{name}</h2>
        {isCurrent ? (
          <span className="pricing-badge">{copy.current}</span>
        ) : null}
      </header>
      {info.priceCents !== null ? (
        <p className="pricing-price">
          <strong>${usd(info.priceCents)}</strong>
          <span>{copy.perYear}</span>
        </p>
      ) : (
        <p className="pricing-price pricing-soon">{copy.comingSoon}</p>
      )}
      {isCurrent && data.me?.expiresAt ? (
        <p className="pricing-expiry">
          {copy.expiresAt(formatDate(data.me.expiresAt, locale))}
        </p>
      ) : null}
      <BenefitList
        hosting={info.hosting}
        oauthApps={info.oauthApps}
        fastReview={fastReview}
        copy={copy}
      />
      {data.regionBlocked ? (
        <Button
          type="button"
          className="pricing-submit pricing-submit--blocked"
          disabled
          aria-disabled="true"
        >
          {copy.regionBlocked}
        </Button>
      ) : data.paymentOpen ? (
        <Button
          type="button"
          className="pricing-submit"
          disabled={buying}
          onClick={buy}
        >
          {copy.subscribeNow}
        </Button>
      ) : (
        <Button type="button" className="pricing-submit" disabled>
          {copy.paymentClosed}
        </Button>
      )}
      {buyError ? <p className="pricing-expiry">{buyError}</p> : null}
    </section>
  );
}

/**
 * Service regions, three rows: paid regions (searchable, folded),
 * the mainland-China special case, and regions not served at all.
 */
function RegionsSection({
  copy,
  locale,
}: {
  copy: BillingCopy;
  locale: string;
}) {
  const [query, setQuery] = useState("");
  const names = useMemo(
    () =>
      PAID_REGIONS.map((code) => ({
        code,
        name: regionName(code, locale),
      })).sort((a, b) => a.name.localeCompare(b.name, locale)),
    [locale],
  );
  const shown = query.trim()
    ? names.filter(
        (row) =>
          row.name.toLowerCase().includes(query.trim().toLowerCase()) ||
          row.code.toLowerCase() === query.trim().toLowerCase(),
      )
    : names;
  return (
    <section className="pricing-regions">
      <h2>{copy.regionsTitle}</h2>
      <p>{copy.regionsIntro(PAID_REGIONS.length)}</p>
      <details className="pricing-regions-fold">
        <summary>{copy.regionsTitle}</summary>
        <Input
          className="pricing-regions-search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={copy.regionsSearch}
          aria-label={copy.regionsSearch}
        />
        <ul className="pricing-regions-list">
          {shown.map((row) => (
            <li key={row.code}>
              {row.code === "TW" ? (
                // Some device fonts lack the 🇹🇼 emoji; use a
                // self-hosted PNG so the flag always shows.
                <img
                  className="pricing-region-flag-img"
                  src="/images/flag-tw.png"
                  alt="中国台湾"
                />
              ) : (
                regionFlag(row.code)
              )}{" "}
              {row.name}
            </li>
          ))}
        </ul>
      </details>
      <p className="pricing-regions-row">
        <strong>{copy.regionsSpecial}</strong>
        <span>{copy.regionsSpecialNote}</span>
      </p>
      <p className="pricing-regions-row">
        <strong>{copy.regionsUnserved}</strong>
        <span>
          {copy.regionsUnservedList(
            [
              ...EXCLUDED_REGION_CODES.map(
                (code) => `${regionFlag(code)} ${regionName(code, locale)}`,
              ),
              copy.regionsUnservedExtra,
            ].join(locale === "en" ? ", " : "、"),
          )}
        </span>
      </p>
    </section>
  );
}

/**
 * Mainland-China visitors cannot subscribe yet; offer the waitlist.
 * The server refuses checkout for CN IPs regardless of this UI.
 */
function WaitlistSection({ copy }: { copy: BillingCopy }) {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const join = async () => {
    setError("");
    try {
      const res = await fetch("/api/billing/waitlist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (res.ok) setDone(true);
      else setError(body.error ?? copy.loadError);
    } catch {
      setError(copy.loadError);
    }
  };
  return (
    <section className="pricing-ai-note pricing-waitlist">
      <h2>{copy.regionBlocked}</h2>
      <p>{copy.regionBlockedNote}</p>
      {done ? (
        <p>{copy.waitlistJoined}</p>
      ) : (
        <div className="pricing-waitlist-form">
          <Input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder={copy.waitlistEmail}
            aria-label={copy.waitlistEmail}
          />
          <Button type="button" onClick={join}>
            {copy.waitlistJoin}
          </Button>
        </div>
      )}
      {error ? <p>{error}</p> : null}
    </section>
  );
}

/** /pricing: Free / Go / Plus / Pro, current plan, regions, Waffo checkout. */
export function PricingPage() {
  const locale = getLocale();
  const copy = billingCopy(locale);
  const plansQuery = useQuery({
    queryKey: ["billing", "plans"],
    queryFn: async () => {
      const res = await fetch("/api/billing/plans", { cache: "no-store" });
      if (!res.ok) throw new Error(copy.loadError);
      return (await res.json()) as PlansData;
    },
    refetchOnMount: "always",
  });
  const data = plansQuery.data;

  return (
    <div className="pricing-page">
      <div className="pricing-heading">
        <h1>{copy.title}</h1>
        <p>{copy.intro}</p>
      </div>
      {plansQuery.isError ? (
        <p className="pricing-error">{copy.loadError}</p>
      ) : !data ? (
        <div className="pricing-grid" aria-hidden="true">
          <section className="pricing-card pricing-skeleton" />
          <section className="pricing-card pricing-skeleton" />
          <section className="pricing-card pricing-skeleton" />
          <section className="pricing-card pricing-skeleton" />
        </div>
      ) : (
        <>
          <div className="pricing-grid">
            <section
              className="pricing-card"
              data-current={data.me?.plan === "free" || undefined}
            >
              <header>
                <h2>{copy.freeName}</h2>
                {data.me?.plan === "free" ? (
                  <span className="pricing-badge">{copy.current}</span>
                ) : null}
              </header>
              <p className="pricing-price">
                <strong>$0</strong>
              </p>
              <BenefitList
                hosting={data.plans.free.hosting}
                oauthApps={data.plans.free.oauthApps}
                fastReview={false}
                copy={copy}
              />
            </section>
            <PaidPlanCard
              planId="go"
              name="Go"
              info={data.plans.go}
              data={data}
              copy={copy}
              locale={locale}
              fastReview={false}
            />
            <PaidPlanCard
              planId="plus"
              name="Plus"
              info={data.plans.plus}
              data={data}
              copy={copy}
              locale={locale}
            />
            <PaidPlanCard
              planId="pro"
              name="Pro"
              info={data.plans.pro}
              data={data}
              copy={copy}
              locale={locale}
            />
          </div>
          <section className="pricing-ai-note">
            <h2>{copy.aiQuotaTitle}</h2>
            <p>
              {copy.aiFreeNote(
                data.plans.free.quotas.h5.toLocaleString(),
                data.plans.free.quotas.day.toLocaleString(),
                data.plans.free.quotas.week.toLocaleString(),
              )}
            </p>
            <p>
              {copy.aiModelsNote} <a href="/aigc">{copy.aigcLink}</a>。
            </p>
          </section>
          <section className="pricing-ai-note">
            <h2>{copy.expiryTitle}</h2>
            <p>{copy.expiryNote}</p>
          </section>
          {data.regionBlocked ? <WaitlistSection copy={copy} /> : null}
          <RegionsSection copy={copy} locale={locale} />
          <p className="pricing-note">{copy.note}</p>
        </>
      )}
    </div>
  );
}
