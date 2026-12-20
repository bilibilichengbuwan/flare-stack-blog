import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/oauth/authorize")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleOAuthAuthorize } =
          await import("@/features/oauth/oauth.server");
        return handleOAuthAuthorize(request, context.env);
      },
      POST: async ({ request, context }) => {
        const { handleOAuthAuthorize } =
          await import("@/features/oauth/oauth.server");
        return handleOAuthAuthorize(request, context.env);
      },
    },
  },
});
