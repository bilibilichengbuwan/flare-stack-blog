import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/oauth/token")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const { handleOAuthToken } =
          await import("@/features/oauth/oauth.server");
        return handleOAuthToken(request, context.env);
      },
    },
  },
});
