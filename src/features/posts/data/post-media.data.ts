import type { JSONContent } from "@tiptap/react";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { DualBatchItem } from "@/lib/db";
import { extractAllImageKeys } from "@/features/posts/utils/content";
import {
  MediaTable,
  MomentImagesTable,
  PostMediaTable,
  PostRevisionMediaTable,
  PostRevisionsTable,
  PostsTable,
  type PublicPostSnapshot,
} from "@/lib/db/schema";

export type PostMediaSource = {
  id: number;
  saveToken: string;
  contentJson: JSONContent | null;
  publicSnapshotJson: PublicPostSnapshot | null;
  coverMediaId: number | null;
};

function referencedImageKeys(
  contentJson: JSONContent | null | undefined,
  snapshotContentJson: JSONContent | null | undefined,
) {
  return [
    ...new Set([
      ...extractAllImageKeys(contentJson ?? null),
      ...extractAllImageKeys(snapshotContentJson ?? null),
    ]),
  ];
}

function sameMediaIdSet(existing: Array<number>, next: Set<number>) {
  if (existing.length !== next.size) return false;
  return existing.every((mediaId) => next.has(mediaId));
}

/**
 * Sets the Media the Post uses (`post_media`) to what `post`, as read, refers
 * to. It writes only while the Post still carries the saveToken of that read:
 * a write landing since then syncs after it, and a sync from an older read
 * must not drop what that write added. Adding never waits for a sync: a save
 * records the Media its body adds in the same batch (`mediaReferenceGuards`),
 * so a sync only ever removes what is no longer used.
 */
export async function syncPostMedia(db: DB, post: PostMediaSource) {
  const usedKeys = referencedImageKeys(
    post.contentJson,
    post.publicSnapshotJson?.contentJson,
  );
  const snapshotCoverKey = post.publicSnapshotJson?.cover?.key;
  if (snapshotCoverKey) usedKeys.push(snapshotCoverKey);

  const mediaIds = new Set<number>();
  if (post.coverMediaId != null) mediaIds.add(post.coverMediaId);
  if (post.publicSnapshotJson?.cover?.mediaId != null) {
    mediaIds.add(post.publicSnapshotJson.cover.mediaId);
  }

  if (usedKeys.length > 0) {
    const mediaRecords = await db
      .select({ id: MediaTable.id })
      .from(MediaTable)
      .where(inArray(MediaTable.key, usedKeys));
    for (const media of mediaRecords) mediaIds.add(media.id);
  }

  const existing = await db
    .select({ mediaId: PostMediaTable.mediaId })
    .from(PostMediaTable)
    .where(eq(PostMediaTable.postId, post.id));
  const existingIds = existing.map((row) => row.mediaId);
  if (sameMediaIdSet(existingIds, mediaIds)) return;

  const readCurrent = sql`EXISTS (SELECT 1 FROM ${PostsTable} WHERE ${PostsTable.id} = ${post.id} AND ${PostsTable.saveToken} = ${post.saveToken})`;
  const statements: Array<DualBatchItem> = [];
  if (existingIds.length > 0) {
    statements.push(
      db
        .delete(PostMediaTable)
        .where(and(eq(PostMediaTable.postId, post.id), readCurrent)),
    );
  }
  // The Media ids were looked up in TiDB above; `post_media` is on D1, so
  // each row is recorded by id under the same saveToken guard. A Media
  // deleted since the lookup leaves a row the next sync drops.
  for (const mediaId of mediaIds) {
    statements.push(
      db
        .insert(PostMediaTable)
        .select(sql`SELECT ${post.id}, ${mediaId} WHERE ${readCurrent}`),
    );
  }
  const [head, ...rest] = statements;
  if (!head) return;
  await db.batch([head, ...rest]);
}

/**
 * Which of `keys` no Media has.
 */
export async function findMissingMediaKeys(db: DB, keys: Array<string>) {
  const unique = [...new Set(keys)];
  if (unique.length === 0) return [];
  const found = await db
    .select({ key: MediaTable.key })
    .from(MediaTable)
    .where(inArray(MediaTable.key, unique));
  const existing = new Set(found.map((media) => media.key));
  return unique.filter((key) => !existing.has(key));
}

/**
 * Statements, for the batch that writes a Post, that record the Post as
 * using the Media with `keys` and `mediaIds`. They apply once the Post
 * (`postId`, when the write knows it) carries `saveToken`, the token that
 * write sets. `media` lives in TiDB while the batch runs on D1, so the
 * keys are resolved to ids first and a Media that no longer exists fails
 * here, as the batch's NOT NULL failure did before the split
 * (`isMediaGone`). A delete landing between the resolve and the batch can
 * still leave a `post_media` row naming deleted Media; the delete checks
 * `post_media` first, and the next sync drops the row.
 */
export async function mediaReferenceGuards(
  db: DB,
  written: { postId?: number; saveToken: string },
  refs: { keys: Array<string>; mediaIds: Array<number> },
): Promise<Array<DualBatchItem>> {
  const keys = [...new Set(refs.keys)];
  const ids = [...new Set(refs.mediaIds)];
  const found =
    keys.length === 0 && ids.length === 0
      ? []
      : await db
          .select({ id: MediaTable.id, key: MediaTable.key })
          .from(MediaTable)
          .where(
            keys.length > 0 && ids.length > 0
              ? sql`${inArray(MediaTable.key, keys)} OR ${inArray(MediaTable.id, ids)}`
              : keys.length > 0
                ? inArray(MediaTable.key, keys)
                : inArray(MediaTable.id, ids),
          );
  const foundKeys = new Set(found.map((row) => row.key));
  const foundIds = new Set(found.map((row) => row.id));
  if (
    keys.some((key) => !foundKeys.has(key)) ||
    ids.some((id) => !foundIds.has(id))
  ) {
    throw new Error("NOT NULL constraint failed: post_media.media_id");
  }
  const mediaIds = [...new Set(found.map((row) => row.id))];
  const post = sql`(SELECT ${PostsTable.id} FROM ${PostsTable} WHERE ${
    written.postId === undefined
      ? sql`true`
      : sql`${PostsTable.id} = ${written.postId}`
  } AND ${PostsTable.saveToken} = ${written.saveToken})`;
  return mediaIds.map((mediaId) =>
    db
      .insert(PostMediaTable)
      .select(sql`SELECT ${post}, ${mediaId} WHERE ${post} IS NOT NULL`)
      .onConflictDoNothing(),
  );
}

