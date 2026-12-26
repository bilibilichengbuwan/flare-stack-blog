import { createFileRoute } from "@tanstack/react-router";
import { StatusPage } from "@/features/status/components/status-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/status")({
  component: StatusPage,
  head: () => ({
    meta: [
      { title: m.status_title() },
      { name: "description", content: m.status_desc() },
    ],
  }),
});
