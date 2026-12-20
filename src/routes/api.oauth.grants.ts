import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/oauth/grants")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleOAuthGrants } =
          await import("@/features/oauth/oauth.server");
        return handleOAuthGrants(request, context.env);
      },
      DELETE: async ({ request, context }) => {
        const { handleOAuthGrants } =
          await import("@/features/oauth/oauth.server");
        return handleOAuthGrants(request, context.env);
      },
    },
  },
});
