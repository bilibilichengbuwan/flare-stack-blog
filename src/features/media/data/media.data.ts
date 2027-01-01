import type { SQL } from "drizzle-orm";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  lt,
  notInArray,
  or,
  sql,
  sum,
} from "drizzle-orm";
import type { MediaSort } from "@/features/media/media.schema";
import { momentStartsWithVideo } from "@/features/moments/data/moments.data";
import { containsText } from "@/lib/db/text-match";
import {
  MediaTable,
  MomentImagesTable,
  MomentsTable,
  PostMediaTable,
  PostRevisionMediaTable,
  PostRevisionsTable,
  PostsTable,
  user,
} from "@/lib/db/schema";

export type Media = typeof MediaTable.$inferSelect;

/**
 * What references Media, across the split: `post_media` and
 * `post_revision_media` stayed on D1, `media`, `moment_images` and `user`
 * moved to TiDB. The referenced id sets are read from each side and folded
 * together here; a delete still guards itself on the TiDB side (Moment,
 * Admin avatar) in the deleting statement, and checks the D1 side just
 * before. The old single-statement guarantee across all four references
 * cannot survive the split: a Post write recording the Media in the same
 * instant as a delete can leave a `post_media` row naming deleted Media,
 * which the next sync drops.
 */
async function referencedMediaIds(db: DB): Promise<{
  current: Set<number>;
  all: Set<number>;
  avatarKeys: Set<string>;
}> {
  const [postRows, revisionRows, momentRows, admins] = await Promise.all([
    db.select({ mediaId: PostMediaTable.mediaId }).from(PostMediaTable),
    db
      .select({ mediaId: PostRevisionMediaTable.mediaId })
      .from(PostRevisionMediaTable),
    db.select({ mediaId: MomentImagesTable.mediaId }).from(MomentImagesTable),
    // An Admin's avatar picked from the media library is a reference, like
    // a Post image. Other users' avatar URLs are not, so they cannot pin
    // media.
    db.select({ image: user.image }).from(user).where(eq(user.role, "admin")),
  ]);
  const avatarKeys = new Set<string>();
  for (const admin of admins) {
    const marker = "/images/";
    const at = admin.image?.lastIndexOf(marker) ?? -1;
    if (admin.image && at >= 0) {
      avatarKeys.add(admin.image.slice(at + marker.length).split(/[?#]/)[0]);
    }
  }
  const current = new Set([
    ...postRows.map((row) => row.mediaId),
    ...momentRows.map((row) => row.mediaId),
  ]);
  const all = new Set([...current, ...revisionRows.map((row) => row.mediaId)]);
  return { current, all, avatarKeys };
}

/** Whether the D1 side references this Media, currently or in a revision. */
async function referencedOnD1(
  db: DB,
  mediaId: number,
  includeRevisions: boolean,
): Promise<boolean> {
  const [inPost, inRevision] = await Promise.all([
    db
      .select({ id: PostMediaTable.postId })
      .from(PostMediaTable)
      .where(eq(PostMediaTable.mediaId, mediaId))
      .limit(1),
    includeRevisions
      ? db
          .select({ id: PostRevisionMediaTable.revisionId })
          .from(PostRevisionMediaTable)
          .where(eq(PostRevisionMediaTable.mediaId, mediaId))
          .limit(1)
      : [],
  ]);
  return inPost.length > 0 || inRevision.length > 0;
}

/**
 * The TiDB-side guard a Media delete carries in its own statement: no
 * Moment shows it and no Admin avatar names it. (`instr` with the key
 * after `/images/`, spelled without `||` so MySQL reads it the same.)
 */
const unusedOnTidb = sql`not exists (select 1 from ${MomentImagesTable} where ${MomentImagesTable.mediaId} = ${MediaTable.id}) and not exists (select 1 from ${user} where ${user.role} = 'admin' and instr(${user.image}, ${MediaTable.key}) > instr(${user.image}, '/images/'))`;

export type MediaListItem = Media & {
  postCount: number;
  revisionOnlyPostCount: number;
  revisionCount: number;
  momentCount: number;
  isCover: boolean;
};

export async function insertMedia(
  db: DB,
  data: typeof MediaTable.$inferInsert,
): Promise<Media> {
  const [inserted] = await db.insert(MediaTable).values(data).returning();
  return inserted;
}

export async function findMediaById(db: DB, id: number): Promise<Media | null> {
  const [media] = await db
    .select()
    .from(MediaTable)
    .where(eq(MediaTable.id, id))
    .limit(1);
  return media ?? null;
}

export async function findMediaByKey(
  db: DB,
  key: string,
): Promise<Media | null> {
  const [media] = await db
    .select()
    .from(MediaTable)
    .where(eq(MediaTable.key, key))
    .limit(1);
  return media ?? null;
}

/**
 * Deletes the Media with `key` unless something uses it: a Post (draft,
 * Public Content Snapshot or cover), a Post Revision, a Moment or an Admin's
 * avatar. Returns whether it deleted.
 */
export async function deleteMediaIfUnused(db: DB, key: string) {
  const media = await findMediaByKey(db, key);
  if (!media) return false;
  if (await referencedOnD1(db, media.id, true)) return false;
  const deleted = await db
    .delete(MediaTable)
    .where(and(eq(MediaTable.key, key), unusedOnTidb))
    .returning({ id: MediaTable.id });
  return deleted.length > 0;
}

/**
 * Deletes the Media with `key` and the Post Revisions that use it, unless
 * something current uses it: a Post (draft, Public Content Snapshot or
 * cover), a Moment or an Admin's avatar. A Post's other revisions stay; the
 * deleted revisions' image records go with them through the foreign key.
 * Returns null when it deleted nothing, else how many revisions it deleted.
 */
export async function deleteMediaWithRevisions(db: DB, key: string) {
  const media = await findMediaByKey(db, key);
  if (!media) return null;
  if (await referencedOnD1(db, media.id, false)) return null;
  const revisionRows = await db
    .select({ revisionId: PostRevisionMediaTable.revisionId })
    .from(PostRevisionMediaTable)
    .where(eq(PostRevisionMediaTable.mediaId, media.id));
  const revisionIds = [...new Set(revisionRows.map((row) => row.revisionId))];
  // Delete the Media first, guarded on the TiDB side: if a Moment or an
  // Admin avatar claims it meanwhile, the revisions stay untouched.
  const deleted = await db
    .delete(MediaTable)
    .where(and(eq(MediaTable.key, key), unusedOnTidb))
    .returning({ id: MediaTable.id });
  if (deleted.length === 0) return null;
  if (revisionIds.length > 0) {
    await db
      .delete(PostRevisionsTable)
      .where(inArray(PostRevisionsTable.id, revisionIds));
  }
  return { revisionCount: revisionIds.length };
}

/** Returns false when no Media has `key`. */
export async function updateMediaName(db: DB, key: string, name: string) {
  const renamed = await db
    .update(MediaTable)
    .set({ fileName: name })
    .where(eq(MediaTable.key, key))
    .returning({ id: MediaTable.id });
  return renamed.length > 0;
}

export async function updateMediaFile(
  db: DB,
  key: string,
  data: {
    url: string;
    fileName: string;
    mimeType: string;
    sizeInBytes: number;
    width: number | null | undefined;
    height: number | null | undefined;
  },
): Promise<Media | null> {
  const [updated] = await db
    .update(MediaTable)
    .set({
      url: data.url,
      fileName: data.fileName,
      mimeType: data.mimeType,
      sizeInBytes: data.sizeInBytes,
      width: data.width ?? null,
      height: data.height ?? null,
    })
    .where(eq(MediaTable.key, key))
    .returning();
  return updated ?? null;
}

const DEFAULT_PAGE_SIZE = 20;

/**
 * The cursor is the id of the page's last item under every sort, so it never
 * changes shape. Newest and oldest order by id, which follows the upload
 * order; largest orders by size with the id as tie-break, and continues after
 * the cursor item by comparing against that item's size. An item deleted
 * between two pages ends a largest list early.
 */
function sortPage(sort: MediaSort, cursor: number | undefined, db: DB) {
  if (sort === "oldest") {
    return {
      after: cursor ? gt(MediaTable.id, cursor) : undefined,
      order: [asc(MediaTable.id)],
    };
  }
  if (sort === "largest") {
    const cursorSize = sql`(${db
      .select({ size: MediaTable.sizeInBytes })
      .from(MediaTable)
      .where(eq(MediaTable.id, cursor ?? 0))})`;
    return {
      after: cursor
        ? or(
            sql`${MediaTable.sizeInBytes} < ${cursorSize}`,
            and(
              sql`${MediaTable.sizeInBytes} = ${cursorSize}`,
              lt(MediaTable.id, cursor),
            ),
          )
        : undefined,
      order: [desc(MediaTable.sizeInBytes), desc(MediaTable.id)],
    };
  }
  return {
    after: cursor ? lt(MediaTable.id, cursor) : undefined,
    order: [desc(MediaTable.id)],
  };
}

export async function getMediaList(
  db: DB,
  options?: {
    cursor?: number;
    limit?: number;
    search?: string;
    unusedOnly?: boolean;
    sort?: MediaSort;
  },
): Promise<{ items: Array<MediaListItem>; nextCursor: number | null }> {
  const {
    cursor,
    limit = DEFAULT_PAGE_SIZE,
    search,
    unusedOnly,
    sort = "newest",
  } = options ?? {};

  const { after, order } = sortPage(sort, cursor, db);
  const conditions: Array<SQL> = [];
  if (after) {
    conditions.push(after);
  }
  if (search) {
    conditions.push(containsText(MediaTable.fileName, search));
  }

  if (unusedOnly) {
    const { all, avatarKeys } = await referencedMediaIds(db);
    if (all.size > 0) {
      conditions.push(notInArray(MediaTable.id, [...all]));
    }
    if (avatarKeys.size > 0) {
      conditions.push(notInArray(MediaTable.key, [...avatarKeys]));
    }
  }

  const items: Array<Media> = await db
    .select()
    .from(MediaTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(...order)
    .limit(limit + 1);

  const hasMore = items.length > limit;
  if (hasMore) {
    items.pop();
  }

  const nextCursor = hasMore ? (items[items.length - 1]?.id ?? null) : null;

  return { items: await withUsage(db, items), nextCursor };
}

export async function getUnusedMediaKeys(db: DB): Promise<Array<string>> {
  const { all, avatarKeys } = await referencedMediaIds(db);
  const conditions: Array<SQL> = [];
  if (all.size > 0) conditions.push(notInArray(MediaTable.id, [...all]));
  if (avatarKeys.size > 0) {
    conditions.push(notInArray(MediaTable.key, [...avatarKeys]));
  }
  const rows = await db
    .select({ key: MediaTable.key })
    .from(MediaTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined);
  return rows.map((row) => row.key);
}

export async function getMediaStats(db: DB) {
  const [totals] = await db
    .select({
      totalCount: count(),
      totalBytes: sum(MediaTable.sizeInBytes),
    })
    .from(MediaTable);

  const { all, avatarKeys } = await referencedMediaIds(db);
  const unusedConditions: Array<SQL> = [];
  if (all.size > 0) unusedConditions.push(notInArray(MediaTable.id, [...all]));
  if (avatarKeys.size > 0) {
    unusedConditions.push(notInArray(MediaTable.key, [...avatarKeys]));
  }
  const [unused] = await db
    .select({ unusedCount: count() })
    .from(MediaTable)
    .where(unusedConditions.length > 0 ? and(...unusedConditions) : undefined);

  return {
    totalCount: Number(totals.totalCount ?? 0),
    unusedCount: Number(unused.unusedCount ?? 0),
    totalBytes: Number(totals.totalBytes ?? 0),
  };
}

export async function getTotalMediaSize(db: DB) {
  const stats = await getMediaStats(db);
  return stats.totalBytes;
}

const snapshotCoverMediaId = sql<
  number | null
>`json_extract(${PostsTable.publicSnapshotJson}, '$.cover.mediaId')`;

// D1 binds at most 100 parameters a query, and the cover read binds each id
// twice, so the usage reads take a page's ids this many at a time.
const USAGE_ID_CHUNK = 50;

async function withUsage(
  db: DB,
  items: Array<Media>,
): Promise<Array<MediaListItem>> {
  if (items.length === 0) return [];

  // Each row is about one Media, so the chunks' rows never overlap.
  const allIds = items.map((item) => item.id);
  const chunks = Array.from(
    { length: Math.ceil(allIds.length / USAGE_ID_CHUNK) },
    (_, i) => allIds.slice(i * USAGE_ID_CHUNK, (i + 1) * USAGE_ID_CHUNK),
  );
  const perChunk = async <T>(
    read: (ids: Array<number>) => PromiseLike<Array<T>>,
  ) => (await Promise.all(chunks.map(read))).flat();
  const [postRows, revisionRows, coverRows, momentRows] = await Promise.all([
    perChunk((ids) =>
      db
        .select({
          mediaId: PostMediaTable.mediaId,
          postId: PostMediaTable.postId,
        })
        .from(PostMediaTable)
        .where(inArray(PostMediaTable.mediaId, ids)),
    ),
    perChunk((ids) =>
      db
        .select({
          mediaId: PostRevisionMediaTable.mediaId,
          postId: PostRevisionsTable.postId,
          revisionCount: sql<number>`count(distinct ${PostRevisionsTable.id})`,
        })
        .from(PostRevisionMediaTable)
        .innerJoin(
          PostRevisionsTable,
          eq(PostRevisionsTable.id, PostRevisionMediaTable.revisionId),
        )
        .where(inArray(PostRevisionMediaTable.mediaId, ids))
        .groupBy(PostRevisionMediaTable.mediaId, PostRevisionsTable.postId),
    ),
    perChunk((ids) =>
      db
        .select({
          coverMediaId: PostsTable.coverMediaId,
          snapshotCoverMediaId,
        })
        .from(PostsTable)
        .where(
          or(
            inArray(PostsTable.coverMediaId, ids),
            inArray(snapshotCoverMediaId, ids),
          ),
        ),
    ),
    perChunk((ids) =>
      db
        .select({
          mediaId: MomentImagesTable.mediaId,
          momentCount: sql<number>`count(distinct ${MomentImagesTable.momentId})`,
        })
        .from(MomentImagesTable)
        .where(inArray(MomentImagesTable.mediaId, ids))
        .groupBy(MomentImagesTable.mediaId),
    ),
  ]);
  const momentCounts = new Map(
    momentRows.map((row) => [row.mediaId, Number(row.momentCount)]),
  );

  const groupByMedia = (rows: Array<{ mediaId: number; postId: number }>) => {
    const postIdsById = new Map<number, Set<number>>();
    for (const row of rows) {
      const postIds = postIdsById.get(row.mediaId) ?? new Set<number>();
      postIds.add(row.postId);
      postIdsById.set(row.mediaId, postIds);
    }
    return postIdsById;
  };
  const currentPostIds = groupByMedia(postRows);
  const revisionPostIds = groupByMedia(revisionRows);
  const revisionCounts = new Map<number, number>();
  for (const row of revisionRows) {
    revisionCounts.set(
      row.mediaId,
      (revisionCounts.get(row.mediaId) ?? 0) + Number(row.revisionCount),
    );
  }
  const coverIds = new Set<number>();
  for (const row of coverRows) {
    if (row.coverMediaId != null) coverIds.add(row.coverMediaId);
    if (row.snapshotCoverMediaId != null) {
      coverIds.add(Number(row.snapshotCoverMediaId));
    }
  }

  return items.map((item) => ({
    ...item,
    postCount: currentPostIds.get(item.id)?.size ?? 0,
    // A post that also uses the image in its draft or published version is
    // already in postCount.
    revisionOnlyPostCount: [...(revisionPostIds.get(item.id) ?? [])].filter(
      (postId) => !currentPostIds.get(item.id)?.has(postId),
    ).length,
    revisionCount: revisionCounts.get(item.id) ?? 0,
    momentCount: momentCounts.get(item.id) ?? 0,
    isCover: coverIds.has(item.id),
  }));
}

export async function deleteUnusedMedia(db: DB): Promise<Array<string>> {
  const { all, avatarKeys } = await referencedMediaIds(db);
  const conditions: Array<SQL> = [unusedOnTidb];
  if (all.size > 0) conditions.push(notInArray(MediaTable.id, [...all]));
  if (avatarKeys.size > 0) {
    conditions.push(notInArray(MediaTable.key, [...avatarKeys]));
  }
  const rows = await db
    .delete(MediaTable)
    .where(and(...conditions))
    .returning({ key: MediaTable.key });
  return rows.map((row) => row.key);
}

/**
 * The Moments that show the image, newest first. A Moment that shows it
 * twice is listed once.
 */
export async function getMomentsByMediaKey(db: DB, key: string) {
  return await db
    .selectDistinct({
      id: MomentsTable.id,
      text: MomentsTable.text,
      startsWithVideo: momentStartsWithVideo,
      postedAt: MomentsTable.postedAt,
    })
    .from(MomentImagesTable)
    .innerJoin(MediaTable, eq(MediaTable.id, MomentImagesTable.mediaId))
    .innerJoin(MomentsTable, eq(MomentsTable.id, MomentImagesTable.momentId))
    .where(eq(MediaTable.key, key))
    .orderBy(desc(MomentsTable.postedAt), desc(MomentsTable.id));
}
