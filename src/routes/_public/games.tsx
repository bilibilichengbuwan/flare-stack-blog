import { createFileRoute } from "@tanstack/react-router";
import { GamesPage } from "@/features/games/components/games-page";
import { AdsterraBanner } from "@/features/ads/components/adsterra-ads";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/games")({
  component: GamesRoute,
  head: () => ({
    meta: [
      { title: m.games_title() },
      { name: "description", content: m.games_desc() },
    ],
  }),
});

function GamesRoute() {
  return (
    <>
      <GamesPage />
      <AdsterraBanner />
    </>
  );
}
