import { createFileRoute } from "@tanstack/react-router";
import { serverEnv } from "@/lib/env/server.env";
import { enforceIpRateLimit } from "@/lib/http/rate-limit";
import { umamiSendRequest } from "@/lib/http/umami-send";

export const Route = createFileRoute("/api/send")({
  server: {
    handlers: {
      // POST only: the tracker never sends anything else, and other methods
      // must not reach the Umami instance through this proxy.
      POST: async ({ request, context }) => {
        const { UMAMI_SRC: umamiSrc, UMAMI_WEBSITE_ID: websiteId } = serverEnv(
          context.env,
        );
        // Without the configured website id there is nothing to check an
        // event against, so the proxy stays closed rather than relaying
        // events for arbitrary websites on the instance.
        if (!umamiSrc || !websiteId) {
          return new Response("Not Found", { status: 404 });
        }
        const limited = await enforceIpRateLimit(request, {
          capacity: 60,
          interval: "1m",
          key: "umami:send:1m",
        });
        if (limited) return limited;
        const sendUrl = new URL("/api/send", umamiSrc).toString();
        const forwarded = await umamiSendRequest(request, sendUrl, websiteId);
        return forwarded instanceof Response ? forwarded : fetch(forwarded);
      },
    },
  },
});
