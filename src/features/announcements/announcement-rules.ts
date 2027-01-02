export interface AnnouncementWindow {
  status: string;
  startsAt: number | null;
  endsAt: number | null;
  pinned: number;
  createdAt: number;
}

/** 公告当前是否对访客可见：已发布且在生效窗口内。 */
export function isAnnouncementActive(
  item: AnnouncementWindow,
  now: number,
): boolean {
  if (item.status !== "published") return false;
  if (item.startsAt !== null && item.startsAt > now) return false;
  if (item.endsAt !== null && item.endsAt <= now) return false;
  return true;
}

/** 置顶在前，其余按创建时间倒序。 */
export function sortAnnouncements<T extends AnnouncementWindow>(
  items: Array<T>,
): Array<T> {
  return [...items].sort(
    (a, b) => b.pinned - a.pinned || b.createdAt - a.createdAt,
  );
}

/** 生效/过期时间校验：过期必须晚于生效。 */
export function validWindow(
  startsAt: number | null,
  endsAt: number | null,
): boolean {
  if (startsAt !== null && !Number.isFinite(startsAt)) return false;
  if (endsAt !== null && !Number.isFinite(endsAt)) return false;
  if (startsAt !== null && endsAt !== null && endsAt <= startsAt) return false;
  return true;
}
