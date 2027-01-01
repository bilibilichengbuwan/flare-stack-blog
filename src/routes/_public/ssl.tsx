import { createFileRoute } from "@tanstack/react-router";
import { SslPage } from "@/features/ssl/components/ssl-page";
import { AdsterraBanner } from "@/features/ads/components/adsterra-ads";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/ssl")({
  component: SslRoute,
  head: () => ({
    meta: [
      { title: m.ssl_title() },
      { name: "description", content: m.ssl_desc() },
    ],
  }),
});

function SslRoute() {
  return (
    <>
      <SslPage />
      <AdsterraBanner />
    </>
  );
}
