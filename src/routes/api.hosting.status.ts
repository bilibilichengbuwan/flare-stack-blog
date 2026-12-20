import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/hosting/status")({
  server: {
    handlers: {
      GET: async ({ context }) => {
        const { handleHostingStatus } =
          await import("@/features/hosting/hosting-status.server");
        return handleHostingStatus(context.env);
      },
    },
  },
});
