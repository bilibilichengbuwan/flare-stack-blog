import { createFileRoute } from "@tanstack/react-router";
import { SslPage } from "@/features/ssl/components/ssl-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/ssl")({
  component: SslPage,
  head: () => ({
    meta: [
      { title: m.ssl_title() },
      { name: "description", content: m.ssl_desc() },
    ],
  }),
});
