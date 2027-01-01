import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/cap/slide/verify")({
  server: {
    handlers: {
      POST: async ({ request, context }) => {
        const { handleSlideVerify } = await import("@/lib/http/cap-routes");
        return handleSlideVerify(request, context.env);
      },
    },
  },
});
