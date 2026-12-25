import { and, eq, isNotNull } from "drizzle-orm";
import * as ConfigService from "@/features/config/service/config.service";
import { account } from "@/lib/db/schema";
import { err, ok } from "@/lib/errors";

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
