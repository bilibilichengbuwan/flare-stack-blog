import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GAMES, gameBySlug } from "./games-data";

describe("games registry", () => {
  it("has unique slugs", () => {
    const slugs = GAMES.map((game) => game.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("points every game at a real file under public/play/", () => {
    for (const game of GAMES) {
      // Outside /games/, or the asset would shadow the game page route.
      expect(game.file.startsWith("/play/")).toBe(true);
      expect(
        existsSync(join(process.cwd(), "public", `${game.file}.html`)),
      ).toBe(true);
    }
  });

  it("looks games up by slug", () => {
    expect(gameBySlug("niwan")?.zh.name).toBe("霓湾狂飙");
    expect(gameBySlug("nope")).toBeUndefined();
  });
});
