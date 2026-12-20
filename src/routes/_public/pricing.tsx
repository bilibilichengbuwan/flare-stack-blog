import { createFileRoute } from "@tanstack/react-router";
import { PricingPage } from "@/features/billing/components/pricing-page";
import { m } from "@/paraglide/messages";

export const Route = createFileRoute("/_public/pricing")({
  component: PricingPage,
  head: () => ({
    meta: [
      { title: m.pricing_title() },
      { name: "description", content: m.pricing_desc() },
    ],
  }),
});
