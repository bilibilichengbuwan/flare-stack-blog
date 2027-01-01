import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  captchaGate,
  isDatacenterNetwork,
  issueSlideChallenge,
  saveCapToken,
  slideTrajectoryPlausible,
  verifyCapToken,
  verifySlideSolution,
  verifySlideToken,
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

describe("isDatacenterNetwork", () => {
  it("flags known hosting/cloud ASNs and organizations", () => {
    expect(isDatacenterNetwork(24940, "Hetzner Online GmbH")).toBe(true);
    expect(isDatacenterNetwork(16509, "AMAZON-02")).toBe(true);
    expect(isDatacenterNetwork(99999, "Some VPS Hosting Ltd")).toBe(true);
    expect(isDatacenterNetwork(45102, "Alibaba (US) Technology")).toBe(true);
  });

  it("does not flag residential/mobile carriers or unknowns", () => {
    expect(isDatacenterNetwork(4134, "CHINANET-BACKBONE")).toBe(false);
    expect(isDatacenterNetwork(9808, "China Mobile")).toBe(false);
    expect(isDatacenterNetwork(4837, "China Unicom")).toBe(false);
    expect(isDatacenterNetwork(null, null)).toBe(false);
    expect(isDatacenterNetwork(undefined, "")).toBe(false);
  });
});

describe("cap tokens", () => {
  it("verifies once for its scope and then is spent", async () => {
    const env = fakeKvEnv();
    const tokenKey = `abc:${createHash("sha256").update("s3cret").digest("hex")}`;
    await saveCapToken(env, "login", tokenKey, Date.now() + 60_000);
    await expect(verifyCapToken(env, "abc:s3cret", "comment")).resolves.toBe(
      false,
    );
    await expect(verifyCapToken(env, "abc:s3cret", "login")).resolves.toBe(
      true,
    );
    await expect(verifyCapToken(env, "abc:s3cret", "login")).resolves.toBe(
      false,
    );
  });
});

describe("slider challenge", () => {
  const dragTo = (target: number) =>
    Array.from({ length: 12 }, (_, i) => ({
      x: (target * i) / 11 + (i % 3) * 0.004,
      t: i * 60,
    }));

  it("issues a token for an aligned, plausible drag; single-use", async () => {
    const env = fakeKvEnv();
    const issued = await issueSlideChallenge(SECRET, "login");
    const token = await verifySlideSolution(env, SECRET, {
      challenge: issued.challenge,
      scope: "login",
      finalX: issued.target,
      points: dragTo(issued.target),
    });
    expect(token).toBeTruthy();
    await expect(verifySlideToken(env, token ?? "", "login")).resolves.toBe(
      true,
    );
    await expect(verifySlideToken(env, token ?? "", "login")).resolves.toBe(
      false,
    );
    await expect(
      verifySlideSolution(env, SECRET, {
        challenge: issued.challenge,
        scope: "login",
        finalX: issued.target,
        points: dragTo(issued.target),
      }),
    ).resolves.toBeNull();
  });

  it("rejects misaligned, wrong-scope and teleported drags", async () => {
    const env = fakeKvEnv();
    const issued = await issueSlideChallenge(SECRET, "login");
    await expect(
      verifySlideSolution(env, SECRET, {
        challenge: issued.challenge,
        scope: "login",
        finalX: issued.target + 0.3,
        points: dragTo(issued.target + 0.3),
      }),
    ).resolves.toBeNull();
    await expect(
      verifySlideSolution(env, SECRET, {
        challenge: issued.challenge,
        scope: "comment",
        finalX: issued.target,
        points: dragTo(issued.target),
      }),
    ).resolves.toBeNull();
    await expect(
      verifySlideSolution(env, SECRET, {
        challenge: issued.challenge,
        scope: "login",
        finalX: issued.target,
        points: [
          { x: 0, t: 0 },
          { x: issued.target, t: 10 },
        ],
      }),
    ).resolves.toBeNull();
  });

  it("trajectory check rejects instant and single-jump drags", () => {
    expect(
      slideTrajectoryPlausible([
        { x: 0, t: 0 },
        { x: 0.7, t: 500 },
      ]),
    ).toBe(false);
    expect(
      slideTrajectoryPlausible(
        Array.from({ length: 8 }, (_, i) => ({ x: i / 10, t: i * 50 })),
      ),
    ).toBe(true);
  });
});
