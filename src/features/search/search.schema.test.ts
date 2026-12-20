import { expect, it } from "vitest";
import { SEARCH_QUERY_MAX_LENGTH } from "./search.constants";
import { SearchQuerySchema } from "./search.schema";

it("caps the search query length", () => {
  const base = { v: "1" };
  expect(
    SearchQuerySchema.safeParse({
      ...base,
      q: "a".repeat(SEARCH_QUERY_MAX_LENGTH),
    }).success,
  ).toBe(true);
  expect(
    SearchQuerySchema.safeParse({
      ...base,
      q: "a".repeat(SEARCH_QUERY_MAX_LENGTH + 1),
    }).success,
  ).toBe(false);
});
