import { createFileRoute } from "@tanstack/react-router";

const handler = async ({
  request,
  context,
}: {
  request: Request;
  context: { env: Env };
}) => {
  const { handleAdminAnnouncements } =
    await import("@/features/announcements/announcements.server");
  return handleAdminAnnouncements(request, context.env);
};

export const Route = createFileRoute("/api/admin/announcements")({
  server: {
    handlers: {
      GET: handler,
      POST: handler,
    },
  },
});
