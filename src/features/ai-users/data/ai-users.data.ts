import { count, desc, eq, inArray, like, max, or } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { account, session, user, userBanLog, userPlan } from "@/lib/db/schema";

export async function findUserById(db: DB, userId: string) {
  return await db.query.user.findFirst({ where: eq(user.id, userId) });
}

function searchWhere(search?: string) {
  const term = search?.trim();
  if (!term) return undefined;
  const pattern = `%${term.replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
  return or(like(user.email, pattern), like(user.name, pattern));
}

export async function listUsers(
  db: DB,
  { search, limit, offset }: { search?: string; limit: number; offset: number },
) {
  const where = searchWhere(search);
  const [rows, totals] = await Promise.all([
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        image: user.image,
        role: user.role,
        banned: user.banned,
        banReason: user.banReason,
        banExpires: user.banExpires,
        createdAt: user.createdAt,
      })
      .from(user)
      .where(where)
      .orderBy(desc(user.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(user).where(where),
  ]);
  return { rows, total: totals[0]?.value ?? 0 };
}

export async function providersByUser(db: DB, userIds: string[]) {
  const map = new Map<string, string[]>();
  if (userIds.length === 0) return map;
  const rows = await db
    .select({ userId: account.userId, providerId: account.providerId })
    .from(account)
    .where(inArray(account.userId, userIds));
  for (const row of rows) {
    const list = map.get(row.userId) ?? [];
    if (!list.includes(row.providerId)) list.push(row.providerId);
    map.set(row.userId, list);
  }
  return map;
}

/** Raw user_plan rows by user id; expiry is judged by the caller. */
export async function plansByUser(db: DB, userIds: string[]) {
  const map = new Map<
    string,
    { plan: "free" | "go" | "plus" | "pro"; expiresAt: number }
  >();
  if (userIds.length === 0) return map;
  const rows = await db
    .select({
      userId: userPlan.userId,
      plan: userPlan.plan,
      expiresAt: userPlan.expiresAt,
    })
    .from(userPlan)
    .where(inArray(userPlan.userId, userIds));
  for (const row of rows) {
    map.set(row.userId, { plan: row.plan, expiresAt: row.expiresAt.getTime() });
  }
  return map;
}

export async function lastActiveByUser(db: DB, userIds: string[]) {
  const map = new Map<string, Date>();
  if (userIds.length === 0) return map;
  const rows = await db
    .select({ userId: session.userId, last: max(session.updatedAt) })
    .from(session)
    .where(inArray(session.userId, userIds))
    .groupBy(session.userId);
  for (const row of rows) {
    if (row.last) map.set(row.userId, new Date(row.last));
  }
  return map;
}

export async function setBanned(
  db: DB,
  userId: string,
  banned: boolean,
  reason: string | null,
) {
  await db
    .update(user)
    .set({ banned, banReason: reason, banExpires: null })
    .where(eq(user.id, userId));
}

export async function deleteUserSessions(db: DB, userId: string) {
  await db.delete(session).where(eq(session.userId, userId));
}

export async function insertBanLog(
  db: DB,
  entry: {
    userId: string;
    actorId: string;
    action: "ban" | "unban";
    reason: string | null;
    emailSent: boolean;
  },
) {
  await db.insert(userBanLog).values(entry);
}

export async function listBanLog(db: DB, limit = 50) {
  const actor = alias(user, "actor");
  return await db
    .select({
      id: userBanLog.id,
      userId: userBanLog.userId,
      userEmail: user.email,
      actorEmail: actor.email,
      action: userBanLog.action,
      reason: userBanLog.reason,
      emailSent: userBanLog.emailSent,
      createdAt: userBanLog.createdAt,
    })
    .from(userBanLog)
    .innerJoin(user, eq(userBanLog.userId, user.id))
    .innerJoin(actor, eq(userBanLog.actorId, actor.id))
    .orderBy(desc(userBanLog.id))
    .limit(limit);
}
