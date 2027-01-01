import {
  and,
  count,
  desc,
  eq,
  exists,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  COMMENT_PAGE_SIZE,
  COMMENT_REPLY_PREVIEW_LIMIT,
} from "@/features/comments/comment-thread";
import type { CommentTarget } from "@/features/comments/comment-target";
import {
  buildCommentWhereClause,
  targetCondition,
} from "@/features/comments/data/helper";
import { momentHeadingsByIds } from "@/features/moments/data/moments.data";
import type { CommentStatus } from "@/lib/db/schema";
import { CommentsTable, PostsTable, user } from "@/lib/db/schema";

/**
 * What a public Comment list reads. `user.role` / `user.mutedAt` are read
 * only so the service can derive the public `isAdmin` / `muted` flags; they
 * never reach an API response, and neither does the Comment's `userId`.
 */
const commentListColumns = {
  id: CommentsTable.id,
  content: CommentsTable.content,
  rootId: CommentsTable.rootId,
  replyToCommentId: CommentsTable.replyToCommentId,
  postId: CommentsTable.postId,
  momentId: CommentsTable.momentId,
  status: CommentsTable.status,
  createdAt: CommentsTable.createdAt,
  updatedAt: CommentsTable.updatedAt,
  userId: CommentsTable.userId,
};

type CommentListRow = {
  id: number;
  content: string | null;
  rootId: number | null;
  replyToCommentId: number | null;
  postId: number | null;
  momentId: number | null;
  status: CommentStatus;
  createdAt: Date;
  updatedAt: Date;
  userId: string | null;
};

/**
 * Attaches each row's author. Comments stayed on D1 while `user` moved to
 * TiDB, so authors are one second query for the page's user ids; a deleted
 * author reads as the left join's nulls did.
 */
async function withAuthors<T extends CommentListRow>(db: DB, rows: Array<T>) {
  const ids = [
    ...new Set(rows.flatMap((row) => (row.userId ? [row.userId] : []))),
  ];
  const authors =
    ids.length === 0
      ? []
      : await db
          .select({
            id: user.id,
            name: user.name,
            image: user.image,
            role: user.role,
            mutedAt: user.mutedAt,
          })
          .from(user)
          .where(inArray(user.id, ids));
  const byId = new Map(authors.map((author) => [author.id, author]));
  return rows.map(({ userId, ...row }) => ({
    ...row,
    // A deleted author's join came back null; keep it null.
    user: (userId ? byId.get(userId) : undefined) ?? null,
  }));
}

export async function insertComment(
  db: DB,
  data: typeof CommentsTable.$inferInsert,
) {
  const [comment] = await db.insert(CommentsTable).values(data).returning();
  return comment;
}

export async function findCommentById(db: DB, id: number) {
  return await db.query.CommentsTable.findFirst({
    where: eq(CommentsTable.id, id),
  });
}

function visibleRootCondition(db: DB, target: CommentTarget) {
  const threadReplies = alias(CommentsTable, "thread_replies");
  return and(
    targetCondition(target),
    isNull(CommentsTable.rootId),
    or(
      eq(CommentsTable.status, "published"),
      and(
        eq(CommentsTable.status, "deleted"),
        exists(
          db
            .select({ id: threadReplies.id })
            .from(threadReplies)
            .where(
              and(
                eq(threadReplies.rootId, CommentsTable.id),
                eq(threadReplies.status, "published"),
              ),
            ),
        ),
      ),
    ),
  );
}

export async function getRootComments(
  db: DB,
  target: CommentTarget,
  options: {
    offset?: number;
    limit?: number;
  } = {},
) {
  const { offset = 0, limit = COMMENT_PAGE_SIZE } = options;

  const comments = await db
    .select(commentListColumns)
    .from(CommentsTable)
    .where(visibleRootCondition(db, target))
    .orderBy(desc(CommentsTable.createdAt))
    .limit(Math.min(limit, 100))
    .offset(offset);

  return withAuthors(db, comments);
}

export async function getVisibleRootById(
  db: DB,
  target: CommentTarget,
  rootId: number,
) {
  const comments = await db
    .select(commentListColumns)
    .from(CommentsTable)
    .where(and(visibleRootCondition(db, target), eq(CommentsTable.id, rootId)))
    .limit(1);

  const [comment] = await withAuthors(db, comments);
  return comment ?? null;
}

