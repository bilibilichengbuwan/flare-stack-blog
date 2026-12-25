import { eq } from "drizzle-orm";
import {
  createAuthTestContext,
  createMockSession,
  seedUser,
} from "tests/test-utils";
import { describe, expect, it, vi } from "vitest";
import * as AuthService from "@/features/auth/service/auth.service";
import { hostedSite, user, userPlan } from "@/lib/db/schema";

async function contextFor(email = "owner@example.com") {
  const session = createMockSession({
    user: { id: `user-${email}`, email, role: null },
  });
  const context = createAuthTestContext({ session });
  await seedUser(context.db, {
    id: session.user.id,
    name: "Owner",
    email,
    emailVerified: true,
  });
  return context;
}

describe("email change", () => {
  it("sends a code to the new email and moves the account on confirm", async () => {
    const context = await contextFor("move@example.com");
    const requested = await AuthService.requestEmailChange(context, {
      newEmail: "new-home@example.com",
    });
    expect(requested.error).toBeNull();

    const send = vi.mocked(context.env.QUEUE.send);
    const message = send.mock.calls.at(-1)?.[0] as {
      data: { to: string; html: string };
    };
    expect(message.data.to).toBe("new-home@example.com");
    const code = /letter-spacing:8px[^>]*>(\d{6})</.exec(
      message.data.html,
    )?.[1];
    expect(code).toBeTruthy();

    const wrong = await AuthService.confirmEmailChange(context, {
      code: "000000",
    });
    expect(wrong.error?.reason).toBe("BAD_CODE");

    const confirmed = await AuthService.confirmEmailChange(context, {
      code: code!,
    });
    expect(confirmed.error).toBeNull();
    const [row] = await context.db
      .select()
      .from(user)
      .where(eq(user.id, context.session.user.id));
    expect(row?.email).toBe("new-home@example.com");
    expect(row?.emailVerified).toBe(true);
  });

  it("refuses an email another account uses", async () => {
    const context = await contextFor("first@example.com");
    await seedUser(context.db, {
      id: "other-user",
      name: "Other",
      email: "taken@example.com",
      emailVerified: true,
    });
    const result = await AuthService.requestEmailChange(context, {
      newEmail: "taken@example.com",
    });
    expect(result.error?.reason).toBe("EMAIL_TAKEN");
  });
});

describe("account deletion", () => {
  it("deletes a plain account", async () => {
    const context = await contextFor("gone@example.com");
    const result = await AuthService.deleteAccount(context);
    expect(result.error).toBeNull();
    const rows = await context.db
      .select()
      .from(user)
      .where(eq(user.id, context.session.user.id));
    expect(rows).toHaveLength(0);
  });

  it("blocks while hosting sites exist", async () => {
    const context = await contextFor("host@example.com");
    await context.db.insert(hostedSite).values({
      slug: "host-site",
      ownerId: context.session.user.id,
      status: "active",
    });
    const result = await AuthService.deleteAccount(context);
    expect(result.error?.reason).toBe("HAS_HOSTING_SITES");
  });

  it("blocks while a paid plan is active", async () => {
    const context = await contextFor("paid@example.com");
    await context.db.insert(userPlan).values({
      userId: context.session.user.id,
      plan: "pro",
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    const result = await AuthService.deleteAccount(context);
    expect(result.error?.reason).toBe("PLAN_ACTIVE");
  });

  it("blocks admins", async () => {
    const session = createMockSession({
      user: { id: "boss", email: "boss@example.com", role: "admin" },
    });
    const context = createAuthTestContext({ session });
    const result = await AuthService.deleteAccount(context);
    expect(result.error?.reason).toBe("ADMIN_ACCOUNT");
  });
});
