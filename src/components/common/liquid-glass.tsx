import { useEffect } from "react";

/**
 * Qyin Liquid Glass 2.0.0 (MIT, see src/lib/liquid-glass/LICENSE-MIT).
 *
 * Decorates every button with the liquid-glass lens + spring press feel.
 * Solid variants (primary / danger / ink / inverse / text) keep their rest
 * look and only show glass while pressed; the rest carry persistent glass.
 * Excluded: editor toolbars and anything under [data-no-glass], drag
 * handles, and menu / listbox / tab items, which own their own gestures.
 * The blog background is CSS, not a samplable canvas, so the optics layer
 * is omitted and the CSS glass renders on its own.
 */

interface QyinHandle {
  destroy: () => void;
  update: (options: Record<string, unknown>) => void;
}

interface QyinGlassApi {
  configure: (options: Record<string, unknown>) => void;
  button: (el: Element, options?: Record<string, unknown>) => QyinHandle;
  get: (el: Element) => QyinHandle | undefined;
  destroy: () => void;
}

declare global {
  interface Window {
    QyinGlass?: QyinGlassApi;
  }
}

const BUTTON_SELECTOR =
  ".fuwari-button, .fuwari-icon-button, button:not(.fuwari-button):not(.fuwari-icon-button)";

const EXCLUDE_SELECTOR =
  '[data-no-glass], .fuwari-drag-handle, [role="menu"], [role="listbox"], [role="tablist"], [contenteditable="true"]';

const SOLID_SELECTOR =
  ".fuwari-button-primary, .fuwari-button-danger, .fuwari-button-ink, .fuwari-button-inverse, .fuwari-button-text, .fuwari-button-tone-danger, .fuwari-icon-button-ink";

function currentTheme(): "dark" | "light" {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

export function LiquidGlass() {
  useEffect(() => {
    let cancelled = false;
    let observer: MutationObserver | undefined;
    let themeObserver: MutationObserver | undefined;
    let idleId: number | undefined;
    let timeoutId: number | undefined;

    const shouldAttach = (glass: QyinGlassApi, el: Element) => {
      if (el.closest(EXCLUDE_SELECTOR)) return false;
      if (el.matches('[role="tab"], [role="menuitem"], [role="option"]'))
        return false;
      const existing = glass.get(el);
      if (existing) {
        // React may drop the foreign lens node on re-render; re-attach then.
        if (!el.querySelector(":scope > .qg-lens")) {
          existing.destroy();
        } else {
          return false;
        }
      }
      return true;
    };

    const attachBatch = (glass: QyinGlassApi, elements: Array<Element>) => {
      const eligible = elements.filter((el) => shouldAttach(glass, el));
      if (eligible.length === 0) return;
      // Batch style reads before writes to avoid forced synchronous reflows.
      const radii = eligible.map((el) => getComputedStyle(el).borderTopLeftRadius);
      eligible.forEach((el, index) => {
        try {
          const radius = radii[index];
          if (radius) {
            (el as HTMLElement).style.setProperty("--qg-radius", radius);
          }
          glass.button(el, {
            appearance: el.matches(SOLID_SELECTOR) ? "interaction" : "persistent",
          });
        } catch {
          // A button that refuses the lens keeps its original look.
        }
      });
    };

    const scan = (
      glass: QyinGlassApi,
      root: Pick<ParentNode, "querySelectorAll">,
    ) => {
      attachBatch(glass, Array.from(root.querySelectorAll(BUTTON_SELECTOR)));
    };

    const start = () => {
      void (async () => {
        await import("@/lib/liquid-glass/core.js");
        await import("@/lib/liquid-glass/button.js");
        if (cancelled) return;
        const glass = window.QyinGlass;
        if (!glass) return;
        glass.configure({ reflection: "soft", theme: currentTheme() });
        scan(glass, document);

        observer = new MutationObserver((mutations) => {
          const added: Array<Element> = [];
          for (const mutation of mutations) {
            mutation.addedNodes.forEach((node) => {
              if (!(node instanceof Element)) return;
              if (node.matches(BUTTON_SELECTOR)) added.push(node);
              node.querySelectorAll(BUTTON_SELECTOR).forEach((el) => added.push(el));
            });
          }
          if (added.length > 0) attachBatch(glass, added);
        });
        observer.observe(document.body, { childList: true, subtree: true });

        themeObserver = new MutationObserver(() => {
          glass.configure({ theme: currentTheme() });
        });
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["class"],
        });
      })();
    };

    if (typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(start, { timeout: 600 });
    } else {
      timeoutId = window.setTimeout(start, 150);
    }

    return () => {
      cancelled = true;
      if (idleId !== undefined && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      observer?.disconnect();
      themeObserver?.disconnect();
      window.QyinGlass?.destroy();
    };
  }, []);

  return null;
}