/** Whether a batch failed because Media a guard records was deleted. */
export function isMediaGone(error: unknown) {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (
      /NOT NULL constraint failed:\s*post_media\.media_id/i.test(
        current.message,
      )
    ) {
      return true;
    }
  }
  return false;
}

export async function getPostsByMediaKey(db: DB, key: string) {
  const [media] = await db
    .select({ id: MediaTable.id })
    .from(MediaTable)
    .where(eq(MediaTable.key, key))
    .limit(1);
  if (!media) return [];
  const [posts, revisionPosts] = await Promise.all([
    db
      .select({
        id: PostsTable.id,
        title: PostsTable.title,
        slug: PostsTable.slug,
        status: PostsTable.status,
        coverMediaId: PostsTable.coverMediaId,
        snapshotCoverKey: sql<
          string | null
        >`json_extract(${PostsTable.publicSnapshotJson}, '$.cover.key')`,
        snapshotCoverMediaId: sql<
          number | null
        >`json_extract(${PostsTable.publicSnapshotJson}, '$.cover.mediaId')`,
        mediaId: PostMediaTable.mediaId,
      })
      .from(PostsTable)
      .innerJoin(PostMediaTable, eq(PostsTable.id, PostMediaTable.postId))
      .where(eq(PostMediaTable.mediaId, media.id)),
    db
      .selectDistinct({
        id: PostsTable.id,
        title: PostsTable.title,
        slug: PostsTable.slug,
        status: PostsTable.status,
      })
      .from(PostRevisionMediaTable)
      .innerJoin(
        PostRevisionsTable,
        eq(PostRevisionsTable.id, PostRevisionMediaTable.revisionId),
      )
      .innerJoin(PostsTable, eq(PostsTable.id, PostRevisionsTable.postId))
      .where(eq(PostRevisionMediaTable.mediaId, media.id)),
  ]);

  const linked = posts.map((post) => ({
    id: post.id,
    title: post.title,
    slug: post.slug,
    status: post.status,
    isCover:
      post.coverMediaId === post.mediaId ||
      post.snapshotCoverKey === key ||
      (post.snapshotCoverMediaId != null &&
        Number(post.snapshotCoverMediaId) === post.mediaId),
    revisionsOnly: false,
  }));
  const listed = new Set(linked.map((post) => post.id));
  for (const post of revisionPosts) {
    if (listed.has(post.id)) continue;
    linked.push({ ...post, isCover: false, revisionsOnly: true });
  }
  return linked;
}

// A Moment's images are references like a Post's: the media library treats
// Media a Moment shows as in use.

export async function isMediaInUse(db: DB, key: string): Promise<boolean> {
  const [media] = await db
    .select({ id: MediaTable.id })
    .from(MediaTable)
    .where(eq(MediaTable.key, key))
    .limit(1);
  if (!media) return false;
  const [inPost, inRevision, inMoment] = await Promise.all([
    db
      .select({ id: PostMediaTable.postId })
      .from(PostMediaTable)
      .where(eq(PostMediaTable.mediaId, media.id))
      .limit(1),
    db
      .select({ id: PostRevisionMediaTable.revisionId })
      .from(PostRevisionMediaTable)
      .where(eq(PostRevisionMediaTable.mediaId, media.id))
      .limit(1),
    db
      .select({ id: MomentImagesTable.momentId })
      .from(MomentImagesTable)
      .where(eq(MomentImagesTable.mediaId, media.id))
      .limit(1),
  ]);

  return inPost.length > 0 || inRevision.length > 0 || inMoment.length > 0;
}

export async function getLinkedMediaKeys(
  db: DB,
  keys: Array<string>,
): Promise<Array<string>> {
  if (keys.length === 0) return [];

  const media = await db
    .select({ id: MediaTable.id, key: MediaTable.key })
    .from(MediaTable)
    .where(inArray(MediaTable.key, keys));
  if (media.length === 0) return [];
  const ids = media.map((row) => row.id);
  const [inPosts, inRevisions, inMoments] = await Promise.all([
    db
      .selectDistinct({ mediaId: PostMediaTable.mediaId })
      .from(PostMediaTable)
      .where(inArray(PostMediaTable.mediaId, ids)),
    db
      .selectDistinct({ mediaId: PostRevisionMediaTable.mediaId })
      .from(PostRevisionMediaTable)
      .where(inArray(PostRevisionMediaTable.mediaId, ids)),
    db
      .selectDistinct({ mediaId: MomentImagesTable.mediaId })
      .from(MomentImagesTable)
      .where(inArray(MomentImagesTable.mediaId, ids)),
  ]);
  const linked = new Set(
    [...inPosts, ...inRevisions, ...inMoments].map((row) => row.mediaId),
  );
  return media.filter((row) => linked.has(row.id)).map((row) => row.key);
}
