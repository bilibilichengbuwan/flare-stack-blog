import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/status")({
  server: {
    handlers: {
      GET: async ({ context }) => {
        const { handleStatus } = await import("@/features/status/status.server");
        return handleStatus(context.env);
      },
    },
  },
});
