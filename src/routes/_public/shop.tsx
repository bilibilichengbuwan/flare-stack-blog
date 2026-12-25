import { createFileRoute } from "@tanstack/react-router";
import { ShopPage } from "@/features/shop/components/shop-page";

export const Route = createFileRoute("/_public/shop")({
  component: ShopPage,
  head: () => ({
    meta: [
      { title: "商店 - chengbuwan blog" },
      { name: "description", content: "chengbuwan 商店，虚拟与实物商品。" },
    ],
  }),
});
