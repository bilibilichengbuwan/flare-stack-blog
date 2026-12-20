import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/hosting/$")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleHosting } =
          await import("@/features/hosting/hosting.server");
        return handleHosting(request, context.env);
      },
      POST: async ({ request, context }) => {
        const { handleHosting } =
          await import("@/features/hosting/hosting.server");
        return handleHosting(request, context.env);
      },
    },
  },
});
