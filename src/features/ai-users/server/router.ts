import { z } from "zod";
import {
  AiUsersPageSchema,
  BanActionResultSchema,
  BanLogEntrySchema,
  BanUserInputSchema,
  ListAiUsersInputSchema,
  ResetQuotaInputSchema,
  ResetQuotaResultSchema,
  UnbanUserInputSchema,
} from "@/features/ai-users/ai-users.schema";
import * as AiUsersService from "@/features/ai-users/service/ai-users.service";
import { adminProcedure } from "@/lib/orpc/procedure";
import { unwrapResult } from "@/lib/orpc/unwrap-result";

const banErrors = {
  USER_NOT_FOUND: { status: 404, message: "User not found." },
  CANNOT_BAN_ADMIN: { status: 403, message: "An admin cannot be banned." },
} as const;

const list = adminProcedure
  .route({
    method: "GET",
    path: "/admin/ai-users",
    summary: "List users with AI token usage and ban status",
    tags: ["Admin AI Users"],
  })
  .input(ListAiUsersInputSchema)
  .output(AiUsersPageSchema)
  .handler(({ context, input }) => AiUsersService.listAiUsers(context, input));

const ban = adminProcedure
  .errors(banErrors)
  .route({
    method: "POST",
    path: "/admin/ai-users/{userId}/ban",
    summary: "Ban a user with a reason; revokes sessions and emails them",
    tags: ["Admin AI Users"],
  })
  .input(BanUserInputSchema)
  .output(BanActionResultSchema)
  .handler(({ context, input, errors }) =>
    unwrapResult(AiUsersService.banUser(context, input), {
      USER_NOT_FOUND: () => {
        throw errors.USER_NOT_FOUND();
      },
      CANNOT_BAN_ADMIN: () => {
        throw errors.CANNOT_BAN_ADMIN();
      },
    }),
  );

const unban = adminProcedure
  .errors(banErrors)
  .route({
    method: "POST",
    path: "/admin/ai-users/{userId}/unban",
    summary: "Unban a user, optionally emailing them",
    tags: ["Admin AI Users"],
  })
  .input(UnbanUserInputSchema)
  .output(BanActionResultSchema)
  .handler(({ context, input, errors }) =>
    unwrapResult(AiUsersService.unbanUser(context, input), {
      USER_NOT_FOUND: () => {
        throw errors.USER_NOT_FOUND();
      },
    }),
  );

const resetQuota = adminProcedure
  .errors(banErrors)
  .route({
    method: "POST",
    path: "/admin/ai-users/{userId}/reset-quota",
    summary: "Reset a user's AI token quota windows to zero",
    tags: ["Admin AI Users"],
  })
  .input(ResetQuotaInputSchema)
  .output(ResetQuotaResultSchema)
  .handler(({ context, input, errors }) =>
    unwrapResult(AiUsersService.resetUserQuota(context, input), {
      USER_NOT_FOUND: () => {
        throw errors.USER_NOT_FOUND();
      },
    }),
  );

const banLog = adminProcedure
  .route({
    method: "GET",
    path: "/admin/ai-users/ban-log",
    summary: "Recent ban and unban actions",
    tags: ["Admin AI Users"],
  })
  .output(z.array(BanLogEntrySchema))
  .handler(({ context }) => AiUsersService.listBanLog(context));

export default {
  list,
  ban,
  unban,
  resetQuota,
  banLog,
};
