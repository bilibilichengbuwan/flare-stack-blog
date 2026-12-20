import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/oauth/userinfo")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleOAuthUserinfo } =
          await import("@/features/oauth/oauth.server");
        return handleOAuthUserinfo(request, context.env);
      },
    },
  },
});
