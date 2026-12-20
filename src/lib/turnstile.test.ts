import { afterEach, describe, expect, it, vi } from "vitest";
import { turnstileGate, verifyTurnstileToken } from "./turnstile";

function envOf(overrides: Record<string, unknown> = {}): Env {
  return {
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret",
    BETTER_AUTH_URL: "https://www.example.com",
    GITHUB_CLIENT_ID: "id",
    GITHUB_CLIENT_SECRET: "secret",
    DOMAIN: "www.example.com",
    ...overrides,
  } as unknown as Env;
}

describe("turnstileGate", () => {
  it("enforces when a secret is configured", () => {
    expect(
      turnstileGate(envOf({ TURNSTILE_SECRET_KEY: "s", ENVIRONMENT: "prod" })),
    ).toEqual({ mode: "enforce", secretKey: "s" });
  });

  it("fails closed in production without a secret", () => {
    expect(turnstileGate(envOf({ ENVIRONMENT: "prod" }))).toEqual({
      mode: "misconfigured",
    });
    // ENVIRONMENT unset counts as production, like isNotInProduction.
    expect(turnstileGate(envOf())).toEqual({ mode: "misconfigured" });
  });

  it("is off in dev/test without a secret", () => {
    expect(turnstileGate(envOf({ ENVIRONMENT: "dev" }))).toEqual({
      mode: "off",
    });
    expect(turnstileGate(envOf({ ENVIRONMENT: "test" }))).toEqual({
      mode: "off",
    });
  });

  it("honours the TURNSTILE_ENFORCE switch both ways", () => {
    expect(
      turnstileGate(
        envOf({
          ENVIRONMENT: "prod",
          TURNSTILE_SECRET_KEY: "s",
          TURNSTILE_ENFORCE: "off",
        }),
      ),
    ).toEqual({ mode: "off" });
    expect(
      turnstileGate(envOf({ ENVIRONMENT: "dev", TURNSTILE_ENFORCE: "on" })),
    ).toEqual({ mode: "misconfigured" });
  });
});

describe("verifyTurnstileToken", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubSiteverify(body: unknown) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(body)),
    );
  }

  it("passes a token minted for an expected hostname", async () => {
    stubSiteverify({ success: true, hostname: "www.example.com" });
    await expect(
      verifyTurnstileToken({
        secretKey: "s",
        token: "t",
        expectedHostnames: ["www.example.com", undefined],
      }),
    ).resolves.toMatchObject({ success: true });
  });

  it("rejects a token minted for another hostname", async () => {
    stubSiteverify({ success: true, hostname: "other.example.com" });
    const result = await verifyTurnstileToken({
      secretKey: "s",
      token: "t",
      expectedHostnames: ["www.example.com"],
    });
    expect(result.success).toBe(false);
    expect(result["error-codes"]).toContain("hostname-mismatch");
  });

  it("fails closed when siteverify is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    await expect(
      verifyTurnstileToken({ secretKey: "s", token: "t" }),
    ).resolves.toMatchObject({ success: false });
  });
});
