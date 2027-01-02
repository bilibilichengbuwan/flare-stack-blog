import { createFileRoute } from "@tanstack/react-router";
import { PartnersPage } from "@/features/privacy/components/partners-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/partners")({
  component: PartnersPage,
  head: () => ({
    meta: [
      {
        title: m.partners_title(),
      },
      {
        name: "description",
        content: m.partners_desc(),
      },
    ],
  }),
});
