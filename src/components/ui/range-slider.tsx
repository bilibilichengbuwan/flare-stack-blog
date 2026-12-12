import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * A slider over a range of numbers. The track and thumb are the caller's
 * to draw (a hue spectrum, say) through `className`; name it with
 * `aria-label` or `aria-labelledby`.
 */
export function RangeSlider({
  className,
  ...props
}: Omit<ComponentProps<"input">, "type">) {
  return (
    <input type="range" {...props} className={cn("fuwari-range", className)} />
  );
}
