import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { siteDomainQuery } from "@/features/config/queries";
import { latestMomentsQuery } from "@/features/moments/queries";
import {
  HomePage,
  POPULAR_POSTS_LIMIT,
} from "@/features/posts/components/home-page";
import { HomePageSkeleton } from "@/features/posts/components/home-page-skeleton";
import { popularPostsQuery, homePostsQuery } from "@/features/posts/queries";
import { pageSearchSchema } from "@/lib/public-search";
import { buildCanonicalUrl, canonicalLink } from "@/lib/seo";
import { m } from "@/paraglide/messages";
import { AdsterraBanner } from "@/features/ads/components/adsterra-ads";

export const Route = createFileRoute("/_public/blog")({
  validateSearch: pageSearchSchema,
  loaderDeps: ({ search }) => ({ page: search.page ?? 1 }),
  loader: async ({ context, deps }) => {
    const [posts, domain] = await Promise.all([
      context.queryClient.ensureQueryData(homePostsQuery(deps.page)),
      context.queryClient.ensureQueryData(siteDomainQuery),
      context.queryClient.ensureQueryData(
        popularPostsQuery(POPULAR_POSTS_LIMIT),
      ),
      context.queryClient.ensureQueryData(latestMomentsQuery),
    ]);

    if (posts.page !== deps.page) {
      throw redirect({
        to: "/blog",
        search: { page: posts.page === 1 ? undefined : posts.page },
        replace: true,
      });
    }
    return {
      canonicalHref: buildCanonicalUrl(domain, "/blog", {
        page: posts.page === 1 ? undefined : String(posts.page),
      }),
      blogTitle: `${m.blog_title()} · ${context.siteConfig.title}`,
      blogDescription: m.blog_desc(),
    };
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData?.blogTitle },
      { name: "description", content: loaderData?.blogDescription },
    ],
    links: [canonicalLink(loaderData?.canonicalHref ?? "/blog")],
  }),
  pendingComponent: HomePageSkeleton,
  component: HomeRoute,
});

function HomeRoute() {
  const { page = 1 } = Route.useSearch();
  const { data } = useSuspenseQuery(homePostsQuery(page));
  const { data: popularPosts } = useSuspenseQuery(
    popularPostsQuery(POPULAR_POSTS_LIMIT),
  );
  return (
    <>
      <HomePage
        posts={data.items}
        popularPosts={popularPosts}
        page={data.page}
        totalPages={data.totalPages}
      />
      <AdsterraBanner />
    </>
  );
}
