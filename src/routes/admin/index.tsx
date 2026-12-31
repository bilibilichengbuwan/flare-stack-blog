import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { OverviewPage } from "@/features/dashboard/components/overview-page";
import { dashboardOverviewQuery } from "@/features/dashboard/queries";
import { m } from "@/paraglide/messages";

const DashboardSkeleton = lazy(() =>
  import("@/features/dashboard/components/dashboard-skeleton").then((mod) => ({
    default: mod.DashboardSkeleton,
  })),
);

function PendingDashboard() {
  return (
    <Suspense fallback={null}>
      <DashboardSkeleton />
    </Suspense>
  );
}

export const Route = createFileRoute("/admin/")({
  ssr: "data-only",
  component: OverviewPage,
  pendingComponent: PendingDashboard,
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(dashboardOverviewQuery);
    return { title: m.admin_overview_title() };
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData?.title,
      },
    ],
  }),
});
