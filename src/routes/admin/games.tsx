import { createFileRoute } from "@tanstack/react-router";
import { GamesAdminPage } from "@/features/games/components/games-admin-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/admin/games")({
  ssr: false,
  loader: () => ({ title: m.games_title() }),
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData?.title }],
  }),
  component: GamesAdminPage,
});
