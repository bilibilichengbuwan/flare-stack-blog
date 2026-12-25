import { and, eq, gt, isNotNull, ne } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import * as ConfigRepo from "@/features/config/data/config.data";
import { resolveSiteConfig } from "@/features/config/config.resolve";
import * as ConfigService from "@/features/config/service/config.service";
import { AuthEmail } from "@/features/email/templates/AuthEmail";
import { emailSiteOf } from "@/features/email/templates/email-theme";
import { getRateLimiter } from "@/lib/do/rate-limiter-binding";
import {
  account,
  hostedSite,
  user,
  userPlan,
  verification,
} from "@/lib/db/schema";
import { serverEnv } from "@/lib/env/server.env";
import { err, ok } from "@/lib/errors";
import { m } from "@/paraglide/messages";

export async function getIsEmailConfigured(
  context: DbContext & { executionCtx: ExecutionContext },
) {
  const config = await ConfigService.getSystemConfig(context);
  return !!(
    config?.email?.host &&
    config.email.username &&
    config.email.password &&
    config.email.senderAddress
  );
}

/** Whether the User has a password they can sign in with. */
export async function getPasswordStatus(context: AuthContext) {
  const [credential] = await context.db
    .select({ id: account.id })
    .from(account)
    .where(
      and(
        eq(account.userId, context.session.user.id),
        eq(account.providerId, "credential"),
        isNotNull(account.password),
      ),
    )
    .limit(1);
  return { hasPassword: !!credential };
}

/**
 * Sets the first password for a User who arrived by Sign-in Code or GitHub.
 * Better Auth only exposes this as a server-side call (`setPassword` has no
 * HTTP route); changing an existing password goes through its
 * `/change-password` endpoint, which asks for the current one.
 */
export async function setInitialPassword(
  context: AuthContext & { headers: Headers },
  input: { newPassword: string },
) {
  const auth = await context.getAuth();
  try {
    await auth.api.setPassword({
      body: { newPassword: input.newPassword },
      headers: context.headers,
    });
  } catch (error) {
    const code = (error as { body?: { code?: string } } | null)?.body?.code;
    if (code === "PASSWORD_ALREADY_SET") {
      return err({ reason: "PASSWORD_ALREADY_SET" as const });
    }
    if (code === "PASSWORD_TOO_SHORT") {
      return err({ reason: "PASSWORD_TOO_SHORT" as const });
    }
    if (code === "PASSWORD_TOO_LONG") {
      return err({ reason: "PASSWORD_TOO_LONG" as const });
    }
    throw error;
  }
  return ok({ hasPassword: true });
}

/** Whether Google sign-in is configured on this deployment. */
export function getGoogleConfigured(context: DbContext) {
  const env = serverEnv(context.env);
  return {
    googleConfigured: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  };
}

const EMAIL_CHANGE_TTL_MS = 10 * 60 * 1000;
const EMAIL_CHANGE_MAX_ATTEMPTS = 5;

async function hashEmailChangeCode(userId: string, code: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`email-change:${userId}:${code}`),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Sends a code to the new email. The code proves the User owns the new
 * inbox before the account email moves; only its hash is stored, in the
 * Better Auth verification table under a per-user identifier.
 */
