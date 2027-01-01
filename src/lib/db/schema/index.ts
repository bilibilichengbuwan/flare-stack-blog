/**
 * Every table the app queries, by the name call sites import. The database
 * is split: posts, comments and their satellites stay on D1 (the SQLite
 * tables in this folder), everything else lives in TiDB and is re-exported
 * from `src/lib/db/tidb` under the same names. `getDb` routes each query
 * by the table object it names; while TiDB is unconfigured the TiDB tables
 * run against D1 instead (see `src/lib/db/index.ts`).
 */
export {
  COMMENT_STATUSES,
  CommentsTable,
  type Comment,
  type CommentStatus,
} from "./comments.table";
export { PostMediaTable, PostRevisionMediaTable } from "./media.table";
export * from "./post-revisions.table";
export * from "./posts.table";
export * from "./search.table";
export * from "../tidb";
