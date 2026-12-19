import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/quota")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleAiQuota } = await import("@/features/ai/ai.server");
        return handleAiQuota(request, context.env);
      },
    },
  },
});
