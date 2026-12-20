import { AI_USERS_PAGE_SIZE } from "@/features/ai-users/ai-users.schema";
import { orpc } from "@/lib/orpc";

export function aiUsersQuery(search: string, page: number) {
  return orpc.aiUsers.list.queryOptions({
    input: {
      search: search.trim() || undefined,
      limit: AI_USERS_PAGE_SIZE,
      offset: (page - 1) * AI_USERS_PAGE_SIZE,
    },
  });
}

export const banLogQuery = orpc.aiUsers.banLog.queryOptions();
