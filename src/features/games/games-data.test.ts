import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GAMES, gameBySlug } from "./games-data";

describe("games registry", () => {
  it("has unique slugs", () => {
    const slugs = GAMES.map((game) => game.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("points every game at a real file under public/", () => {
    for (const game of GAMES) {
      expect(game.file.startsWith("/games/")).toBe(true);
      expect(existsSync(join(process.cwd(), "public", game.file))).toBe(true);
    }
  });

  it("looks games up by slug", () => {
    expect(gameBySlug("niwan")?.zh.name).toBe("霓湾狂飙");
    expect(gameBySlug("nope")).toBeUndefined();
  });
});
