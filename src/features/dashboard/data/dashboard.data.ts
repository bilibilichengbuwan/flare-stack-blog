import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  notExists,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { keepUpdatedAt } from "@/features/comments/data/comments.data";
import { momentHeadingsByIds } from "@/features/moments/data/moments.data";
import { unpublishedChangesSql } from "@/features/posts/data/helper";
import {
  CommentsTable,
  PostRevisionsTable,
  PostsTable,
  user as UserTable,
} from "@/lib/db/schema";

const postSummaryColumns = {
  id: PostsTable.id,
  title: PostsTable.title,
  status: PostsTable.status,
  pinnedAt: PostsTable.pinnedAt,
  updatedAt: PostsTable.updatedAt,
  hasUnpublishedChanges: unpublishedChangesSql().mapWith(Boolean),
};

const publicPostTitle = sql<string>`coalesce(json_extract(${PostsTable.publicSnapshotJson}, '$.title'), ${PostsTable.title})`;

const postIsPublic = and(
  isNotNull(PostsTable.publicSnapshotJson),
  isNotNull(PostsTable.publicSlug),
);

export async function listRecentPosts(db: DB, limit: number) {
  return db
    .select(postSummaryColumns)
    .from(PostsTable)
    .orderBy(desc(PostsTable.updatedAt), desc(PostsTable.id))
    .limit(limit);
}

export async function findLatestDraft(db: DB) {
  const [draft] = await db
    .select(postSummaryColumns)
    .from(PostsTable)
    .where(eq(PostsTable.status, "draft"))
    .orderBy(desc(PostsTable.updatedAt), desc(PostsTable.id))
    .limit(1);
  return draft ?? null;
}

/** Public titles and slugs of the given Posts that are still public. */
export async function listPublicPostsByIds(db: DB, ids: Array<number>) {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      id: PostsTable.id,
      title: publicPostTitle,
      slug: PostsTable.publicSlug,
    })
    .from(PostsTable)
    .where(and(inArray(PostsTable.id, ids), postIsPublic));
  return rows.flatMap((row) =>
    row.slug ? [{ id: row.id, title: row.title, slug: row.slug }] : [],
  );
}

/**
 * A Comment on a page readers see: a public Post, or a Moment, which is
 * always public. Moments live in TiDB now, so a non-null moment id stands
 * for the Moment's existence (deleting a Moment deletes its Comments'
 * target; an orphaned id would count here until cleaned up).
 */
const onPublicPage = or(postIsPublic, isNotNull(CommentsTable.momentId));

/** Published Comments on public Posts and on Moments, in total and since `since`. */
export async function countPublicComments(db: DB, since: Date) {
  const [row] = await db
    .select({
      total: count(),
      recent: sql<number>`coalesce(sum(case when ${CommentsTable.createdAt} >= ${Math.floor(since.getTime() / 1000)} then 1 else 0 end), 0)`,
    })
    .from(CommentsTable)
    .leftJoin(PostsTable, eq(CommentsTable.postId, PostsTable.id))
    .where(and(eq(CommentsTable.status, "published"), onPublicPage));
  return { total: row?.total ?? 0, recent: Number(row?.recent ?? 0) };
}

const AdminReply = alias(CommentsTable, "admin_reply");

/**
 * The Admins' user ids. `user` lives in TiDB while Comments stayed on D1,
 * so "written by an Admin" is this id set, fetched once per query, rather
 * than a join. Admins are few; the set stays small.
 */
export async function adminUserIds(db: DB): Promise<Array<string>> {
  const rows = await db
    .select({ id: UserTable.id })
    .from(UserTable)
    .where(eq(UserTable.role, "admin"));
  return rows.map((row) => row.id);
}

/**
 * The published Admin Comments that answer a Comment: those that reply to
 * it, and for a root Comment those in its thread without a reply target
 * (rows written before reply targets). Use it with `exists` or `notExists`.
 */
export function adminAnswers(db: DB, adminIds: Array<string>) {
  return db
    .select({ id: AdminReply.id })
    .from(AdminReply)
    .where(
      and(
        // On the same Post or Moment; IS matches the null of the other.
        sql`${AdminReply.postId} IS ${CommentsTable.postId}`,
        sql`${AdminReply.momentId} IS ${CommentsTable.momentId}`,
        eq(AdminReply.status, "published"),
        adminIds.length > 0 ? inArray(AdminReply.userId, adminIds) : sql`0`,
        or(
          eq(AdminReply.replyToCommentId, CommentsTable.id),
          and(
            isNull(CommentsTable.rootId),
            isNull(AdminReply.replyToCommentId),
            eq(AdminReply.rootId, CommentsTable.id),
          ),
        ),
      ),
    );
}

/**
 * A published Comment by a visitor on a public Post or a Moment that no
 * Admin has handled (replied to or marked handled) and no published Admin
 * Comment answers (`adminAnswers`). A query using it left joins the
 * Comment's Post.
 */
export function unrepliedVisitorComment(db: DB, adminIds: Array<string>) {
  return and(
    eq(CommentsTable.status, "published"),
    isNull(CommentsTable.handledAt),
    onPublicPage,
    adminIds.length > 0
      ? or(
          isNull(CommentsTable.userId),
          sql`${CommentsTable.userId} NOT IN (${sql.join(
            adminIds.map((id) => sql`${id}`),
            sql`, `,
          )})`,
        )
      : undefined,
    notExists(adminAnswers(db, adminIds)),
  );
}

