import { createFileRoute } from "@tanstack/react-router";
import { DrawPage } from "@/features/ai/components/draw-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/draw")({
  component: DrawPage,
  head: () => ({
    meta: [
      {
        title: m.draw_title(),
      },
      {
        name: "description",
        content: m.draw_desc(),
      },
    ],
  }),
});
