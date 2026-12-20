import { createFileRoute } from "@tanstack/react-router";
import { HostingAdminPage } from "@/features/hosting/components/hosting-admin-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/admin/hosting")({
  ssr: false,
  loader: () => ({ title: m.admin_sidebar_hosting() }),
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData?.title }],
  }),
  component: HostingAdminPage,
});
