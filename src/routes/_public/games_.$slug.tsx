import { createFileRoute } from "@tanstack/react-router";
import { GamePage } from "@/features/games/components/game-page";
import { gameBySlug, gameText } from "@/features/games/games-data";
import { m } from "@/paraglide/messages";
import { getLocale } from "@/paraglide/runtime";

export const Route = createFileRoute("/_public/games_/$slug")({
  component: GameRoute,
  head: ({ params }) => {
    const game = gameBySlug(params.slug);
    if (!game) {
      return { meta: [{ title: m.games_title() }] };
    }
    const text = gameText(game, getLocale());
    return {
      meta: [
        { title: `${text.name} · ${m.games_title()}` },
        { name: "description", content: text.line },
      ],
    };
  },
});

function GameRoute() {
  const { slug } = Route.useParams();
  return <GamePage slug={slug} />;
}
