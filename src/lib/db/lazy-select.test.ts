import { describe, expect, it } from "vitest";
import { lazySelectBuilder } from "./index";

/**
 * A Drizzle builder is thenable: awaiting it executes the query. The
 * lazy wrapper must replay the recorded chain on the builder itself,
 * not on the rows an early await would have produced (the TiDB login
 * 500: `builder[method] is not a function` on the first chained call).
 */
function thenableBuilder() {
  const calls: Array<string> = [];
  const builder = {
    calls,
    where() {
      calls.push("where");
      return builder;
    },
    limit() {
      calls.push("limit");
      return builder;
    },
    execute: async () => {
      calls.push("execute");
      return [{ id: 1 }];
    },
    // oxlint-disable-next-line unicorn/no-thenable
    then(onFulfilled: (value: unknown) => unknown) {
      calls.push("then-executed");
      return Promise.resolve([{ id: 1 }]).then(onFulfilled);
    },
  };
  return builder;
}

describe("lazySelectBuilder", () => {
  it("replays chained calls on the builder, not its rows", async () => {
    const builder = thenableBuilder();
    const lazy = lazySelectBuilder(async () => ({ builder })) as {
      limit(n: number): { where(): PromiseLike<unknown> };
    };
    const rows = await lazy.limit(1).where();
    expect(rows).toEqual([{ id: 1 }]);
    expect(builder.calls).toEqual(["limit", "where", "then-executed"]);
  });

  it("execute() runs the replayed chain", async () => {
    const builder = thenableBuilder();
    const lazy = lazySelectBuilder(async () => ({ builder })) as {
      where(): { execute(): Promise<unknown> };
    };
    await expect(lazy.where().execute()).resolves.toEqual([{ id: 1 }]);
    expect(builder.calls).toEqual(["where", "execute"]);
  });
});
