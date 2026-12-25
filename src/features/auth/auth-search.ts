import { z } from "zod/mini";

/**
 * `?redirectTo=` of the sign-in page, plus the `error` pair an OAuth
 * callback redirects back with when sign-in is refused (a banned account
 * comes back as `error=BANNED_USER` with the reason in the description).
 */
export const loginSearchSchema = z.object({
  redirectTo: z.optional(z.string()),
  error: z.optional(z.string()),
  error_description: z.optional(z.string()),
});

/** `?token=` of a live reset link, or `?error=INVALID_TOKEN` for a spent one. */
export const resetPasswordSearchSchema = z.object({
  token: z.optional(z.string()),
  error: z.optional(z.string()),
});

/** The same of an old entry point, which leads to the sign-in page whatever it is given. */
export const legacyAuthSearchSchema = z.object({
  redirectTo: z.catch(z.optional(z.string()), undefined),
});
