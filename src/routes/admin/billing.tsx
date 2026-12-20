import { createFileRoute } from "@tanstack/react-router";
import { BillingAdminPage } from "@/features/billing/components/billing-admin-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/admin/billing")({
  ssr: false,
  loader: () => ({ title: m.admin_sidebar_billing() }),
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData?.title }],
  }),
  component: BillingAdminPage,
});
