import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/v1/chat/completions")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const { handleOpenAiChat } = await import("@/features/ai/ai.server");
        return handleOpenAiChat(request, context.env);
      },
    },
  },
});