/**
 * Unreplied Comments, newest first; `beforeId` continues after that Comment,
 * so a page stays put while Comments above it leave the list.
 */
export async function listUnrepliedComments(
  db: DB,
  options: { limit: number; beforeId?: number },
) {
  let after: SQL | undefined;
  if (options.beforeId !== undefined) {
    const [cursor] = await db
      .select({ createdAt: CommentsTable.createdAt })
      .from(CommentsTable)
      .where(eq(CommentsTable.id, options.beforeId))
      .limit(1);
    after = cursor
      ? or(
          lt(CommentsTable.createdAt, cursor.createdAt),
          and(
            eq(CommentsTable.createdAt, cursor.createdAt),
            lt(CommentsTable.id, options.beforeId),
          ),
        )
      : lt(CommentsTable.id, options.beforeId);
  }
  const adminIds = await adminUserIds(db);
  const rows = await db
    .select({
      id: CommentsTable.id,
      postId: CommentsTable.postId,
      rootId: CommentsTable.rootId,
      content: CommentsTable.content,
      createdAt: CommentsTable.createdAt,
      userId: CommentsTable.userId,
      postTitle: publicPostTitle,
      postSlug: PostsTable.publicSlug,
      momentId: CommentsTable.momentId,
    })
    .from(CommentsTable)
    .leftJoin(PostsTable, eq(CommentsTable.postId, PostsTable.id))
    .where(and(unrepliedVisitorComment(db, adminIds), after))
    .orderBy(desc(CommentsTable.createdAt), desc(CommentsTable.id))
    .limit(options.limit);

  const authorIds = [
    ...new Set(rows.flatMap((row) => (row.userId ? [row.userId] : []))),
  ];
  const [authors, headings] = await Promise.all([
    authorIds.length === 0
      ? []
      : db
          .select({
            id: UserTable.id,
            name: UserTable.name,
            image: UserTable.image,
            mutedAt: UserTable.mutedAt,
          })
          .from(UserTable)
          .where(inArray(UserTable.id, authorIds)),
    momentHeadingsByIds(
      db,
      rows.flatMap((row) => (row.momentId === null ? [] : [row.momentId])),
    ),
  ]);
  const authorById = new Map(authors.map((author) => [author.id, author]));
  return rows.map((row) => {
    const author = row.userId ? authorById.get(row.userId) : undefined;
    const heading =
      row.momentId === null ? undefined : headings.get(row.momentId);
    return {
      ...row,
      userName: author?.name ?? null,
      userImage: author?.image ?? null,
      userMutedAt: author?.mutedAt ?? null,
      momentText: heading?.text ?? null,
      momentStartsWithVideo: heading?.startsWithVideo ?? false,
    };
  });
}

export async function countUnrepliedComments(db: DB) {
  const adminIds = await adminUserIds(db);
  const [row] = await db
    .select({ total: count() })
    .from(CommentsTable)
    .leftJoin(PostsTable, eq(CommentsTable.postId, PostsTable.id))
    .where(unrepliedVisitorComment(db, adminIds));
  return row?.total ?? 0;
}

/** Marks every unreplied Comment handled; returns how many there were. */
export async function markUnrepliedCommentsHandled(db: DB, handledAt: Date) {
  const adminIds = await adminUserIds(db);
  const unreplied = await db
    .select({ id: CommentsTable.id })
    .from(CommentsTable)
    .leftJoin(PostsTable, eq(CommentsTable.postId, PostsTable.id))
    .where(unrepliedVisitorComment(db, adminIds));
  if (unreplied.length === 0) return 0;
  const marked = await db
    .update(CommentsTable)
    .set({ handledAt, ...keepUpdatedAt })
    .where(
      inArray(
        CommentsTable.id,
        unreplied.map((row) => row.id),
      ),
    )
    .returning({ id: CommentsTable.id });
  return marked.length;
}

/**
 * Writing events since `since`, counted per UTC hour (hours since the Unix
 * epoch): Post revisions (autosaves kept, publishes, restore backups) and
 * Posts created. Hours, not days, so the reader can group them by its own
 * local day.
 */
export async function countWritingEventsByHour(db: DB, since: Date) {
  const revisionHour = sql<number>`${PostRevisionsTable.createdAt} / 3600`;
  const postHour = sql<number>`${PostsTable.createdAt} / 3600`;
  const [revisions, posts] = await Promise.all([
    db
      .select({ hour: revisionHour, count: count() })
      .from(PostRevisionsTable)
      .where(gte(PostRevisionsTable.createdAt, since))
      .groupBy(revisionHour),
    db
      .select({ hour: postHour, count: count() })
      .from(PostsTable)
      .where(gte(PostsTable.createdAt, since))
      .groupBy(postHour),
  ]);
  const byHour = new Map<number, number>();
  for (const row of [...revisions, ...posts]) {
    const hour = Number(row.hour);
    byHour.set(hour, (byHour.get(hour) ?? 0) + row.count);
  }
  return [...byHour]
    .sort(([a], [b]) => a - b)
    .map(([hour, events]) => ({ hour, count: events }));
}
