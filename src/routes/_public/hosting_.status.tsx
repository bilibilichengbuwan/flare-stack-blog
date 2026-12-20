import { createFileRoute } from "@tanstack/react-router";
import { HostingStatusPage } from "@/features/hosting/components/hosting-status-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/hosting_/status")({
  component: HostingStatusPage,
  head: () => ({
    meta: [
      { title: m.hosting_status_title() },
      { name: "description", content: m.hosting_status_desc() },
    ],
  }),
});
