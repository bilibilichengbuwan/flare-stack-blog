import { createFileRoute } from "@tanstack/react-router";

const handler = async ({
  request,
  context,
}: {
  request: Request;
  context: { env: Env };
}) => {
  const { handleUserOAuthApps } = await import("@/features/oauth/oauth.server");
  return handleUserOAuthApps(request, context.env);
};

export const Route = createFileRoute("/api/oauth/apps")({
  server: {
    handlers: {
      GET: handler,
      POST: handler,
      PATCH: handler,
      DELETE: handler,
    },
  },
});
