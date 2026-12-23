import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/legacy-login")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleLegacyLogin } =
          await import("@/features/auth/legacy-login.server");
        return handleLegacyLogin(request, context.env);
      },
      POST: async ({ request, context }) => {
        const { handleLegacyLogin } =
          await import("@/features/auth/legacy-login.server");
        return handleLegacyLogin(request, context.env);
      },
    },
  },
});
