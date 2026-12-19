import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/relay")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleAiStoreRelay } = await import("@/features/ai/ai.server");
        return handleAiStoreRelay(request, context.env);
      },
      POST: async ({ request, context }) => {
        const { handleAiStoreRelay } = await import("@/features/ai/ai.server");
        return handleAiStoreRelay(request, context.env);
      },
    },
  },
});
