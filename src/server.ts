import { WorkerEntrypoint } from "cloudflare:workers";
import handler from "@tanstack/react-start/server-entry";
import { applyWorkersCachePurge } from "@/features/cache/workers-cache";
import {
  applyWorkersCachePolicy,
  workersCacheRoute,
  type WorkersCachePurgeTarget,
} from "@/features/cache/workers-cache-policy";
import { postPopularityService } from "@/features/post-popularity/service/post-popularity.service";
import { getDb, withTidbRequestScope } from "@/lib/db";
import {
  applyLegacyWebViewHtml,
  isLegacyWebView,
} from "@/lib/http/legacy-webview";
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
    // One TiDB pool per request: Workers sockets belong to the
    // request that created them (see lib/db/tidb/client).
    return withTidbRequestScope(() => this.fetchScoped(request));
  }

  private async fetchScoped(request: Request) {
    const response = await paraglideMiddleware(request, () =>
      handler.fetch(request, {
        context: {
          env: this.env,
          executionCtx: this.ctx,
        },
      }),
    );
    // Old WebView kernels get a plain-CSS fallback and sign-in links to
    // the no-JS page. Their requests bypass the edge cache (see the
    // default handler), so this copy never reaches a modern browser.
    let finalResponse = response;
    const legacy = isLegacyWebView(request.headers.get("user-agent"));
    if (
      legacy &&
      (response.headers.get("Content-Type") ?? "").includes("text/html") &&
      new URL(request.url).pathname !== "/legacy-login"
    ) {
      const headers = new Headers(response.headers);
      headers.delete("Content-Length");
      finalResponse = new Response(
        applyLegacyWebViewHtml(await response.text()),
        { status: response.status, statusText: response.statusText, headers },
      );
    }
    // Security headers go on before the cache policy, so the copy the
    // edge cache stores carries them too.
    const policied = applyWorkersCachePolicy(
      request,
      applySecurityHeaders(request, finalResponse),
    );
    if (!legacy) return policied;
    // The fallback-styled copy is for this kernel only; no cache may keep it.
    const headers = new Headers(policied.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("CDN-Cache-Control", "no-store");
    headers.delete("Cache-Tag");
    return new Response(policied.body, {
      status: policied.status,
      statusText: policied.statusText,
      headers,
    });
  }

  async purgeCache(target: WorkersCachePurgeTarget) {
    const { cache } = await import("cloudflare:workers");
    await applyWorkersCachePurge(this.ctx.cache ?? cache, target);
  }
}

export default {
  async fetch(request, env, ctx) {
    return withTidbRequestScope(() => defaultFetch(request, env, ctx));
  },
  async queue(batch, env, ctx) {
    return withTidbRequestScope(() => handleQueueBatch(batch, env, ctx));
  },
  async scheduled(controller, env, ctx) {
    return withTidbRequestScope(() => scheduled(controller, env, ctx));
  },
} satisfies ExportedHandler<Env>;

async function defaultFetch(request: Request, env: Env, ctx: ExecutionContext) {
  // ACME HTTP-01 validation for blog-issued certificates.
  const acmeMatch = new URL(request.url).pathname.match(
    /^\/\.well-known\/acme-challenge\/([A-Za-z0-9_-]{16,})$/,
  );
  if (acmeMatch && request.method === "GET") {
    const { serveAcmeHttpChallenge } =
      await import("@/features/ssl/acme.server");
    const challenge = await serveAcmeHttpChallenge(env, acmeMatch[1]);
    if (challenge) return challenge;
    return new Response("challenge not found", { status: 404 });
  }
  // Scanner probes would each cost an SSR render, so answer them here.
  if (!isRoutedPath(new URL(request.url).pathname)) {
    return applySecurityHeaders(request, probeNotFoundResponse(request));
  }
  // Old kernels cannot run the sign-in bundle; send them to the no-JS
  // page, and keep their (fallback-styled) pages out of the edge cache.
  const legacy = isLegacyWebView(request.headers.get("user-agent"));
  if (legacy && new URL(request.url).pathname === "/login") {
    const target = new URL("/legacy-login", request.url);
    const redirectTo = new URL(request.url).searchParams.get("redirectTo");
    if (redirectTo) target.searchParams.set("redirectTo", redirectTo);
    return applySecurityHeaders(
      request,
      new Response(null, {
        status: 302,
        headers: { Location: target.pathname + target.search },
      }),
    );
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
  if (legacy || route.cache === "bypass") {
    // A Theme preview: neither read from the cache nor stored in it.
    return app.fetch(forwarded, { cache: "no-store" });
  }
  return app.fetch(forwarded, {
    cf: { cacheKey: route.cacheKey },
  });
}

async function scheduled(
  _controller: ScheduledController,
  env: Env,
  ctx: ExecutionContext,
) {
  const result = await postPopularityService.sync({
    env,
    db: getDb(env),
    executionCtx: ctx,
  });
  if (result.error) throw new Error("Post popularity sync failed");
  // Hosting custom-domain SSL: poll issuance, renew before expiry.
  const { runSslMaintenance } =
    await import("@/features/hosting/hosting-ssl.server");
  const { originChallenge } = await import("@/features/hosting/hosting.server");
  await runSslMaintenance(env, (slug, token, content) =>
    originChallenge(env, slug, token, content),
  );
  // Free SSL ACME orders: purge expired/invalid/stale records.
  const { runAcmeCleanup } = await import("@/features/ssl/acme.server");
  await runAcmeCleanup(env).catch(() => undefined);
  // OAuth reclaim: sync plan_suspended for apps whose owner's
  // Plus/Pro lapsed (past the 7-day grace) or downgraded.
  const { runOAuthPlanMaintenance } =
    await import("@/features/oauth/oauth.server");
  await runOAuthPlanMaintenance(env);
  // Billing: sweep expired pending orders.
  const { runBillingOrderMaintenance } =
    await import("@/features/billing/billing.server");
  await runBillingOrderMaintenance(env);
}
