import { createFileRoute } from "@tanstack/react-router";
import { AiPage } from "@/features/ai/components/ai-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/ai")({
  component: AiPage,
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
