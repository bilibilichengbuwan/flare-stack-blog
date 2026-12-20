import { WorkerEntrypoint } from "cloudflare:workers";
import handler from "@tanstack/react-start/server-entry";
import { applyWorkersCachePurge } from "@/features/cache/workers-cache";
import {
  applyWorkersCachePolicy,
  workersCacheRoute,
  type WorkersCachePurgeTarget,
} from "@/features/cache/workers-cache-policy";
import { postPopularityService } from "@/features/post-popularity/service/post-popularity.service";
import { getDb } from "@/lib/db";
import { stampRequestCountry } from "@/lib/http/request-country";
import { applySecurityHeaders } from "@/lib/http/security-headers";
import { isRoutedPath, probeNotFoundResponse } from "@/lib/probe-404";
import { handleQueueBatch } from "@/lib/queue/queue.handler";
import { extractLocaleFromRequest } from "@/paraglide/runtime";
import { paraglideMiddleware } from "@/paraglide/server";

export { PostPublisher } from "@/lib/do/post-publisher";
export { RateLimiter } from "@/lib/do/rate-limiter";
export { AiStoreRelay } from "@/lib/do/ai-store-relay";

declare module "@tanstack/react-start" {
  interface Register {
    server: {
      requestContext: {
        env: Env;
        executionCtx: ExecutionContext<unknown>;
      };
    };
  }
}

type AppProps = {
  locale: string;
};

export class App extends WorkerEntrypoint<Env, AppProps> {
  async fetch(request: Request) {
    const response = await paraglideMiddleware(request, () =>
      handler.fetch(request, {
        context: {
          env: this.env,
          executionCtx: this.ctx,
        },
      }),
    );
    // Security headers go on before the cache policy, so the copy the
    // edge cache stores carries them too.
    return applyWorkersCachePolicy(
      request,
      applySecurityHeaders(request, response),
    );
  }

  async purgeCache(target: WorkersCachePurgeTarget) {
    const { cache } = await import("cloudflare:workers");
    await applyWorkersCachePurge(this.ctx.cache ?? cache, target);
  }
}

export default {
  async fetch(request, _env, ctx) {
    // Scanner probes would each cost an SSR render, so answer them here.
    if (!isRoutedPath(new URL(request.url).pathname)) {
      return applySecurityHeaders(request, probeNotFoundResponse(request));
    }
    const locale = extractLocaleFromRequest(request);
    const app = ctx.exports.App({ props: { locale } });
    // The locale rides in the cache key: it comes from a cookie or
    // Accept-Language, not the URL, so one language must not be served
    // from the other language's cached copy.
    const route = workersCacheRoute(request, __BUILD_ID__, locale);
    // `request.cf` (incl. the visitor country) does not survive the
    // hop into the App entrypoint; stamp the country into a header
    // here, where the edge geography is still attached. Geo-dependent
    // responses (/pricing, /api/billing/*) are private/no-store, so
    // this never mixes mainland and overseas cache entries.
    const forwarded = stampRequestCountry(route.request, request);
    if (route.cache === "bypass") {
      // A Theme preview: neither read from the cache nor stored in it.
      return app.fetch(forwarded, { cache: "no-store" });
    }
    return app.fetch(forwarded, {
      cf: { cacheKey: route.cacheKey },
    });
  },
  async queue(batch, env, ctx) {
    await handleQueueBatch(batch, env, ctx);
  },
  async scheduled(_controller, env, ctx) {
    const result = await postPopularityService.sync({
      env,
      db: getDb(env),
      executionCtx: ctx,
    });
    if (result.error) throw new Error("Post popularity sync failed");
    // Hosting custom-domain SSL: poll issuance, renew before expiry.
    const { runSslMaintenance } =
      await import("@/features/hosting/hosting-ssl.server");
    const { originChallenge } =
      await import("@/features/hosting/hosting.server");
    await runSslMaintenance(env, (slug, token, content) =>
      originChallenge(env, slug, token, content),
    );
    // OAuth reclaim: sync plan_suspended for apps whose owner's
    // Plus/Pro lapsed (past the 7-day grace) or downgraded.
    const { runOAuthPlanMaintenance } =
      await import("@/features/oauth/oauth.server");
    await runOAuthPlanMaintenance(env);
    // Billing: sweep expired pending orders.
    const { runBillingOrderMaintenance } =
      await import("@/features/billing/billing.server");
    await runBillingOrderMaintenance(env);
  },
} satisfies ExportedHandler<Env>;
