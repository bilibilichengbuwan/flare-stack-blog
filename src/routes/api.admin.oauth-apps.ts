import { createFileRoute } from "@tanstack/react-router";

const handler = async ({
  request,
  context,
}: {
  request: Request;
  context: { env: Env };
}) => {
  const { handleAdminOAuthApps } =
    await import("@/features/oauth/oauth.server");
  return handleAdminOAuthApps(request, context.env);
};

export const Route = createFileRoute("/api/admin/oauth-apps")({
  server: {
    handlers: {
      GET: handler,
      POST: handler,
      PATCH: handler,
      DELETE: handler,
    },
  },
});
