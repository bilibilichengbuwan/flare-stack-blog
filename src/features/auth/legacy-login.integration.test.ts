import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { handleLegacyLogin } from "./legacy-login.server";

function formRequest(fields: Record<string, string>): Request {
  return new Request("http://localhost:3000/legacy-login", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "cf-connecting-ip": "203.0.113.77",
      Origin: "http://localhost:3000",
    },
    body: new URLSearchParams(fields).toString(),
  });
}

describe("legacy sign-in", () => {
  it("emails a code and signs in without any JavaScript", async () => {
    const queueSend = vi.spyOn(env.QUEUE, "send").mockResolvedValue({
      metadata: { metrics: { backlogBytes: 0, backlogCount: 0 } },
    });

    // Pin the image-captcha digits to 1234; the code itself is only in
    // the SVG strokes and the HMAC, never as page text.
    const random = vi
      .spyOn(Math, "random")
      .mockReturnValueOnce(0.1)
      .mockReturnValueOnce(0.2)
      .mockReturnValueOnce(0.3)
      .mockReturnValueOnce(0.4)
      .mockReturnValue(0.5);
    const page = await handleLegacyLogin(
      new Request("http://localhost:3000/legacy-login"),
      env,
    );
    random.mockRestore();
    const html = await page.text();
    expect(html).toContain("<svg");
    expect(html).not.toContain("1234");
    const token = /name="captchaToken" value="([^"]+)"/.exec(html)?.[1];
    if (!token) throw new Error("No captcha on the page");
    const answer = "1234";

    const sent = await handleLegacyLogin(
      formRequest({
        step: "send",
        email: "legacy@example.com",
        captcha: answer,
        captchaToken: token,
        redirectTo: "/post/hello",
      }),
      env,
    );
    expect(await sent.text()).toContain("输入验证码");

    const message = queueSend.mock.calls.at(-1)?.[0] as {
      data: { html: string };
    };
    const code = /letter-spacing:8px[^>]*>(\d{6})</.exec(
      message.data.html,
    )?.[1];
    if (!code) throw new Error("No Sign-in Code in the queued email");

    const signedIn = await handleLegacyLogin(
      formRequest({
        step: "verify",
        email: "legacy@example.com",
        code,
        redirectTo: "/post/hello",
      }),
      env,
    );
    expect(signedIn.status).toBe(303);
    expect(signedIn.headers.get("Location")).toBe("/post/hello");
    expect(signedIn.headers.getSetCookie().join(";")).toContain("better-auth");
  });

  it("refuses a wrong captcha answer", async () => {
    const page = await handleLegacyLogin(
      new Request("http://localhost:3000/legacy-login"),
      env,
    );
    const token = /name="captchaToken" value="([^"]+)"/.exec(
      await page.text(),
    )?.[1];
    if (!token) throw new Error("No captcha on the page");

    const refused = await handleLegacyLogin(
      formRequest({
        step: "send",
        email: "legacy2@example.com",
        captcha: "9999",
        captchaToken: token,
        redirectTo: "/",
      }),
      env,
    );
    expect(await refused.text()).toContain("图片验证码不对");
  });
});
