import { createFileRoute } from "@tanstack/react-router";

const handler = async ({
  request,
  context,
}: {
  request: Request;
  context: { env: Env };
}) => {
  const { handleAdminRisk } = await import("@/features/risk/risk.server");
  return handleAdminRisk(request, context.env);
};

export const Route = createFileRoute("/api/admin/risk")({
  server: {
    handlers: {
      GET: handler,
      POST: handler,
    },
  },
});
