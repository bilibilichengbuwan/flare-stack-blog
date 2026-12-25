import { z } from "zod";
import * as AuthService from "@/features/auth/service/auth.service";
import { browserAuthProcedure, publicProcedure } from "@/lib/orpc/procedure";
import { unwrapResult } from "@/lib/orpc/unwrap-result";

const passwordErrors = {
  PASSWORD_ALREADY_SET: {
    status: 400,
    message: "A password is already set.",
  },
  PASSWORD_TOO_SHORT: {
    status: 400,
    message: "The password is too short.",
  },
  PASSWORD_TOO_LONG: {
    status: 400,
    message: "The password is too long.",
  },
} as const;

const passwordStatus = browserAuthProcedure
  .route({
    method: "GET",
    path: "/me/password",
    summary: "Get whether the signed-in User has a password",
    tags: ["Account"],
  })
  .handler(({ context }) => AuthService.getPasswordStatus(context));

const setPassword = browserAuthProcedure
  .errors(passwordErrors)
  .route({
    method: "POST",
    path: "/me/password",
    summary: "Set the first password for the signed-in User",
    tags: ["Account"],
  })
  .input(
    z.object({
      newPassword: z.string().min(8).max(128),
    }),
  )
  .handler(({ context, input, errors }) =>
    unwrapResult(AuthService.setInitialPassword(context, input), {
      PASSWORD_ALREADY_SET: () => {
        throw errors.PASSWORD_ALREADY_SET();
      },
      PASSWORD_TOO_SHORT: () => {
        throw errors.PASSWORD_TOO_SHORT();
      },
      PASSWORD_TOO_LONG: () => {
        throw errors.PASSWORD_TOO_LONG();
      },
    }),
  );

const emailChangeErrors = {
  EMAIL_UNCHANGED: { status: 400, message: "That is already your email." },
  EMAIL_TAKEN: {
    status: 409,
    message: "That email is already used by another account.",
  },
  BAD_CODE: { status: 400, message: "Wrong or expired code." },
  RATE_LIMITED: { status: 429, message: "Too many codes requested." },
} as const;

const googleConfigured = publicProcedure
  .route({
    method: "GET",
    path: "/auth/google-configured",
    summary: "Check if Google sign-in is configured",
    tags: ["Account"],
  })
  .handler(({ context }) => AuthService.getGoogleConfigured(context));

const requestEmailChange = browserAuthProcedure
  .errors(emailChangeErrors)
  .route({
    method: "POST",
    path: "/me/email/change-request",
    summary: "Send a code to the new email",
    tags: ["Account"],
  })
  .input(z.object({ newEmail: z.email().max(254) }))
  .handler(({ context, input, errors }) =>
    unwrapResult(AuthService.requestEmailChange(context, input), {
      EMAIL_UNCHANGED: () => {
        throw errors.EMAIL_UNCHANGED();
      },
      EMAIL_TAKEN: () => {
        throw errors.EMAIL_TAKEN();
      },
      RATE_LIMITED: () => {
        throw errors.RATE_LIMITED();
      },
    }),
  );

const confirmEmailChange = browserAuthProcedure
  .errors(emailChangeErrors)
  .route({
    method: "POST",
    path: "/me/email/change-confirm",
    summary: "Confirm the email change with the code",
    tags: ["Account"],
  })
  .input(z.object({ code: z.string().min(4).max(12) }))
  .handler(({ context, input, errors }) =>
    unwrapResult(AuthService.confirmEmailChange(context, input), {
      BAD_CODE: () => {
        throw errors.BAD_CODE();
      },
      EMAIL_TAKEN: () => {
        throw errors.EMAIL_TAKEN();
      },
    }),
  );

const deleteErrors = {
  ADMIN_ACCOUNT: {
    status: 403,
    message: "Admin accounts cannot self-delete.",
  },
  HAS_HOSTING_SITES: {
    status: 409,
    message: "Delete your hosting sites first.",
  },
  PLAN_ACTIVE: {
    status: 409,
    message: "Your paid plan is still active.",
  },
} as const;

const deleteAccount = browserAuthProcedure
  .errors(deleteErrors)
  .route({
    method: "DELETE",
    path: "/me/account",
    summary: "Delete the signed-in User's account permanently",
    tags: ["Account"],
  })
  .handler(({ context, errors }) =>
    unwrapResult(AuthService.deleteAccount(context), {
      ADMIN_ACCOUNT: () => {
        throw errors.ADMIN_ACCOUNT();
      },
      HAS_HOSTING_SITES: () => {
        throw errors.HAS_HOSTING_SITES();
      },
      PLAN_ACTIVE: () => {
        throw errors.PLAN_ACTIVE();
      },
    }),
  );

export default {
  passwordStatus,
  setPassword,
  googleConfigured,
  requestEmailChange,
  confirmEmailChange,
  deleteAccount,
};
