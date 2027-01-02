import { createFileRoute } from "@tanstack/react-router";
import { RiskAdminPage } from "@/features/risk/components/risk-admin-page";

export const Route = createFileRoute("/admin/risk")({
  ssr: false,
  loader: () => ({ title: "风控" }),
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData?.title }],
  }),
  component: RiskAdminPage,
});
