import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/keys")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleAiKeys } = await import("@/features/ai/ai.server");
        return handleAiKeys(request, context.env);
      },
      POST: async ({ request, context }) => {
        const { handleAiKeys } = await import("@/features/ai/ai.server");
        return handleAiKeys(request, context.env);
      },
      DELETE: async ({ request, context }) => {
        const { handleAiKeys } = await import("@/features/ai/ai.server");
        return handleAiKeys(request, context.env);
      },
    },
  },
});
