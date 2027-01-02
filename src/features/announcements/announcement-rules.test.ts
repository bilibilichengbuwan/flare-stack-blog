import { describe, expect, it } from "vitest";
import {
  isAnnouncementActive,
  sortAnnouncements,
  validWindow,
} from "./announcement-rules";

const base = {
  status: "published",
  startsAt: null,
  endsAt: null,
  pinned: 0,
  createdAt: 1000,
};

describe("announcement rules", () => {
  it("only published in-window announcements are active", () => {
    expect(isAnnouncementActive(base, 2000)).toBe(true);
    expect(isAnnouncementActive({ ...base, status: "draft" }, 2000)).toBe(
      false,
    );
    expect(isAnnouncementActive({ ...base, status: "offline" }, 2000)).toBe(
      false,
    );
    expect(isAnnouncementActive({ ...base, startsAt: 3000 }, 2000)).toBe(false);
    expect(isAnnouncementActive({ ...base, endsAt: 2000 }, 2000)).toBe(false);
  });

  it("pinned first, then newest", () => {
    const sorted = sortAnnouncements([
      { ...base, createdAt: 3000 },
      { ...base, pinned: 1, createdAt: 1000 },
      { ...base, createdAt: 2000 },
    ]);
    expect(sorted.map((s) => s.createdAt)).toEqual([1000, 3000, 2000]);
  });

  it("window must end after it starts", () => {
    expect(validWindow(null, null)).toBe(true);
    expect(validWindow(1000, 2000)).toBe(true);
    expect(validWindow(2000, 1000)).toBe(false);
    expect(validWindow(Number.NaN, null)).toBe(false);
  });
});
