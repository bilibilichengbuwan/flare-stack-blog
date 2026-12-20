import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/billing/$")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleBilling } =
          await import("@/features/billing/billing.server");
        return handleBilling(request, context.env);
      },
      POST: async ({ request, context }) => {
        const { handleBilling } =
          await import("@/features/billing/billing.server");
        return handleBilling(request, context.env);
      },
    },
  },
});
