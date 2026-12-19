import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/chats")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleAiChats } = await import("@/features/ai/ai.server");
        return handleAiChats(request, context.env);
      },
      POST: async ({ request, context }) => {
        const { handleAiChats } = await import("@/features/ai/ai.server");
        return handleAiChats(request, context.env);
      },
    },
  },
});
