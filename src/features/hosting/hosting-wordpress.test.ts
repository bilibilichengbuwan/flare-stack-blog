import { describe, expect, it } from "vitest";
import { parseWpInstall } from "./hosting-wordpress";

const ok = {
  title: "我的博客",
  adminUser: "admin",
  adminEmail: "a@example.com",
  adminPassword: "password123",
};

describe("parseWpInstall", () => {
  it("accepts a normal install form", () => {
    expect(parseWpInstall(ok)).toEqual(ok);
  });

  it("defaults and trims the title", () => {
    const parsed = parseWpInstall({ ...ok, title: "  " });
    expect(typeof parsed === "object" && parsed.title).toBe("我的博客");
  });

  it("refuses bad admin user, email and short password", () => {
    expect(typeof parseWpInstall({ ...ok, adminUser: "a b" })).toBe("string");
    expect(typeof parseWpInstall({ ...ok, adminUser: "" })).toBe("string");
    expect(typeof parseWpInstall({ ...ok, adminEmail: "nope" })).toBe("string");
    expect(typeof parseWpInstall({ ...ok, adminPassword: "short" })).toBe(
      "string",
    );
    expect(typeof parseWpInstall({})).toBe("string");
  });
});
