import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/cap/redeem")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const { handleCapRedeem } = await import("@/lib/http/cap-routes");
        return handleCapRedeem(request, context.env);
      },
    },
  },
});
