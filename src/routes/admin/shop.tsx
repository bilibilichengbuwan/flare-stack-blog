import { createFileRoute } from "@tanstack/react-router";
import { ShopAdminPage } from "@/features/shop/components/shop-admin-page";

export const Route = createFileRoute("/admin/shop")({
  ssr: false,
  head: () => ({ meta: [{ title: "商店" }] }),
  component: ShopAdminPage,
});
