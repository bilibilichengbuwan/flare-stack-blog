import { z } from "zod";
import { coercedDate } from "@/lib/orpc/dates";
import { PageOffsetSchema, pageLimitSchema } from "@/lib/orpc/pagination";

export const AI_USERS_PAGE_SIZE = 20;

export const AiUserWindowSchema = z.object({
  name: z.string(),
  limit: z.number(),
  used: z.number(),
  remaining: z.number(),
  resetAt: z.number().nullable(),
});

export const AiUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  role: z.string().nullable(),
  /** Sign-in providers on the account, e.g. ["github"] or ["credential"]. */
  providers: z.array(z.string()),
  plan: z.string(),
  /** Rolling quota windows; null when the usage store could not be read. */
  windows: z.array(AiUserWindowSchema).nullable(),
  /** All-time charged tokens; null when the usage store could not be read. */
  totalUsed: z.number().nullable(),
  lastActiveAt: coercedDate.nullable(),
  createdAt: coercedDate,
  banned: z.boolean(),
  banReason: z.string().nullable(),
});

export const AiUsersPageSchema = z.object({
  items: z.array(AiUserSchema),
  total: z.number(),
});

export const ListAiUsersInputSchema = z.strictObject({
  search: z.string().max(200).optional(),
  limit: pageLimitSchema(100).default(AI_USERS_PAGE_SIZE),
  offset: PageOffsetSchema.default(0),
});

export const BanUserInputSchema = z.strictObject({
  userId: z.string().min(1),
  reason: z.string().trim().min(1).max(500),
});

export const UnbanUserInputSchema = z.strictObject({
  userId: z.string().min(1),
  sendEmail: z.boolean().default(false),
});

export const ResetQuotaInputSchema = z.strictObject({
  userId: z.string().min(1),
});

export const ResetQuotaResultSchema = z.object({
  success: z.boolean(),
  windows: z.array(AiUserWindowSchema),
});

export const BanActionResultSchema = z.object({
  success: z.boolean(),
  emailSent: z.boolean(),
  /** True when no mail went out because the account has no usable email. */
  emailSkipped: z.boolean(),
});

export const BanLogEntrySchema = z.object({
  id: z.number(),
  userId: z.string(),
  userEmail: z.string(),
  actorEmail: z.string(),
  action: z.enum(["ban", "unban"]),
  reason: z.string().nullable(),
  emailSent: z.boolean(),
  createdAt: coercedDate,
});

export type AiUser = z.infer<typeof AiUserSchema>;
export type BanLogEntry = z.infer<typeof BanLogEntrySchema>;
