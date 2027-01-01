import { createFileRoute } from "@tanstack/react-router";
import { ToolsPage } from "@/features/tools/components/tools-page";
import { AdsterraBanner } from "@/features/ads/components/adsterra-ads";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/tools")({
  component: ToolsRoute,
  head: () => ({
    meta: [
      { title: m.tools_title() },
      { name: "description", content: m.tools_desc() },
    ],
  }),
});

function ToolsRoute() {
  return (
    <>
      <ToolsPage />
      <AdsterraBanner />
    </>
  );
}
