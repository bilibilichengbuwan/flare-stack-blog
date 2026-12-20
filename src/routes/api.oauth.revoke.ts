import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/oauth/revoke")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const { handleOAuthRevoke } =
          await import("@/features/oauth/oauth.server");
        return handleOAuthRevoke(request, context.env);
      },
    },
  },
});
