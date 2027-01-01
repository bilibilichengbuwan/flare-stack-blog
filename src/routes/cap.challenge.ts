import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/cap/challenge")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const { handleCapChallenge } = await import("@/lib/http/cap-routes");
        return handleCapChallenge(request, context.env);
      },
    },
  },
});
