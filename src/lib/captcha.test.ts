import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  CAP_TOKEN_MAX_USES,
  captchaGate,
  saveCapToken,
  verifyCapToken,
} from "./captcha";

const SECRET = "test-secret-at-least-16-bytes";

function envOf(overrides: Record<string, unknown> = {}): Env {
  return {
    BETTER_AUTH_SECRET: "x".repeat(64),
    BETTER_AUTH_URL: "https://www.example.com",
    GITHUB_CLIENT_ID: "id",
    GITHUB_CLIENT_SECRET: "secret",
    DOMAIN: "www.example.com",
    ...overrides,
  } as unknown as Env;
}

function fakeKvEnv(): Env {
  const store = new Map<string, string>();
  return envOf({
    KV: {
      get: async (key: string) => store.get(key) ?? null,
      put: async (key: string, value: string) => {
        store.set(key, value);
      },
      delete: async (key: string) => {
        store.delete(key);
      },
    },
  });
}

describe("captchaGate", () => {
  it("enforces when a long enough secret is configured", () => {
    expect(
      captchaGate(envOf({ CAP_SECRET: SECRET, ENVIRONMENT: "prod" })),
    ).toEqual({ mode: "enforce", secret: SECRET });
  });

  it("fails closed in production without a secret, or with a short one", () => {
    expect(captchaGate(envOf({ ENVIRONMENT: "prod" }))).toEqual({
      mode: "misconfigured",
    });
    expect(captchaGate(envOf())).toEqual({ mode: "misconfigured" });
    expect(
      captchaGate(envOf({ CAP_SECRET: "short", ENVIRONMENT: "prod" })),
    ).toEqual({ mode: "misconfigured" });
  });

  it("is off in dev/test without a secret", () => {
    expect(captchaGate(envOf({ ENVIRONMENT: "dev" }))).toEqual({
      mode: "off",
    });
    expect(captchaGate(envOf({ ENVIRONMENT: "test" }))).toEqual({
      mode: "off",
    });
  });

  it("honours the CAP_ENFORCE switch both ways", () => {
    expect(
      captchaGate(
        envOf({ ENVIRONMENT: "prod", CAP_SECRET: SECRET, CAP_ENFORCE: "off" }),
      ),
    ).toEqual({ mode: "off" });
    expect(
      captchaGate(envOf({ ENVIRONMENT: "dev", CAP_ENFORCE: "on" })),
    ).toEqual({ mode: "misconfigured" });
  });
});

describe("cap tokens", () => {
  it("covers a few submissions for its scope, then is spent", async () => {
    const env = fakeKvEnv();
    const tokenKey = `abc:${createHash("sha256").update("s3cret").digest("hex")}`;
    await saveCapToken(env, "login", tokenKey, Date.now() + 60_000);
    // Wrong scope never counts against the token.
    await expect(verifyCapToken(env, "abc:s3cret", "comment")).resolves.toBe(
      false,
    );
    // One solve covers the submit, a correction and a resend...
    for (let i = 0; i < CAP_TOKEN_MAX_USES; i++) {
      await expect(verifyCapToken(env, "abc:s3cret", "login")).resolves.toBe(
        true,
      );
    }
    // ...but not an open-ended pass.
    await expect(verifyCapToken(env, "abc:s3cret", "login")).resolves.toBe(
      false,
    );
  });
});
