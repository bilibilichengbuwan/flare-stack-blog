import { AI_PLANS, AI_QUOTA_WINDOWS } from "@/features/ai/ai-models";
import { effectivePlan } from "@/features/billing/billing-core";
import * as AiUsersRepo from "@/features/ai-users/data/ai-users.data";
import { getRateLimiter } from "@/lib/do/rate-limiter-binding";
import { err, ok } from "@/lib/errors";

const CONTACT_EMAIL = "chengbuwan@chengbuwan.com";
const SITE = "https://www.chengbuwan.com";

/**
 * AI quota windows are the same on every plan (paid plans carry no AI
 * allowance), so usage always reads against the free windows. The plan
 * shown per user comes from user_plan via effectivePlan.
 */
const QUOTA_PLAN = "free" as const;

async function usageOf(userId: string) {
  try {
    const limiter = await getRateLimiter(`ai-quota:${userId}`);
    const windows = (AI_PLANS[QUOTA_PLAN].windows ?? AI_QUOTA_WINDOWS).map(
      (w) => ({
        ...w,
      }),
    );
    const [states, totalUsed] = await Promise.all([
      limiter.peekQuotaWindows({ windows }),
      limiter.quotaTotal(),
    ]);
    return { windows: states, totalUsed };
  } catch (error) {
    console.log(
      `ai users usage peek failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
    return { windows: null, totalUsed: null };
  }
}

export async function listAiUsers(
  context: DbContext,
  input: { search?: string; limit: number; offset: number },
) {
  const { rows, total } = await AiUsersRepo.listUsers(context.db, input);
  const ids = rows.map((row) => row.id);
  const [providers, lastActive, plans] = await Promise.all([
    AiUsersRepo.providersByUser(context.db, ids),
    AiUsersRepo.lastActiveByUser(context.db, ids),
    AiUsersRepo.plansByUser(context.db, ids),
  ]);
  const items = await Promise.all(
    rows.map(async (row) => {
      const usage = await usageOf(row.id);
      const banned =
        Boolean(row.banned) &&
        !(row.banExpires && row.banExpires.getTime() < Date.now());
      return {
        id: row.id,
        name: row.name,
        email: row.email,
        image: row.image,
        role: row.role,
        providers: providers.get(row.id) ?? [],
        plan: effectivePlan(plans.get(row.id) ?? null, Date.now()).plan,
        windows: usage.windows,
        totalUsed: usage.totalUsed,
        lastActiveAt: lastActive.get(row.id) ?? null,
        createdAt: row.createdAt,
        banned,
        banReason: banned ? row.banReason : null,
      };
    }),
  );
  return { items, total };
}

function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** GitHub can hand back a noreply address; mailing it goes nowhere. */
function usableEmail(email: string) {
  return email && !email.endsWith("@users.noreply.github.com");
}

async function sendBanEmail(
  context: DbContext,
  target: { email: string; name: string },
  reason: string,
) {
  if (!usableEmail(target.email)) return { sent: false, skipped: true };
  const html = [
    `<p>你好${target.name ? `，${escapeHtml(target.name)}` : ""}：</p>`,
    `<p>您的账号（${escapeHtml(target.email)}）已被封禁，无法再登录 ${SITE}，免费 AI 服务与额度同时停用。</p>`,
    `<p>封禁理由：${escapeHtml(reason)}</p>`,
    `<p>如对封禁有异议，可回复本邮件或联系 ${CONTACT_EMAIL} 申诉。服务条款见 <a href="${SITE}/terms">${SITE}/terms</a>。</p>`,
  ].join("\n");
  await context.env.QUEUE.send({
    type: "EMAIL",
    data: {
      to: target.email,
      subject: "您的账号已被封禁",
      html,
    },
  });
  return { sent: true, skipped: false };
}

async function sendUnbanEmail(
  context: DbContext,
  target: { email: string; name: string },
) {
  if (!usableEmail(target.email)) return { sent: false, skipped: true };
  const html = [
    `<p>你好${target.name ? `，${escapeHtml(target.name)}` : ""}：</p>`,
    `<p>您的账号（${escapeHtml(target.email)}）已解除封禁，可以重新登录 ${SITE} 使用免费 AI 服务。</p>`,
  ].join("\n");
  await context.env.QUEUE.send({
    type: "EMAIL",
    data: {
      to: target.email,
      subject: "您的账号已解除封禁",
      html,
    },
  });
  return { sent: true, skipped: false };
}

export async function banUser(
  context: AuthContext,
  input: { userId: string; reason: string },
) {
  const target = await AiUsersRepo.findUserById(context.db, input.userId);
  if (!target) return err({ reason: "USER_NOT_FOUND" as const });
  if (target.role === "admin" || target.id === context.session.user.id) {
    return err({ reason: "CANNOT_BAN_ADMIN" as const });
  }
  const reason = input.reason.trim();
  await AiUsersRepo.setBanned(context.db, target.id, true, reason);
  // Existing sign-ins die now; the ban also blocks new ones at session
  // creation (Better Auth admin plugin) and on the AI API (ai.server).
  await AiUsersRepo.deleteUserSessions(context.db, target.id);
  // Ban linkage: the account's hosted sites go offline with it.
  // Dynamic import avoids a module cycle; failure must not block the ban.
  try {
    const { disableSitesForBannedUser } =
      await import("@/features/hosting/hosting.server");
    await disableSitesForBannedUser(context.env, target.id);
  } catch (error) {
    console.log(
      `ban site-disable failed err=${error instanceof Error ? error.message : "unknown"}`,
    );
  }
  const mail = await sendBanEmail(context, target, reason);
  await AiUsersRepo.insertBanLog(context.db, {
    userId: target.id,
    actorId: context.session.user.id,
    action: "ban",
    reason,
    emailSent: mail.sent,
  });
  return ok({
    success: true,
    emailSent: mail.sent,
    emailSkipped: mail.skipped,
  });
}

export async function unbanUser(
  context: AuthContext,
  input: { userId: string; sendEmail: boolean },
) {
  const target = await AiUsersRepo.findUserById(context.db, input.userId);
  if (!target) return err({ reason: "USER_NOT_FOUND" as const });
  await AiUsersRepo.setBanned(context.db, target.id, false, null);
  const mail = input.sendEmail
    ? await sendUnbanEmail(context, target)
    : { sent: false, skipped: false };
  await AiUsersRepo.insertBanLog(context.db, {
    userId: target.id,
    actorId: context.session.user.id,
    action: "unban",
    reason: null,
    emailSent: mail.sent,
  });
  return ok({
    success: true,
    emailSent: mail.sent,
    emailSkipped: mail.skipped,
  });
}

/** Clear a user's rolling quota windows (all-time total is kept). */
export async function resetUserQuota(
  context: DbContext,
  input: { userId: string },
) {
  const target = await AiUsersRepo.findUserById(context.db, input.userId);
  if (!target) return err({ reason: "USER_NOT_FOUND" as const });
  const limiter = await getRateLimiter(`ai-quota:${target.id}`);
  await limiter.resetQuotaWindows();
  const windows = (AI_PLANS[QUOTA_PLAN].windows ?? AI_QUOTA_WINDOWS).map(
    (w) => ({
      ...w,
    }),
  );
  const states = await limiter.peekQuotaWindows({ windows });
  return ok({ success: true, windows: states });
}

export async function listBanLog(context: DbContext) {
  return await AiUsersRepo.listBanLog(context.db);
}