export async function getPublishedCommentsCount(db: DB, target: CommentTarget) {
  const result = await db
    .select({ count: count() })
    .from(CommentsTable)
    .where(and(targetCondition(target), eq(CommentsTable.status, "published")));

  return result[0].count;
}

export async function getPublishedReplyCountsByRootIds(
  db: DB,
  target: CommentTarget,
  rootIds: Array<number>,
) {
  const counts = new Map<number, number>();
  if (rootIds.length === 0) {
    return counts;
  }

  const rows = await db
    .select({
      rootId: CommentsTable.rootId,
      value: count(),
    })
    .from(CommentsTable)
    .where(
      and(
        targetCondition(target),
        inArray(CommentsTable.rootId, rootIds),
        eq(CommentsTable.status, "published"),
      ),
    )
    .groupBy(CommentsTable.rootId);

  for (const row of rows) {
    if (row.rootId != null) {
      counts.set(row.rootId, row.value);
    }
  }
  return counts;
}

export async function getReplyCountByRootId(
  db: DB,
  target: CommentTarget,
  rootId: number,
  options: {
    status?: CommentStatus | Array<CommentStatus>;
  } = {},
) {
  const { status } = options;

  const conditions = buildCommentWhereClause({
    target,
    rootId,
    status,
  });

  const result = await db
    .select({ count: count() })
    .from(CommentsTable)
    .where(conditions);

  return result[0].count;
}

/**
 * A reply also carries who it answers. The answered Comment is on D1 with
 * it, its author in TiDB, so both resolve after the page query.
 */
async function withReplyTo<T extends CommentListRow>(db: DB, rows: Array<T>) {
  const replyIds = [
    ...new Set(
      rows.flatMap((row) =>
        row.replyToCommentId === null ? [] : [row.replyToCommentId],
      ),
    ),
  ];
  const targets =
    replyIds.length === 0
      ? []
      : await db
          .select({ id: CommentsTable.id, userId: CommentsTable.userId })
          .from(CommentsTable)
          .where(inArray(CommentsTable.id, replyIds));
  const authorIds = [
    ...new Set(targets.flatMap((row) => (row.userId ? [row.userId] : []))),
  ];
  const authors =
    authorIds.length === 0
      ? []
      : await db
          .select({ id: user.id, name: user.name })
          .from(user)
          .where(inArray(user.id, authorIds));
  const authorById = new Map(authors.map((author) => [author.id, author]));
  const targetById = new Map(targets.map((row) => [row.id, row.userId]));
  const withAuthor = await withAuthors(db, rows);
  return withAuthor.map((row) => {
    const authorId =
      row.replyToCommentId === null
        ? null
        : (targetById.get(row.replyToCommentId) ?? null);
    const author = authorId ? authorById.get(authorId) : undefined;
    return {
      ...row,
      replyTo: author ?? null,
    };
  });
}

function selectReplies(db: DB) {
  return db.select(commentListColumns).from(CommentsTable);
}

export async function getRepliesByRootId(
  db: DB,
  target: CommentTarget,
  rootId: number,
  options: {
    offset?: number;
    limit?: number;
  } = {},
) {
  const { offset = 0, limit = COMMENT_PAGE_SIZE } = options;

  const rows = await selectReplies(db)
    .where(and(targetCondition(target), eq(CommentsTable.rootId, rootId)))
    .orderBy(CommentsTable.createdAt, CommentsTable.id)
    .limit(Math.min(limit, 100))
    .offset(offset);
  return withReplyTo(db, rows);
}

