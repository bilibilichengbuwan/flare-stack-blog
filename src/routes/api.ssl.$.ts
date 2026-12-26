import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/ssl/$")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleSsl } = await import("@/features/ssl/ssl.server");
        return handleSsl(request, context.env);
      },
      POST: async ({ request, context }) => {
        const { handleSsl } = await import("@/features/ssl/ssl.server");
        return handleSsl(request, context.env);
      },
      OPTIONS: async ({ request, context }) => {
        const { handleSsl } = await import("@/features/ssl/ssl.server");
        return handleSsl(request, context.env);
      },
      DELETE: async ({ request, context }) => {
        const { handleSsl } = await import("@/features/ssl/ssl.server");
        return handleSsl(request, context.env);
      },
    },
  },
});
