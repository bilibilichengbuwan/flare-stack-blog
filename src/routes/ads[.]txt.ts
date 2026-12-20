import { createFileRoute } from "@tanstack/react-router";
import { serverEnv } from "@/lib/env/server.env";

/** ads.txt: declares Google as the authorized seller once AdSense is set. */
export const Route = createFileRoute("/ads.txt")({
  server: {
    handlers: {
      GET: async ({ context }) => {
        const publisherId = serverEnv(context.env).ADSENSE_PUBLISHER_ID;
        const body = publisherId
          ? `google.com, ${publisherId}, DIRECT, f08c47fec0942fa0\n`
          : "# ads.txt: AdSense not configured yet\n";
        return new Response(body, {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
