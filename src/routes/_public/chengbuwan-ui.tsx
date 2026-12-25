import { createFileRoute } from "@tanstack/react-router";
import { UiSkillPage } from "@/features/ui-skill/components/ui-skill-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/chengbuwan-ui")({
  component: UiSkillPage,
  head: () => ({
    meta: [
      { title: m.ui_skill_title() },
      { name: "description", content: m.ui_skill_desc() },
    ],
  }),
});
