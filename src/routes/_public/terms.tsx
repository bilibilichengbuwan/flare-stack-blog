import { createFileRoute } from "@tanstack/react-router";
import { TermsPage } from "@/features/privacy/components/terms-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/terms")({
  component: TermsPage,
  head: () => ({
    meta: [
      {
        title: m.terms_title(),
      },
      {
        name: "description",
        content: m.terms_desc(),
      },
    ],
  }),
});
