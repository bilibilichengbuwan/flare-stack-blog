import {
  and,
  count,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  max,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { AdminCommentView } from "@/features/comments/comments.schema";
import {
  adminAnswers,
  adminUserIds,
  unrepliedVisitorComment,
} from "@/features/dashboard/data/dashboard.data";
import { momentHeadingsByIds } from "@/features/moments/data/moments.data";
import { containsText } from "@/lib/db/text-match";
import { CommentsTable, PostsTable, user } from "@/lib/db/schema";

export interface AdminCommentsFilter {
  view: AdminCommentView;
  search?: string;
  postId?: number;
}

/** A Post's title as readers know it: its Public Content Snapshot's, else its draft's. */
const postTitle = sql<string>`coalesce(json_extract(${PostsTable.publicSnapshotJson}, '$.title'), ${PostsTable.title})`;

const postIsPublic = and(
  isNotNull(PostsTable.publicSnapshotJson),
  isNotNull(PostsTable.publicSlug),
);

/**
 * The published Comments the view, search and filter match. Comments and
 * Posts are on D1; the author side (Admin ids, a name search) is resolved
 * against `user` in TiDB first and folded in as id sets.
 */
async function matching(
  db: DB,
  filter: AdminCommentsFilter,
): Promise<{ condition: SQL | undefined; adminIds: Array<string> }> {
  const search = filter.search?.trim();
  const adminIds = filter.view === "unreplied" ? await adminUserIds(db) : [];
  let searchCondition: SQL | undefined;
  if (search) {
    const named = await db
      .select({ id: user.id })
      .from(user)
      .where(containsText(user.name, search));
    searchCondition = or(
      named.length > 0
        ? inArray(
            CommentsTable.userId,
            named.map((row) => row.id),
          )
        : sql`0`,
      containsText(CommentsTable.content, search),
    );
  }
  return {
    adminIds,
    condition: and(
      eq(CommentsTable.status, "published"),
      filter.view === "unreplied"
        ? unrepliedVisitorComment(db, adminIds)
        : undefined,
      searchCondition,
      filter.postId === undefined
        ? undefined
        : eq(CommentsTable.postId, filter.postId),
    ),
  };
}

/** Matching Comments, newest first, a page at a time. */
export async function listAdminComments(
  db: DB,
  filter: AdminCommentsFilter,
  page: { offset: number; limit: number },
) {
  const adminIds = await adminUserIds(db);
  const { condition } = await matching(db, filter);
  const rows = await db
    .select({
      id: CommentsTable.id,
      content: CommentsTable.content,
      postId: CommentsTable.postId,
      momentId: CommentsTable.momentId,
      rootId: CommentsTable.rootId,
      replyToCommentId: CommentsTable.replyToCommentId,
      createdAt: CommentsTable.createdAt,
      userId: CommentsTable.userId,
      postTitle,
      postSlug: sql<
        string | null
      >`case when ${postIsPublic} then ${PostsTable.publicSlug} end`,
      handled: sql<number>`${CommentsTable.handledAt} IS NOT NULL`.mapWith(
        Boolean,
      ),
      answered: sql<number>`${exists(adminAnswers(db, adminIds))}`.mapWith(
        Boolean,
      ),
      awaitingReply:
        sql<number>`case when ${unrepliedVisitorComment(db, adminIds)} then 1 else 0 end`.mapWith(
          Boolean,
        ),
    })
    .from(CommentsTable)
    .leftJoin(PostsTable, eq(CommentsTable.postId, PostsTable.id))
    .where(condition)
    .orderBy(desc(CommentsTable.createdAt), desc(CommentsTable.id))
    .limit(page.limit)
    .offset(page.offset);

  const replyIds = [
    ...new Set(
      rows.flatMap((row) =>
        row.replyToCommentId === null ? [] : [row.replyToCommentId],
      ),
    ),
  ];
  const replyTargets =
    replyIds.length === 0
      ? []
      : await db
          .select({ id: CommentsTable.id, userId: CommentsTable.userId })
          .from(CommentsTable)
          .where(inArray(CommentsTable.id, replyIds));
  const userIds = [
    ...new Set([
      ...rows.flatMap((row) => (row.userId ? [row.userId] : [])),
      ...replyTargets.flatMap((row) => (row.userId ? [row.userId] : [])),
    ]),
  ];
  const [users, headings] = await Promise.all([
    userIds.length === 0
      ? []
      : db
          .select({
            id: user.id,
            name: user.name,
            image: user.image,
            role: user.role,
            mutedAt: user.mutedAt,
          })
          .from(user)
          .where(inArray(user.id, userIds)),
    momentHeadingsByIds(
      db,
      rows.flatMap((row) => (row.momentId === null ? [] : [row.momentId])),
    ),
  ]);
  const userById = new Map(users.map((row) => [row.id, row]));
  const replyAuthorByComment = new Map(
    replyTargets.map((row) => [row.id, row.userId]),
  );
  return rows.map((row) => {
    const author = row.userId ? userById.get(row.userId) : undefined;
    const replyAuthorId =
      row.replyToCommentId === null
        ? null
        : (replyAuthorByComment.get(row.replyToCommentId) ?? null);
    const heading =
      row.momentId === null ? undefined : headings.get(row.momentId);
    return {
      ...row,
      userName: author?.name ?? null,
      userImage: author?.image ?? null,
      userRole: author?.role ?? null,
      userMutedAt: author?.mutedAt ?? null,
      replyToName: replyAuthorId
        ? (userById.get(replyAuthorId)?.name ?? null)
        : null,
      momentText: heading?.text ?? null,
      momentStartsWithVideo: heading?.startsWithVideo ?? false,
    };
  });
}

export async function countAdminComments(db: DB, filter: AdminCommentsFilter) {
  const { condition } = await matching(db, filter);
  const [row] = await db
    .select({ total: count() })
    .from(CommentsTable)
    .leftJoin(PostsTable, eq(CommentsTable.postId, PostsTable.id))
    .where(condition);
  return row?.total ?? 0;
}

/** Posts with published Comments, the most recently commented first. */
export async function listCommentedPosts(db: DB) {
  return db
    .select({ id: PostsTable.id, title: postTitle, comments: count() })
    .from(CommentsTable)
    .innerJoin(PostsTable, eq(CommentsTable.postId, PostsTable.id))
    .where(eq(CommentsTable.status, "published"))
    .groupBy(PostsTable.id)
    .orderBy(desc(max(CommentsTable.createdAt)), desc(PostsTable.id));
}

export async function postExists(db: DB, id: number) {
  const [row] = await db
    .select({ id: PostsTable.id })
    .from(PostsTable)
    .where(eq(PostsTable.id, id))
    .limit(1);
  return row !== undefined;
}
