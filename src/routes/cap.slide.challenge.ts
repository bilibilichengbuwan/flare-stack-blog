import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/cap/slide/challenge")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const { handleSlideChallenge } = await import("@/lib/http/cap-routes");
        return handleSlideChallenge(request, context.env);
      },
    },
  },
});
