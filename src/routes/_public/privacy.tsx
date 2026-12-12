import { createFileRoute } from "@tanstack/react-router";
import { PrivacyPage } from "@/features/privacy/components/privacy-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/privacy")({
  component: PrivacyPage,
  head: () => ({
    meta: [
      {
        title: m.privacy_title(),
      },
      {
        name: "description",
        content: m.privacy_desc(),
      },
    ],
  }),
});
