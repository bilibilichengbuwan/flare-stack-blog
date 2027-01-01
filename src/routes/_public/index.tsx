import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { siteDomainQuery } from "@/features/config/queries";
import { PortalHome } from "@/features/portal/portal-home";
import { AdsterraBanner } from "@/features/ads/components/adsterra-ads";
import { homePostsQuery } from "@/features/posts/queries";
import { pageSearchSchema } from "@/lib/public-search";
import {
  buildCanonicalUrl,
  buildWebSiteJsonLd,
  canonicalLink,
} from "@/lib/seo";

/**
 * The portal front page. The blog list that used to live here moved to
 * `/blog`; old `/?page=N` links redirect there so nothing 404s.
 */
export const Route = createFileRoute("/_public/")({
  validateSearch: pageSearchSchema,
  loader: async ({ context, location }) => {
    const page = (location.search as { page?: number }).page;
    if (page && page > 1) {
      throw redirect({ to: "/blog", search: { page }, replace: true });
    }
    const [, domain] = await Promise.all([
      context.queryClient.ensureQueryData(homePostsQuery(1)),
      context.queryClient.ensureQueryData(siteDomainQuery),
    ]);
    return {
      canonicalHref: buildCanonicalUrl(domain, "/"),
      siteName: context.siteConfig.title,
      siteDescription: context.siteConfig.description,
      domain,
    };
  },
  head: ({ loaderData }) => ({
    scripts:
      loaderData?.siteName && loaderData?.domain
        ? [
            {
              type: "application/ld+json",
              children: buildWebSiteJsonLd({
                siteName: loaderData.siteName,
                domain: loaderData.domain,
                description: loaderData.siteDescription,
              }),
            },
          ]
        : [],
    links: [canonicalLink(loaderData?.canonicalHref ?? "/")],
  }),
  component: PortalRoute,
});

function PortalRoute() {
  const { data } = useSuspenseQuery(homePostsQuery(1));
  return (
    <>
      <PortalHome posts={data.items} />
      <AdsterraBanner />
    </>
  );
}
