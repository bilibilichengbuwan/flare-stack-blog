import { z } from "zod";
import * as AuthService from "@/features/auth/service/auth.service";
import { browserAuthProcedure } from "@/lib/orpc/procedure";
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

export default {
  passwordStatus,
  setPassword,
};
