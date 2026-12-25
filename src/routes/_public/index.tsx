import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { getHomeBackgroundPreloadImages } from "@/components/layout/preload-images";
import { siteDomainQuery } from "@/features/config/queries";
import { latestMomentsQuery } from "@/features/moments/queries";
import {
  HomePage,
  POPULAR_POSTS_LIMIT,
} from "@/features/posts/components/home-page";
import { HomePageSkeleton } from "@/features/posts/components/home-page-skeleton";
import { popularPostsQuery, homePostsQuery } from "@/features/posts/queries";
import { pageSearchSchema } from "@/lib/public-search";
import {
  buildCanonicalUrl,
  buildWebSiteJsonLd,
  canonicalLink,
} from "@/lib/seo";

export const Route = createFileRoute("/_public/")({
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
        to: "/",
        search: { page: posts.page === 1 ? undefined : posts.page },
        replace: true,
      });
    }
    return {
      canonicalHref: buildCanonicalUrl(domain, "/", {
        page: posts.page === 1 ? undefined : String(posts.page),
      }),
      preloadImages: getHomeBackgroundPreloadImages(context.siteConfig),
      siteName: context.siteConfig.title,
      siteDescription: context.siteConfig.description,
      domain,
    };
  },
  head: ({ loaderData }) => ({
    meta: [{ title: "chengbuwan blog-承步湾 博客" }],
    scripts:
      loaderData?.siteName && loaderData?.domain
        ? [
            {
              type: "application/ld+json",
              children: buildWebSiteJsonLd({
                siteName: loaderData.siteName,
                alternateName: "承步湾 博客",
                domain: loaderData.domain,
                description: loaderData.siteDescription,
              }),
            },
          ]
        : [],
    links: [
      canonicalLink(loaderData?.canonicalHref ?? "/"),
      ...(loaderData?.preloadImages ?? []).map((href) => ({
        rel: "preload" as const,
        as: "image",
        href,
      })),
    ],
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
    <HomePage
      posts={data.items}
      popularPosts={popularPosts}
      page={data.page}
      totalPages={data.totalPages}
    />
  );
}
