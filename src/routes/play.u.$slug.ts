import { createFileRoute } from "@tanstack/react-router";

/**
 * User game file, served sandboxed (opaque origin) — see
 * games.server.ts. Built-in games stay static under public/play/.
 */
export const Route = createFileRoute("/play/u/$slug")({
  server: {
    handlers: {
      GET: async ({ params, context }) => {
        const { serveUserGame } = await import("@/features/games/games.server");
        return serveUserGame(context.env, params.slug);
      },
    },
  },
});
