import { env } from "cloudflare:workers";
import { createMockAdminSession, seedUser } from "tests/test-utils";
import { describe, expect, it, vi } from "vitest";
import { getAuth } from "@/lib/auth/auth.server";
import { getDb } from "@/lib/db";
import { handleUserOAuthApps } from "@/features/oauth/oauth.server";
import { handleBilling, resolvePlanBenefits } from "./billing.server";

// Subscriptions against the test D1: owner-set default prices, payment
// closed (no payment channel), admin manual grant, and the OAuth
// app allowance that comes with Plus.

const db = getDb(env);
const ORIGIN = "http://localhost:3000";

async function signIn(id: string, role: string | null = null): Promise<string> {
  const email = `${id}@example.com`;
  await seedUser(db, {
    ...createMockAdminSession().user,
    id,
    email,
    name: `用户${id}`,
    role,
  });
  const queueSend = vi.spyOn(env.QUEUE, "send").mockResolvedValue({
    metadata: { metrics: { backlogBytes: 0, backlogCount: 0 } },
  });
  const auth = getAuth({ db, env });
  await auth.api.sendVerificationOTP({ body: { email, type: "sign-in" } });
  const message = queueSend.mock.calls.at(-1)?.[0] as {
    data: { html: string };
  };
  const otp = /letter-spacing:8px[^>]*>(\d{6})</.exec(message.data.html)?.[1];
  if (!otp) throw new Error("No Sign-in Code in the queued email");
  const { headers } = await auth.api.signInEmailOTP({
    body: { email, otp },
    returnHeaders: true,
  });
  return headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

describe("billing", () => {
  it("publishes the owner-set annual prices with payment closed", async () => {
    const response = await handleBilling(
      new Request(`${ORIGIN}/api/billing/plans`),
      env,
    );
    const body = (await response.json()) as {
      paymentOpen: boolean;
      plans: {
        go: {
          priceCents: number;
          oauthApps: number | null;
          hosting: { sites: number };
        };
        plus: { priceCents: number; hosting: { sites: number } };
        pro: { priceCents: number; oauthApps: number | null };
      };
    };
    expect(body.paymentOpen).toBe(false);
    expect(body.plans.go.priceCents).toBe(10);
    expect(body.plans.go.oauthApps).toBe(1);
    expect(body.plans.go.hosting.sites).toBe(2);
    expect(body.plans.plus.priceCents).toBe(149);
    expect(body.plans.plus.hosting.sites).toBe(5);
    expect(body.plans.pro.priceCents).toBe(224);
    expect(body.plans.pro.oauthApps).toBeNull();
  });

  it("marks mainland visitors region-blocked from the stamped country header", async () => {
    // In production `request.cf` is lost on the hop into the App
    // entrypoint; the entry handler stamps x-request-country instead.
    for (const [country, blocked] of [
      ["CN", true],
      ["HK", false],
      ["US", false],
    ] as const) {
      const response = await handleBilling(
        new Request(`${ORIGIN}/api/billing/plans`, {
          headers: { "x-request-country": country },
        }),
        env,
      );
      expect(response.headers.get("cache-control")).toContain("no-store");
      const body = (await response.json()) as { regionBlocked: boolean };
      expect(body.regionBlocked).toBe(blocked);
    }
  });

  it("refuses checkout for mainland-China IPs and waitlists idempotently", async () => {
    const cookie = await signIn("billing-buyer");
    const request = new Request(`${ORIGIN}/api/billing/checkout`, {
      method: "POST",
      headers: { cookie, origin: ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ plan: "plus" }),
    });
    Object.defineProperty(request, "cf", { value: { country: "CN" } });
    const response = await handleBilling(request, env);
    expect(response.status).toBe(403);
    const body = (await response.json()) as { code?: string };
    expect(body.code).toBe("REGION_BLOCKED");

    for (let i = 0; i < 2; i++) {
      const joined = await handleBilling(
        new Request(`${ORIGIN}/api/billing/waitlist`, {
          method: "POST",
          headers: { origin: ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ email: "waiter@example.com" }),
        }),
        env,
      );
      expect(joined.status).toBe(200);
    }
    const bad = await handleBilling(
      new Request(`${ORIGIN}/api/billing/waitlist`, {
        method: "POST",
        headers: { origin: ORIGIN, "content-type": "application/json" },
        body: JSON.stringify({ email: "not-an-email" }),
      }),
      env,
    );
    expect(bad.status).toBe(400);
  });

  it("admin grant gives Plus benefits; OAuth apps start pending, capped at 2", async () => {
    const adminCookie = await signIn("billing-admin", "admin");
    const userCookie = await signIn("billing-plus-user");

    // Free: no OAuth app creation.
    const freeCreate = await handleUserOAuthApps(
      new Request(`${ORIGIN}/api/oauth/apps`, {
        method: "POST",
        headers: { cookie: userCookie, "content-type": "application/json" },
        body: JSON.stringify({
          clientId: "free-app",
          name: "Free App",
          redirectUris: ["https://example.com/callback"],
          scopes: ["profile"],
        }),
      }),
      env,
    );
    expect(freeCreate.status).toBe(403);

    const grant = await handleBilling(
      new Request(`${ORIGIN}/api/billing/admin/grant`, {
        method: "POST",
        headers: {
          cookie: adminCookie,
          origin: ORIGIN,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          email: "billing-plus-user@example.com",
          plan: "plus",
          days: 365,
        }),
      }),
      env,
    );
    expect(grant.status).toBe(200);

    const benefits = await resolvePlanBenefits(env, "billing-plus-user");
    expect(benefits.plan).toBe("plus");
    expect(benefits.hosting.sites).toBe(5);
    expect(benefits.hosting.fileBytes).toBe(20 * 1024 * 1024);
    expect(benefits.hosting.dbBytes).toBe(10 * 1024 * 1024);
    expect(benefits.oauthApps).toBe(2);
    expect(benefits.fastModeration).toBe(true);

    for (const clientId of ["plus-app-1", "plus-app-2"]) {
      const created = await handleUserOAuthApps(
        new Request(`${ORIGIN}/api/oauth/apps`, {
          method: "POST",
          headers: { cookie: userCookie, "content-type": "application/json" },
          body: JSON.stringify({
            clientId,
            name: clientId,
            redirectUris: ["https://example.com/callback"],
            scopes: ["profile"],
          }),
        }),
        env,
      );
      expect(created.status).toBe(200);
      const body = (await created.json()) as {
        app: { status: string; ownerUserId: string };
      };
      expect(body.app.status).toBe("pending");
      expect(body.app.ownerUserId).toBe("billing-plus-user");
    }
    const third = await handleUserOAuthApps(
      new Request(`${ORIGIN}/api/oauth/apps`, {
        method: "POST",
        headers: { cookie: userCookie, "content-type": "application/json" },
        body: JSON.stringify({
          clientId: "plus-app-3",
          name: "plus-app-3",
          redirectUris: ["https://example.com/callback"],
          scopes: ["profile"],
        }),
      }),
      env,
    );
    expect(third.status).toBe(403);
  });
});