export async function requestEmailChange(
  context: AuthContext,
  input: { newEmail: string },
) {
  const newEmail = input.newEmail.trim().toLowerCase();
  const userId = context.session.user.id;
  if (newEmail === context.session.user.email.toLowerCase()) {
    return err({ reason: "EMAIL_UNCHANGED" as const });
  }
  const [taken] = await context.db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.email, newEmail), ne(user.id, userId)))
    .limit(1);
  if (taken) return err({ reason: "EMAIL_TAKEN" as const });

  const limiter = await getRateLimiter(`email-change:${userId}`);
  const { allowed } = await limiter.checkLimit({
    capacity: 5,
    interval: "1h",
  });
  if (!allowed) return err({ reason: "RATE_LIMITED" as const });

  const code = String(
    crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000,
  ).padStart(6, "0");
  const identifier = `email-change:${userId}`;
  const value = JSON.stringify({
    email: newEmail,
    hash: await hashEmailChangeCode(userId, code),
    attempts: 0,
  });
  const expiresAt = new Date(Date.now() + EMAIL_CHANGE_TTL_MS);
  await context.db
    .delete(verification)
    .where(eq(verification.identifier, identifier));
  await context.db.insert(verification).values({
    id: crypto.randomUUID(),
    identifier,
    value,
    expiresAt,
  });

  const { LOCALE } = serverEnv(context.env);
  const site = emailSiteOf(
    resolveSiteConfig(await ConfigRepo.getSystemConfig(context.db)),
  );
  const html = renderToStaticMarkup(
    AuthEmail({ locale: LOCALE, site, type: "change-email-code", code }),
  );
  await context.env.QUEUE.send({
    type: "EMAIL",
    data: {
      to: newEmail,
      subject: m.email_auth_change_email_subject({}, { locale: LOCALE }),
      html,
    },
  });
  return ok({ sent: true });
}

/** Moves the account email once the code sent to the new inbox checks out. */
export async function confirmEmailChange(
  context: AuthContext,
  input: { code: string },
) {
  const userId = context.session.user.id;
  const identifier = `email-change:${userId}`;
  const [row] = await context.db
    .select()
    .from(verification)
    .where(
      and(
        eq(verification.identifier, identifier),
        gt(verification.expiresAt, new Date()),
      ),
    )
    .limit(1);
  if (!row) return err({ reason: "BAD_CODE" as const });

  let parsed: { email: string; hash: string; attempts: number };
  try {
    parsed = JSON.parse(row.value) as typeof parsed;
  } catch {
    return err({ reason: "BAD_CODE" as const });
  }
  if (parsed.attempts >= EMAIL_CHANGE_MAX_ATTEMPTS) {
    await context.db
      .delete(verification)
      .where(eq(verification.identifier, identifier));
    return err({ reason: "BAD_CODE" as const });
  }
  const hash = await hashEmailChangeCode(userId, input.code.trim());
  if (hash !== parsed.hash) {
    await context.db
      .update(verification)
      .set({
        value: JSON.stringify({ ...parsed, attempts: parsed.attempts + 1 }),
      })
      .where(eq(verification.identifier, identifier));
    return err({ reason: "BAD_CODE" as const });
  }

  const [taken] = await context.db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.email, parsed.email), ne(user.id, userId)))
    .limit(1);
  if (taken) return err({ reason: "EMAIL_TAKEN" as const });

  await context.db
    .update(user)
    .set({ email: parsed.email, emailVerified: true })
    .where(eq(user.id, userId));
  await context.db
    .delete(verification)
    .where(eq(verification.identifier, identifier));
  return ok({ email: parsed.email });
}

/**
 * Deletes the account for good. Blocked while the User still owns hosting
 * sites (their files live on the origin and would be orphaned) or a paid
 * plan is still running; Admins cannot self-delete and lock the site.
 * Everything else cascades from the user row; comments keep their text
 * with the author nulled.
 */
export async function deleteAccount(context: AuthContext) {
  const sessionUser = context.session.user as typeof context.session.user & {
    role?: string | null;
  };
  if (sessionUser.role === "admin") {
    return err({ reason: "ADMIN_ACCOUNT" as const });
  }
  const [site] = await context.db
    .select({ id: hostedSite.id })
    .from(hostedSite)
    .where(eq(hostedSite.ownerId, sessionUser.id))
    .limit(1);
  if (site) return err({ reason: "HAS_HOSTING_SITES" as const });

  const [plan] = await context.db
    .select()
    .from(userPlan)
    .where(eq(userPlan.userId, sessionUser.id))
    .limit(1);
  if (plan && plan.plan !== "free" && plan.expiresAt > new Date()) {
    return err({ reason: "PLAN_ACTIVE" as const });
  }

  await context.db.delete(user).where(eq(user.id, sessionUser.id));
  return ok({ deleted: true });
}
