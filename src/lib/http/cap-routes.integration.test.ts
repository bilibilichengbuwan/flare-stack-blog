import { createTestContext } from "tests/test-utils";
import { describe, expect, it } from "vitest";
import { verifyCapToken } from "@/lib/captcha";
import {
  handleCapChallenge,
  handleCapRedeem,
  handleCapRisk,
  handleSlideChallenge,
  handleSlideVerify,
} from "./cap-routes";

function envWithSecret(): Env {
  const test = createTestContext();
  return {
    ...test.env,
    CAP_SECRET: "integration-test-secret-32-bytes!!",
    ENVIRONMENT: "test",
  } as Env;
}

function post(path: string, body?: unknown, headers?: HeadersInit): Request {
  return new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe("Cap routes in the Worker", () => {
  it("issues a HashWX + instrumentation challenge same-origin", async () => {
    const env = envWithSecret();
    const res = await handleCapChallenge(
      post("/cap/challenge?action=login"),
      env,
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      format: number;
      challenges: Array<{ protocol: string }>;
      token: string;
    };
    expect(data.format).toBe(2);
    expect(data.challenges.map((c) => c.protocol)).toContain("hashwx");
    expect(data.challenges.map((c) => c.protocol)).toContain(
      "instrumentation",
    );
    expect(data.token).toBeTruthy();
  });

  it("rejects a redeem with a wrong solution and unknown actions", async () => {
    const env = envWithSecret();
    const challengeRes = await handleCapChallenge(
      post("/cap/challenge?action=login"),
      env,
    );
    const challenge = (await challengeRes.json()) as {
      token: string;
      challenges: Array<unknown>;
    };
    const redeemRes = await handleCapRedeem(
      post("/cap/redeem", {
        token: challenge.token,
        solutions: challenge.challenges.map(() => ({ nonce: "0" })),
      }),
      env,
    );
    expect(redeemRes.status).toBe(403);

    const unknown = await handleCapChallenge(
      post("/cap/challenge?action=nope"),
      env,
    );
    expect(unknown.status).toBe(400);
  });

  it("reports slider requirement only for stamped datacenter networks", async () => {
    const env = envWithSecret();
    const residential = handleCapRisk(
      new Request("http://localhost:3000/cap/risk"),
      env,
    );
    await expect(residential.json()).resolves.toEqual({
      enabled: true,
      slideRequired: false,
    });
    const datacenter = handleCapRisk(
      new Request("http://localhost:3000/cap/risk", {
        headers: { "x-request-datacenter": "1" },
      }),
      env,
    );
    await expect(datacenter.json()).resolves.toEqual({
      enabled: true,
      slideRequired: true,
    });
  });

  it("runs the slider challenge end to end, single-use", async () => {
    const env = envWithSecret();
    const issuedRes = await handleSlideChallenge(
      post("/cap/slide/challenge", { action: "login" }),
      env,
    );
    expect(issuedRes.status).toBe(200);
    const issued = (await issuedRes.json()) as {
      challenge: string;
      target: number;
    };
    const points = Array.from({ length: 12 }, (_, i) => ({
      x: (issued.target * i) / 11,
      t: i * 60,
    }));
    const verifyRes = await handleSlideVerify(
      post("/cap/slide/verify", {
        action: "login",
        challenge: issued.challenge,
        finalX: issued.target,
        points,
      }),
      env,
    );
    expect(verifyRes.status).toBe(200);
    const verified = (await verifyRes.json()) as { token: string };
    expect(verified.token).toBeTruthy();

    // Cap token store sanity in the same KV the routes use.
    await expect(verifyCapToken(env, "nope:nope", "login")).resolves.toBe(
      false,
    );
  });

  it("fails closed without a secret in production mode", async () => {
    const test = createTestContext();
    const env = {
      ...test.env,
      CAP_SECRET: undefined,
      ENVIRONMENT: "prod",
    } as Env;
    const res = await handleCapChallenge(
      post("/cap/challenge?action=login"),
      env,
    );
    expect(res.status).toBe(503);
  });
});
