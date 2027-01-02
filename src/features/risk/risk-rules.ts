/**
 * 风控规则表（纯逻辑，可单测）。
 *
 * 设计原则：阈值保守，只封明确滥用。正常用户输错几次密码、刷几次
 * 评论都不会碰到。计数只在「失败/滥用信号」发生时才记（Durable
 * Object 滑动窗口），普通请求零计数、零写库；只有触发封禁时才写
 * D1 一行封禁 + 一行事件。按最坏情况估算：一个 IP 一小时最多触发
 * 一次封禁写入，攻击流量再大，D1 写入也只随「被封主体数」增长，
 * 正常日子为 0，远低于免费额度 10 万行写/天。
 */

export type RiskRuleId =
  | "login-failure"
  | "captcha-failure"
  | "rate-limit-hit"
  | "comment-flood";

export interface RiskRule {
  id: RiskRuleId;
  /** 中文名，后台与封禁提示用。 */
  label: string;
  /** 滑动窗口（毫秒）。 */
  windowMs: number;
  /** 窗口内信号达到这个数就封。 */
  threshold: number;
  /** 封禁对象：IP 或账号。 */
  subject: "ip" | "user";
}

export const RISK_RULES: Record<RiskRuleId, RiskRule> = {
  // 一小时输错 20 次密码：正常人早去找回密码了，这是暴破。
  "login-failure": {
    id: "login-failure",
    label: "登录失败暴破",
    windowMs: 60 * 60 * 1000,
    threshold: 20,
    subject: "ip",
  },
  // 一小时人机验证失败 30 次：脚本在刷验证码接口。
  "captcha-failure": {
    id: "captcha-failure",
    label: "人机验证滥用",
    windowMs: 60 * 60 * 1000,
    threshold: 30,
    subject: "ip",
  },
  // 一小时撞限流 30 次：接口高频滥用（限流本身已拦，这里升级封禁）。
  "rate-limit-hit": {
    id: "rate-limit-hit",
    label: "接口高频滥用",
    windowMs: 60 * 60 * 1000,
    threshold: 30,
    subject: "ip",
  },
  // 10 分钟发 20 条评论：刷屏。评论本身限 10 条/分钟，
  // 正常讨论到不了这个量。
  "comment-flood": {
    id: "comment-flood",
    label: "评论刷屏",
    windowMs: 10 * 60 * 1000,
    threshold: 20,
    subject: "user",
  },
};

/** 分级封禁时长：初犯 1 小时，7 天内再犯 24 小时，三犯 7 天封顶。 */
export const BAN_LEVELS_MS = [
  60 * 60 * 1000,
  24 * 60 * 60 * 1000,
  7 * 24 * 60 * 60 * 1000,
] as const;

export const BAN_LEVEL_LABELS = ["1 小时", "24 小时", "7 天"] as const;

/** 近 7 天已有封禁次数 -> 本次等级（0 起）与时长。 */
export function banLevelFor(priorBansIn7d: number): {
  level: number;
  durationMs: number;
  label: string;
} {
  const level = Math.min(
    Math.max(0, Math.floor(priorBansIn7d)),
    BAN_LEVELS_MS.length - 1,
  );
  return {
    level,
    durationMs: BAN_LEVELS_MS[level]!,
    label: BAN_LEVEL_LABELS[level]!,
  };
}

export function shouldBan(rule: RiskRule, countInWindow: number): boolean {
  return countInWindow >= rule.threshold;
}
