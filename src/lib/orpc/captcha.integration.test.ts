import { call, os } from "@orpc/server";
import { createTestContext } from "tests/test-utils";
import { describe, expect, it, vi } from "vitest";
import { verifyCapToken, verifySlideToken } from "@/lib/captcha";
import type { ApiContext } from "./context";
import {
  captchaErrors,
  captchaMiddleware,
  captchaUnlessAdmin,
} from "./procedure";

vi.mock("@/lib/captcha", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/captcha")>()),
  captchaGate: () => ({
    mode: "enforce",
    secret: "test-secret-at-least-16-bytes",
  }),
  verifyCapToken: vi.fn(() => Promise.resolve(true)),
  verifySlideToken: vi.fn(() => Promise.resolve(true)),
}));

const base = os.$context<ApiContext>().errors(captchaErrors);
const always = base.use(captchaMiddleware("comment")).handler(() => "done");
const unlessAdmin = base
  .use(captchaUnlessAdmin("comment"))
  .handler(() => "done");

/** A request from someone with this role (null: signed out), with or without a token. */
function contextOf(role: "admin" | "user" | null, token?: string) {
  const test = createTestContext();
  return {
    ...test,
    env: { ...test.env, CAP_SECRET: "test-secret-at-least-16-bytes" } as Env,
    headers: new Headers(token ? { "X-Captcha-Token": token } : {}),
    getAuth: async () =>
      ({
        api: {
          getSession: async () =>
            role ? { user: { id: "someone", role } } : null,
        },
      }) as never,
  } satisfies ApiContext;
}

describe("the captcha check", () => {
  it("refuses a request without a token and passes one whose token verifies", async () => {
    await expect(
      call(always, undefined, { context: contextOf("admin") }),
    ).rejects.toMatchObject({
      code: "CAPTCHA_FAILED",
      data: { detail: "MISSING_TOKEN" },
    });
    await expect(
      call(always, undefined, { context: contextOf("user", "token") }),
    ).resolves.toBe("done");
  });

  it("does not challenge an Admin where the operation says so, and still challenges everyone else", async () => {
    vi.mocked(verifyCapToken).mockClear();
    await expect(
      call(unlessAdmin, undefined, { context: contextOf("admin") }),
    ).resolves.toBe("done");
    expect(verifyCapToken).not.toHaveBeenCalled();

    for (const role of ["user", null] as const)
      await expect(
        call(unlessAdmin, undefined, { context: contextOf(role) }),
      ).rejects.toMatchObject({ code: "CAPTCHA_FAILED" });
    await expect(
      call(unlessAdmin, undefined, { context: contextOf("user", "token") }),
    ).resolves.toBe("done");
  });

  it("requires the slider from datacenter networks", async () => {
    const context = contextOf("user", "token");
    context.headers.set("x-request-datacenter", "1");
    // No slide token at all: refused.
    await expect(call(always, undefined, { context })).rejects.toMatchObject({
      code: "CAPTCHA_FAILED",
    });
    context.headers.set("X-Slide-Token", "bad-slide-token");
    vi.mocked(verifySlideToken).mockResolvedValueOnce(false);
    await expect(call(always, undefined, { context })).rejects.toMatchObject({
      code: "CAPTCHA_FAILED",
    });
    context.headers.set("X-Slide-Token", "slide-token");
    vi.mocked(verifySlideToken).mockResolvedValue(true);
    vi.mocked(verifyCapToken).mockResolvedValue(true);
    await expect(call(always, undefined, { context })).resolves.toBe("done");
    expect(verifySlideToken).toHaveBeenCalled();
  });
});
