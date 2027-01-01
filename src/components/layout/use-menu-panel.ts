import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
} from "react";
import { MOTION, useMotionPresence } from "@/hooks/use-motion";

/**
 * The panel a navbar opens around the public menu (mobile-menu.tsx), from the
 * compact menu button or from the account button. It closes on a navigation,
 * a press outside, Escape, a resize, and when focus leaves it; opening moves
 * focus to its first item and Escape gives it back to the button.
 *
 * With `coversPage`, the compact menu is a panel as large as the window: the
 * page behind it does not scroll while it is open.
 */
export function useMenuPanel(
  pathname: string,
  { coversPage = false }: { coversPage?: boolean } = {},
) {
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const present = useMotionPresence(open, MOTION.popover);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  // When a swipe opened the panel. Chrome synthesises a click where the
  // finger lifts, by then over the scrim or a drawer link, and that click
  // would close (or navigate) at once; presses and clicks are ignored for
  // a short window after a gesture-open. Button opens need no guard: the
  // click that opened it has already been delivered.
  const gestureOpenedAtRef = useRef(Number.NEGATIVE_INFINITY);
  const clickGuarded = () =>
    performance.now() - gestureOpenedAtRef.current < 400;

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    panelRef.current
      ?.querySelector<HTMLElement>("a, button")
      ?.focus({ preventScroll: true });
    const pointer = (event: PointerEvent) => {
      if (clickGuarded()) return;
      const target = event.target as Node;
      if (
        !panelRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      )
        setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    // Only a width change closes the panel (crossing a breakpoint, say).
    // Height-only resizes are Chrome's address bar showing and hiding as
    // the page moves; closing on those made the drawer bounce shut.
    let lastWidth = window.innerWidth;
    const resize = () => {
      if (window.innerWidth === lastWidth) return;
      lastWidth = window.innerWidth;
      setOpen(false);
    };
    document.addEventListener("pointerdown", pointer);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", pointer);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", resize);
    };
  }, [open]);

  const covering = coversPage && open && mobile;
  useEffect(() => {
    if (!covering) return;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = overflow;
    };
  }, [covering]);

  return {
    open,
    /** Whether the open panel is the compact menu, not the account menu. */
    mobile,
    /** Mounted: open, or still playing its exit. */
    present,
    /** Opens the panel from `button`, or closes it. */
    toggle: (button: HTMLButtonElement, compact: boolean) => {
      triggerRef.current = button;
      gestureOpenedAtRef.current = Number.NEGATIVE_INFINITY;
      setMobile(compact);
      setOpen((value) => !value);
    },
    close: () => setOpen(false),
    /** Opens the panel without a button (edge-swipe gesture). */
    openPanel: (compact: boolean) => {
      gestureOpenedAtRef.current = performance.now();
      setMobile(compact);
      setOpen(true);
    },
    /**
     * For a scrim beside the panel: true while the click Chrome
     * synthesises after a swipe-open should be swallowed, not close.
     */
    clickGuarded,
    /** For the panel element; add its id and classes. */
    panelProps: {
      ref: panelRef,
      "data-state": open ? "open" : "closing",
      /** The compact menu, which a shell may give a form of its own. */
      "data-compact": mobile,
      inert: !open,
      "aria-hidden": !open,
      onClickCapture: (event: MouseEvent<HTMLDivElement>) => {
        if (!clickGuarded()) return;
        event.preventDefault();
        event.stopPropagation();
      },
      onBlur: (event: FocusEvent<HTMLDivElement>) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget as Node) &&
          event.relatedTarget !== triggerRef.current
        )
          setOpen(false);
      },
    },
  };
}
