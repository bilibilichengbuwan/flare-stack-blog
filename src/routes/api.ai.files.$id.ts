import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ai/files/$id")({
  server: {
    handlers: {
      GET: async ({ request, context, params }) => {
        const { handleAiFileDownload } =
          await import("@/features/ai/ai.server");
        return handleAiFileDownload(request, context.env, params.id);
      },
    },
  },
});
