import { createFileRoute } from "@tanstack/react-router";
import { ToolPage } from "@/features/tools/components/tool-page";
import { toolBySlug, toolText } from "@/features/tools/tools-data";
import { m } from "@/paraglide/messages";
import { getLocale } from "@/paraglide/runtime";

export const Route = createFileRoute("/_public/tools_/$slug")({
  component: ToolRoute,
  head: ({ params }) => {
    const tool = toolBySlug(params.slug);
    if (!tool) {
      return { meta: [{ title: m.tools_title() }] };
    }
    const text = toolText(tool, getLocale());
    return {
      meta: [
        { title: `${text.name} · ${m.tools_title()}` },
        { name: "description", content: text.line },
      ],
    };
  },
});

function ToolRoute() {
  const { slug } = Route.useParams();
  return <ToolPage slug={slug} />;
}
