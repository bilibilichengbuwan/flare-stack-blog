import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/games/$")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleGames } = await import("@/features/games/games.server");
        return handleGames(request, context.env);
      },
      POST: async ({ request, context }) => {
        const { handleGames } = await import("@/features/games/games.server");
        return handleGames(request, context.env);
      },
      DELETE: async ({ request, context }) => {
        const { handleGames } = await import("@/features/games/games.server");
        return handleGames(request, context.env);
      },
    },
  },
});
