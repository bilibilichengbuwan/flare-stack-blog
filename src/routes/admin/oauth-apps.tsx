import { createFileRoute } from "@tanstack/react-router";
import { OAuthAppsPage } from "@/features/oauth/components/oauth-apps-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/admin/oauth-apps")({
  ssr: false,
  loader: () => ({ title: m.admin_sidebar_oauth_apps() }),
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData?.title }],
  }),
  component: OAuthAppsPage,
});
