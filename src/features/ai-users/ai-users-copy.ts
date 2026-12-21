/** Copy for the admin Users & usage page, by locale (same pattern as /ai). */
export function aiUsersCopy(locale: string) {
  if (locale === "en") {
    return {
      title: "Users & usage",
      description:
        "Every account's AI token usage and status. Banning revokes sign-ins at once and emails the reason you type.",
      search: "Search email or name",
      clearSearch: "Clear search",
      empty: "No users match.",
      loadError: "Could not load users. Retry.",
      retry: "Retry",
      providerEmail: "Email code",
      providerGithub: "GitHub",
      planLabel: (plan: string) =>
        plan === "go"
          ? "Go"
          : plan === "plus"
            ? "Plus"
            : plan === "pro"
              ? "Pro"
              : "Free",
      admin: "Admin",
      totalUsed: "All-time",
      lastActive: "Last active",
      neverActive: "—",
      usageUnknown: "Usage unavailable",
      banned: "Banned",
      normal: "Normal",
      banReasonPrefix: "Reason: ",
      ban: "Ban",
      unban: "Unban",
      banTitle: (who: string) => `Ban ${who}`,
      banHint:
        "The account is signed out everywhere and cannot sign in again. The login page shows the ban and this reason, and the same reason is emailed to the account.",
      reasonLabel: "Ban reason (required, shown to the user)",
      reasonPlaceholder: "e.g. Bulk sign-ups to bypass the quota",
      banConfirm: "Ban account",
      unbanTitle: (who: string) => `Unban ${who}`,
      unbanHint: "The account can sign in and use the AI service again.",
      unbanEmail: "Email the user about the unban",
      unbanConfirm: "Unban account",
      cancel: "Cancel",
      banDone: "Account banned",
      banDoneNoEmail: "Account banned (no usable email, notice skipped)",
      unbanDone: "Account unbanned",
      actionError: "That did not go through. Try again.",
      cannotBanAdmin: "Admins cannot be banned.",
      userNotFound: "That user no longer exists.",
      logTitle: "Ban log",
      logEmpty: "No ban or unban actions yet.",
      logBan: "banned",
      logUnban: "unbanned",
      logEmailed: "emailed",
      logNotEmailed: "no email",
      summary: (from: number, to: number, total: number) =>
        `${from}–${to} of ${total}`,
      prev: "Previous page",
      next: "Next page",
      pagination: "User pages",
    };
  }
  return {
    title: "用户与用量",
    description:
      "每个账号的 AI token 用量与状态。封禁会立即踢下线，并把你填的理由发邮件给对方。",
    search: "搜索邮箱或昵称",
    clearSearch: "清空搜索",
    empty: "没有符合的用户。",
    loadError: "用户列表加载失败，重试一下。",
    retry: "重试",
    providerEmail: "邮箱验证码",
    providerGithub: "GitHub",
    planLabel: (plan: string) =>
      plan === "go"
        ? "Go"
        : plan === "plus"
          ? "Plus"
          : plan === "pro"
            ? "Pro"
            : "免费版",
    admin: "管理员",
    totalUsed: "累计",
    lastActive: "最后活跃",
    neverActive: "—",
    usageUnknown: "用量读不到",
    banned: "已封禁",
    normal: "正常",
    banReasonPrefix: "理由：",
    ban: "封禁",
    unban: "解封",
    banTitle: (who: string) => `封禁 ${who}`,
    banHint:
      "封禁后该账号所有登录态立即失效、无法再登录；登录页会提示封禁和下面填的理由，同一份理由也会发邮件到账号邮箱。",
    reasonLabel: "封禁理由（必填，会显示给用户）",
    reasonPlaceholder: "比如：批量注册账号绕过额度",
    banConfirm: "确认封禁",
    unbanTitle: (who: string) => `解封 ${who}`,
    unbanHint: "解封后该账号可以重新登录并使用 AI 服务。",
    unbanEmail: "发邮件通知对方已解封",
    unbanConfirm: "确认解封",
    cancel: "取消",
    banDone: "已封禁",
    banDoneNoEmail: "已封禁（账号无可用邮箱，通知邮件已跳过）",
    unbanDone: "已解封",
    actionError: "操作没成功，再试一次。",
    cannotBanAdmin: "管理员不能被封禁。",
    userNotFound: "该用户已不存在。",
    logTitle: "封禁记录",
    logEmpty: "还没有封禁或解封操作。",
    logBan: "封禁了",
    logUnban: "解封了",
    logEmailed: "已发邮件",
    logNotEmailed: "未发邮件",
    summary: (from: number, to: number, total: number) =>
      `第 ${from}–${to} 个，共 ${total} 个`,
    prev: "上一页",
    next: "下一页",
    pagination: "用户分页",
  };
}
