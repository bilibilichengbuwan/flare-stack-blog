import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/image")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const { handleAiImage } = await import("@/features/ai/ai.server");
        return handleAiImage(request, context.env);
      },
    },
  },
});
