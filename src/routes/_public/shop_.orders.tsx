import { createFileRoute } from "@tanstack/react-router";
import { ShopOrdersPage } from "@/features/shop/components/shop-page";

export const Route = createFileRoute("/_public/shop_/orders")({
  component: ShopOrdersPage,
  head: () => ({ meta: [{ title: "我的订单 - chengbuwan blog" }] }),
});
