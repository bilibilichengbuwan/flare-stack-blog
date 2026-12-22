import { createFileRoute } from "@tanstack/react-router";
import { ShopProductPage } from "@/features/shop/components/shop-page";

export const Route = createFileRoute("/_public/shop_/$slug")({
  component: ProductRoute,
});

function ProductRoute() {
  const { slug } = Route.useParams();
  return <ShopProductPage slug={slug} />;
}
