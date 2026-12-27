import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/v1/models")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleOpenAiModels } = await import("@/features/ai/ai.server");
        return handleOpenAiModels(request, context.env);
      },
    },
  },
});
