import { createFileRoute } from "@tanstack/react-router";
import { AiPage } from "@/features/ai/components/ai-page";
import { AdsterraBanner } from "@/features/ads/components/adsterra-ads";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/ai")({
  component: AiRoute,
  head: () => ({
    meta: [
      {
        title: m.ai_title(),
      },
      {
        name: "description",
        content: m.ai_desc(),
      },
    ],
  }),
});

function AiRoute() {
  return (
    <>
      <AiPage />
      <AdsterraBanner />
    </>
  );
}
