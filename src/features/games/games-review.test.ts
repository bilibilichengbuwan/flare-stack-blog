import { describe, expect, it } from "vitest";
import {
  GAME_CSP,
  extractGameText,
  injectStorageShim,
  prescreenGame,
  validateSubmission,
} from "./games.server";

const GAME =
  "<html><body><canvas></canvas><script>let s=0;</script></body></html>";

describe("prescreenGame", () => {
  it("passes a plain game", () => {
    expect(prescreenGame(GAME, "跳一跳", "点屏幕跳跃")).toEqual({
      verdict: "pass",
    });
  });

  it("rejects gambling pitches hidden in script strings", () => {
    const html = `<html><script>const t="真人博彩下注";</script></html>`;
    expect(prescreenGame(html, "游戏", "好玩").verdict).toBe("reject");
  });

  it("sends password inputs to manual review", () => {
    const html = `<html><body><input type="password"></body></html>`;
    expect(prescreenGame(html, "游戏", "好玩").verdict).toBe("pending");
  });

  it("sends external form posts and meta refresh to manual review", () => {
    expect(
      prescreenGame(
        `<form action="https://evil.example/collect"></form>`,
        "游戏",
        "好玩",
      ).verdict,
    ).toBe("pending");
    expect(
      prescreenGame(
        `<meta http-equiv="refresh" content="0;url=https://evil.example">`,
        "游戏",
        "好玩",
      ).verdict,
    ).toBe("pending");
  });

  it("sends money pitches to manual review", () => {
    expect(prescreenGame(GAME, "红包雨", "充值提现").verdict).toBe("pending");
  });
});

describe("validateSubmission", () => {
  it("accepts a normal submission", () => {
    const checked = validateSubmission({
      name: "跳一跳",
      line: "点屏幕跳跃",
      html: GAME,
    });
    expect(typeof checked).toBe("object");
  });

  it("rejects oversize, empty and non-html", () => {
    expect(
      validateSubmission({ name: "x", line: "y", html: "a".repeat(2_200_000) }),
    ).toContain("2MB");
    expect(validateSubmission({ name: "", line: "y", html: GAME })).toContain(
      "游戏名",
    );
    expect(
      validateSubmission({ name: "x", line: "y", html: "just text" }),
    ).toContain("HTML");
  });
});

describe("isolation", () => {
  it("CSP sandboxes without same-origin and locks forms", () => {
    expect(GAME_CSP).toContain("sandbox allow-scripts");
    expect(GAME_CSP).not.toContain("allow-same-origin");
    expect(GAME_CSP).toContain("form-action 'none'");
    expect(GAME_CSP).toContain("base-uri 'none'");
  });

  it("storage shim is injected into head", () => {
    const out = injectStorageShim("<html><head><title>x</title></head></html>");
    expect(out.indexOf("localStorage")).toBeLessThan(out.indexOf("<title>"));
    expect(injectStorageShim("<canvas></canvas>")).toContain("localStorage");
  });

  it("visible text drops script bodies", () => {
    expect(
      extractGameText("<p>开始游戏</p><script>var secret=1;</script>"),
    ).toBe("开始游戏");
  });
});
