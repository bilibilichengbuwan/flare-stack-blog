import { createFileRoute } from "@tanstack/react-router";

const handler = async ({ context }: { context: { env: Env } }) => {
  const { handlePublicAnnouncements } =
    await import("@/features/announcements/announcements.server");
  return handlePublicAnnouncements(context.env);
};

export const Route = createFileRoute("/api/announcements")({
  server: {
    handlers: {
      GET: handler,
    },
  },
});
