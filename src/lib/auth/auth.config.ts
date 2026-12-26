import { apiKey } from "@better-auth/api-key";
import type { BetterAuthOptions } from "better-auth";
import { admin } from "better-auth/plugins";

export function createAuthConfig() {
  return {
    session: {
      // Readers visit rarely; a month-long session that slides on use spares
      // them a new Sign-in Code on most visits.
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      // Better Auth's default freshAge (24h) makes /list-sessions refuse
      // any session older than a day with SESSION_NOT_FRESH, so the
      // account page's 登录设备 tab could never load for a returning
      // reader on a month-long session. Listing (and revoking) one's own
      // sessions is the remedy for a suspect session, not a risk to gate
      // behind a fresh sign-in.
      freshAge: 0,
      storeSessionInDatabase: true,
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60,
      },
    },
    user: {
      additionalFields: {
        mutedAt: {
          type: "date",
          required: false,
          input: false,
        },
      },
    },
    plugins: [
      admin({
        // Sign-in (email code and GitHub alike) is refused at session
        // creation; the message names the ban and the owner's reason.
        bannedUserMessage: (user) => {
          const reason =
            typeof user.banReason === "string" && user.banReason.trim()
              ? user.banReason.trim()
              : "违反服务条款";
          return `您的账号已被封禁。理由：${reason}（Your account has been banned. Reason: ${reason}）`;
        },
      }),
      apiKey({
        enableSessionForAPIKeys: true,
        requireName: true,
        // A paired key is named "<agent name> · <date>", the agent name up to
        // 50 characters, and marked as created by Pairing in its metadata.
        maximumNameLength: 64,
        enableMetadata: true,
        defaultPrefix: "fsb_",
        rateLimit: { enabled: false },
        keyExpiration: {
          defaultExpiresIn: null,
          disableCustomExpiresTime: true,
        },
      }),
    ],
  } satisfies BetterAuthOptions;
}
