import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/cap/risk")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleCapRisk } = await import("@/lib/http/cap-routes");
        return handleCapRisk(request, context.env);
      },
    },
  },
});
