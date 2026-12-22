import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/shop/$")({
  server: {
    handlers: {
      GET: async ({ request, context }) => {
        const { handleShop } = await import("@/features/shop/shop.server");
        return handleShop(request, context.env);
      },
      POST: async ({ request, context }) => {
        const { handleShop } = await import("@/features/shop/shop.server");
        return handleShop(request, context.env);
      },
    },
  },
});
