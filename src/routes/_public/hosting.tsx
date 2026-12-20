import { createFileRoute } from "@tanstack/react-router";
import { HostingPage } from "@/features/hosting/components/hosting-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/hosting")({
  component: HostingPage,
  head: () => ({
    meta: [
      { title: m.hosting_title() },
      { name: "description", content: m.hosting_desc() },
    ],
  }),
});
