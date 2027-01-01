import { describe, expect, it } from "vitest";
import { getTidbDb, withTidbRequestScope } from "./client";

/**
 * Workers binds sockets to the request that created them, so the
 * mysql2 pool must be per request: sharing one pool across requests
 * made the first TiDB query of later requests fail fast (the
 * intermittent OAuth authorize 500 / shop 503). Pool creation is
 * lazy (no connection until a query runs), so a fake host is safe.
 */
const env = {
  TIDB_HOST: "tidb.invalid:4000",
  TIDB_USER: "user",
  TIDB_PASSWORD: "password",
  TIDB_BLOG_DB: "blog",
} as unknown as Env;

describe("withTidbRequestScope", () => {
  it("shares one pool inside a request, never across requests", async () => {
    const first = await withTidbRequestScope(async () => {
      const a = await getTidbDb(env);
      const b = await getTidbDb(env);
      expect(b).toBe(a);
      return a;
    });
    const second = await withTidbRequestScope(() => getTidbDb(env));
    expect(second).not.toBe(first);
  });

  it("keeps concurrent requests apart", async () => {
    const [a, b] = await Promise.all([
      withTidbRequestScope(() => getTidbDb(env)),
      withTidbRequestScope(() => getTidbDb(env)),
    ]);
    expect(a).not.toBe(b);
  });
});
