import { describe, expect, it } from "vitest";
import {
  AI_TOOLS,
  describeToolCall,
  parseToolCall,
  sanitizeForModel,
} from "./ai-tools.server";

describe("ai tools", () => {
  it("parses a tool block and rejects unknown tools", () => {
    expect(
      parseToolCall('```tool\n{"name":"get_post","args":{"slug":"x"}}\n```'),
    ).toEqual({ name: "get_post", args: { slug: "x" } });
    expect(parseToolCall('```tool\n{"name":"rm_rf","args":{}}\n```')).toBeNull();
    expect(parseToolCall("普通回复")).toBeNull();
  });

  it("covers blog features with writes flagged", () => {
    const names = AI_TOOLS.map((t) => t.name);
    for (const n of [
      "get_post",
      "my_sites",
      "write_site_file",
      "my_certs",
      "my_orders",
      "my_oauth_apps",
      "my_profile",
      "site_status",
      "list_tools",
    ]) {
      expect(names).toContain(n);
    }
    expect(AI_TOOLS.find((t) => t.name === "write_site_file")?.write).toBe(true);
    expect(AI_TOOLS.find((t) => t.name === "get_post")?.write).toBe(false);
  });

  it("strips secrets before model and describes writes without content", () => {
    expect(
      sanitizeForModel({
        db: { host: "h", password: "p" },
        clientSecret: "s",
        name: "n",
      }),
    ).toEqual({ db: { host: "h" }, name: "n" });
    const desc = describeToolCall({
      name: "write_site_file",
      args: { slug: "a", path: "index.html", content: "SECRET-CONTENT" },
    });
    expect(desc).toContain("index.html");
    expect(desc).not.toContain("SECRET-CONTENT");
  });
});