/** The first replies of every given root in one query, not one per root. */
export async function getReplyPreviewsByRootIds(
  db: DB,
  target: CommentTarget,
  rootIds: Array<number>,
) {
  const previews = new Map<
    number,
    Awaited<ReturnType<typeof getRepliesByRootId>>
  >();
  if (rootIds.length === 0) {
    return previews;
  }

  const ranked = db
    .select({
      id: CommentsTable.id,
      position:
        sql<number>`row_number() over (partition by ${CommentsTable.rootId} order by ${CommentsTable.createdAt}, ${CommentsTable.id})`.as(
          "position",
        ),
    })
    .from(CommentsTable)
    .where(and(targetCondition(target), inArray(CommentsTable.rootId, rootIds)))
    .as("ranked_replies");

  const page = await selectReplies(db)
    .innerJoin(ranked, eq(CommentsTable.id, ranked.id))
    .where(lte(ranked.position, COMMENT_REPLY_PREVIEW_LIMIT))
    .orderBy(CommentsTable.createdAt, CommentsTable.id);
  const rows = await withReplyTo(db, page);

  for (const row of rows) {
    if (row.rootId == null) {
      continue;
    }
    const replies = previews.get(row.rootId);
    if (replies) {
      replies.push(row);
    } else {
      previews.set(row.rootId, [row]);
    }
  }
  return previews;
}

/**
 * A User's own Comments, newest first, each with what names its page: the
 * Post's public slug (null while the Post is not public), or the Moment's
 * text and whether it has a video, from which its heading is made.
 */
export async function getCommentsByUserId(
  db: DB,
  userId: string,
  options: {
    offset?: number;
    limit?: number;
    status?: CommentStatus | Array<CommentStatus>;
  } = {},
) {
  const { offset = 0, limit = COMMENT_PAGE_SIZE, status } = options;

  const conditions = buildCommentWhereClause({ userId, status });

  const comments = await db
    .select({
      comment: CommentsTable,
      postSlug: PostsTable.publicSlug,
    })
    .from(CommentsTable)
    .leftJoin(PostsTable, eq(CommentsTable.postId, PostsTable.id))
    .where(conditions)
    .orderBy(desc(CommentsTable.createdAt))
    .limit(Math.min(limit, 100))
    .offset(offset);

  const headings = await momentHeadingsByIds(
    db,
    comments.flatMap((row) =>
      row.comment.momentId === null ? [] : [row.comment.momentId],
    ),
  );
  return comments.map((row) => {
    const heading =
      row.comment.momentId === null
        ? undefined
        : headings.get(row.comment.momentId);
    return {
      ...row,
      momentText: heading?.text ?? null,
      momentStartsWithVideo: heading?.startsWithVideo ?? false,
    };
  });
}

export async function updateComment(
  db: DB,
  id: number,
  data: Partial<Omit<typeof CommentsTable.$inferInsert, "id" | "createdAt">>,
) {
  const [comment] = await db
    .update(CommentsTable)
    .set(data)
    .where(eq(CommentsTable.id, id))
    .returning();
  return comment;
}

export async function getCommentAuthorWithEmail(db: DB, commentId: number) {
  const [comment] = await db
    .select({ userId: CommentsTable.userId })
    .from(CommentsTable)
    .where(eq(CommentsTable.id, commentId))
    .limit(1);
  if (!comment?.userId) return null;

  const [author] = await db
    .select({ name: user.name, email: user.email, role: user.role })
    .from(user)
    .where(eq(user.id, comment.userId))
    .limit(1);
  if (!author?.name || !author.email) return null;

  return {
    id: comment.userId,
    name: author.name,
    email: author.email,
    role: author.role,
  };
}

/** Handling a Comment is bookkeeping, not an edit: `updated_at` stays. */
export const keepUpdatedAt = { updatedAt: sql`${CommentsTable.updatedAt}` };

/** Sets when an Admin handled a Comment; null puts it back in the queue. */
export async function setCommentHandledAt(
  db: DB,
  id: number,
  handledAt: Date | null,
) {
  const [comment] = await db
    .update(CommentsTable)
    .set({ handledAt, ...keepUpdatedAt })
    .where(eq(CommentsTable.id, id))
    .returning({ id: CommentsTable.id });
  return comment ?? null;
}

/** Marks a Comment handled unless it already is, keeping the first time. */
export async function markCommentHandledOnce(
  db: DB,
  id: number,
  handledAt: Date,
) {
  await db
    .update(CommentsTable)
    .set({ handledAt, ...keepUpdatedAt })
    .where(and(eq(CommentsTable.id, id), isNull(CommentsTable.handledAt)));
}
