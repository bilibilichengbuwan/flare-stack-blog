import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/files")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const { handleAiFiles } = await import("@/features/ai/ai.server");
        return handleAiFiles(request, context.env);
      },
    },
  },
});
