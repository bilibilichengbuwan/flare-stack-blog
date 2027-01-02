import { describe, expect, it } from "vitest";
import { RISK_RULES, banLevelFor, shouldBan } from "./risk-rules";

describe("risk rules", () => {
  it("thresholds are conservative", () => {
    expect(RISK_RULES["login-failure"].threshold).toBe(20);
    expect(RISK_RULES["captcha-failure"].threshold).toBe(30);
    expect(RISK_RULES["rate-limit-hit"].threshold).toBe(30);
    expect(RISK_RULES["comment-flood"].threshold).toBe(20);
  });

  it("bans only at threshold", () => {
    const rule = RISK_RULES["login-failure"];
    expect(shouldBan(rule, 19)).toBe(false);
    expect(shouldBan(rule, 20)).toBe(true);
  });

  it("escalates 1h -> 24h -> 7d and caps", () => {
    expect(banLevelFor(0).label).toBe("1 小时");
    expect(banLevelFor(1).label).toBe("24 小时");
    expect(banLevelFor(2).label).toBe("7 天");
    expect(banLevelFor(9).label).toBe("7 天");
  });
});
