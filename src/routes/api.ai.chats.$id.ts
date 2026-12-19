import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/chats/$id")({
  server: {
    handlers: {
      DELETE: async ({ request, context, params }) => {
        const { handleAiChatDelete } = await import("@/features/ai/ai.server");
        return handleAiChatDelete(request, context.env, params.id);
      },
    },
  },
});
