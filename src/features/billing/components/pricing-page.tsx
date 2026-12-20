import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getLocale } from "@/paraglide/runtime";
import { billingCopy, type BillingCopy } from "../billing-copy";
import { PAID_REGIONS, regionName } from "../regions";
import "./pricing.css";

interface HostingLimits {
  sites: number;
  fileMB: number;
  dbMB: number;
}

interface PaidPlanInfo {
  purchasable: boolean;
  priceFen: number | null;
  hosting: HostingLimits;
  oauthApps: number | null;
}

interface PlansData {
  paymentOpen: boolean;
  plans: {
    free: {
      quotas: { h5: number; day: number; week: number };
      hosting: HostingLimits;
      oauthApps: number;
    };
    plus: PaidPlanInfo;
    pro: PaidPlanInfo;
  };
  me: { plan: "free" | "plus" | "pro"; expiresAt: number | null } | null;
}

function yuan(fen: number): string {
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
}: {
  planId: "plus" | "pro";
  name: string;
  info: PaidPlanInfo;
  data: PlansData;
  copy: BillingCopy;
  locale: string;
}) {
  const isCurrent = data.me?.plan === planId;
  return (
    <section className="pricing-card" data-current={isCurrent || undefined}>
      <header>
        <h2>{name}</h2>
        {isCurrent ? (
          <span className="pricing-badge">{copy.current}</span>
        ) : null}
      </header>
      {info.priceFen !== null ? (
        <p className="pricing-price">
          <strong>¥{yuan(info.priceFen)}</strong>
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
        fastReview
        copy={copy}
      />
      {/* Online payment is not open yet; never pretend it can be bought. */}
      <Button type="button" className="pricing-submit" disabled>
        {copy.paymentClosed}
      </Button>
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
            <li key={row.code}>{row.name}</li>
          ))}
        </ul>
      </details>
      <p className="pricing-regions-row">
        <strong>{copy.regionsSpecial}</strong>
        <span>{copy.regionsSpecialNote}</span>
      </p>
      <p className="pricing-regions-row">
        <strong>{copy.regionsUnserved}</strong>
        <span>{copy.regionsUnservedList}</span>
      </p>
    </section>
  );
}

/** /pricing: Free / Plus / Pro, current plan, regions. No checkout yet. */
export function PricingPage() {
  const locale = getLocale();
  const copy = billingCopy(locale);
  const plansQuery = useQuery({
    queryKey: ["billing", "plans"],
    queryFn: async () => {
      const res = await fetch("/api/billing/plans");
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
                <strong>¥0</strong>
              </p>
              <BenefitList
                hosting={data.plans.free.hosting}
                oauthApps={data.plans.free.oauthApps}
                fastReview={false}
                copy={copy}
              />
            </section>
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
          </section>
          <section className="pricing-ai-note">
            <h2>{copy.expiryTitle}</h2>
            <p>{copy.expiryNote}</p>
          </section>
          <RegionsSection copy={copy} locale={locale} />
          <p className="pricing-note">{copy.note}</p>
        </>
      )}
    </div>
  );
}
