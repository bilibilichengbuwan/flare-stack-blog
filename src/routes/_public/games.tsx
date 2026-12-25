import { createFileRoute } from "@tanstack/react-router";
import { GamesPage } from "@/features/games/components/games-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/games")({
  component: GamesPage,
  head: () => ({
    meta: [
      { title: m.games_title() },
      { name: "description", content: m.games_desc() },
    ],
  }),
});
