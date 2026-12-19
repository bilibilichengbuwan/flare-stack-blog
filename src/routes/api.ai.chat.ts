import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/chat")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const { handleAiChat } = await import("@/features/ai/ai.server");
        return handleAiChat(request, context.env);
      },
    },
  },
});
