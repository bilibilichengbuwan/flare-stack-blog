import { createFileRoute } from "@tanstack/react-router";
import { AigcPage } from "@/features/privacy/components/aigc-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/aigc")({
  component: AigcPage,
  head: () => ({
    meta: [
      {
        title: m.aigc_title(),
      },
      {
        name: "description",
        content: m.aigc_desc(),
      },
    ],
  }),
});
