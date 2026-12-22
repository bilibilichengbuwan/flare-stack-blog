import { Link } from "@tanstack/react-router";
import { ExpandableSidebarCard } from "@/components/layout/expandable-sidebar-card";

const ROW =
  "fuwari-widget-row flex items-center h-10 rounded-lg pl-2 hover:pl-3 hover:bg-(--theme-plain-bg-hover) active:bg-(--theme-plain-bg-active) transition-all text-(--theme-widget-row-color) hover:text-(--theme-accent) @xs/card:mx-0 @xs/card:h-8 @xs/card:w-auto @xs/card:max-w-full @xs/card:rounded-(--theme-chip-radius) @xs/card:bg-(--theme-chip-bg,var(--theme-tonal-bg)) @xs/card:shadow-[inset_0_0_0_1px_var(--theme-chip-edge,transparent)] @xs/card:px-3 @xs/card:text-sm @xs/card:text-(--theme-tonal-fg) @xs/card:hover:bg-(--theme-tonal-bg-hover) @xs/card:hover:text-(--theme-tonal-fg) @xs/card:active:bg-(--theme-tonal-bg-active) dark:@xs/card:text-(--fuwari-fg-75) dark:@xs/card:hover:text-(--fuwari-fg-75)";

/** The sidebar's way into the built-in shop (/shop) and the reader's orders. */
export function ShopSidebarCard() {
  return (
    <ExpandableSidebarCard
      title="商店"
      long={false}
      expanded
      onExpand={() => {}}
    >
      <Link to="/shop" className={ROW}>
        逛商店
      </Link>
      <Link to="/shop/orders" className={ROW}>
        我的订单
      </Link>
    </ExpandableSidebarCard>
  );
}
