import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { siteConfigQuery, siteDomainQuery } from "@/features/config/queries";
import {
  PersonalHome,
  PersonalHomeSkeleton,
} from "@/features/home/personal-home";
import { latestMomentsQuery } from "@/features/moments/queries";
import { homePostsQuery } from "@/features/posts/queries";
import { pageSearchSchema } from "@/lib/public-search";
import { buildCanonicalUrl, canonicalLink } from "@/lib/seo";

/**
 * The front door is the hand-made personal home (personal-home.tsx),
 * not the blog list: the blog UI starts at /posts. Old paginated home
 * addresses (/?page=2) land on the blog list instead of breaking.
 */
export const Route = createFileRoute("/_public/")({
  validateSearch: pageSearchSchema,
  loaderDeps: ({ search }) => ({ page: search.page ?? 1 }),
  loader: async ({ context, deps }) => {
    if (deps.page > 1) {
      throw redirect({ to: "/posts", replace: true });
    }
    const [, , domain, siteConfig] = await Promise.all([
      context.queryClient.ensureQueryData(homePostsQuery(1)),
      context.queryClient.ensureQueryData(latestMomentsQuery),
      context.queryClient.ensureQueryData(siteDomainQuery),
      context.queryClient.ensureQueryData(siteConfigQuery),
    ]);
    return {
      title: siteConfig.title,
      description: siteConfig.description,
      canonicalHref: buildCanonicalUrl(domain, "/"),
    };
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData?.title },
      { name: "description", content: loaderData?.description },
    ],
    links: [canonicalLink(loaderData?.canonicalHref ?? "/")],
  }),
  pendingComponent: PersonalHomeSkeleton,
  component: HomeRoute,
});

function HomeRoute() {
  const { data } = useSuspenseQuery(homePostsQuery(1));
  const { data: moments } = useSuspenseQuery(latestMomentsQuery);
  return <PersonalHome posts={data.items} moments={moments} />;
}
