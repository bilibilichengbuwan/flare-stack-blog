import type PhotoSwipeLightbox from "photoswipe/lightbox";
import { useEffect, type RefObject } from "react";
import { m } from "@/paraglide/messages";

/** Links PhotoSwipe opens; ZoomableImage renders them. */
export const ZOOMABLE_IMAGE_SELECTOR = "a[data-zoomable-image]";

/**
 * Adds to a gallery's lightbox before it starts listening: other options,
 * and handlers for slides other than images. It runs once the library has
 * loaded, so whatever it imports statically is paid by its own page only.
 */
export type PhotoSwipeExtension = (lightbox: PhotoSwipeLightbox) => void;

/**
 * Opens the zoomable images inside `galleryRef` in PhotoSwipe as one gallery:
 * fit to the screen, click or wheel to the original pixels, swipe or arrow
 * keys between images. The library loads after mount and its core on the
 * first click, so pages pay nothing until a reader opens an image.
 * `galleryKey` rebinds it when the gallery element may have been replaced,
 * such as after navigating to another post. `extend`, which must keep its
 * identity across renders, adds to the lightbox (a Moment's videos).
 */
export function usePhotoSwipeGallery(
  galleryRef: RefObject<HTMLElement | null>,
  galleryKey: unknown,
  extend?: PhotoSwipeExtension,
) {
  useEffect(() => {
    const gallery = galleryRef.current;
    if (!gallery) return;

    let lightbox: PhotoSwipeLightbox | null = null;
    let loadPromise: Promise<PhotoSwipeLightbox | null> | null = null;
    let cancelled = false;

    const ensureLightbox = () => {
      if (loadPromise) return loadPromise;
      loadPromise = import("photoswipe/lightbox").then(
        ({ default: PhotoSwipeLightbox }) => {
          if (cancelled) return null;
          const instance = new PhotoSwipeLightbox({
            gallery,
            children: ZOOMABLE_IMAGE_SELECTOR,
            pswpModule: () => import("./photo-swipe-module"),
            showHideAnimationType: "zoom",
            bgOpacity: 0.92,
            wheelToZoom: true,
            // A click on the image goes to its original pixels.
            secondaryZoomLevel: 1,
            maxZoomLevel: 2,
            closeTitle: m.common_close(),
            zoomTitle: m.post_image_zoom(),
            arrowPrevTitle: m.post_image_prev(),
            arrowNextTitle: m.post_image_next(),
            errorMsg: m.post_image_error(),
          });

          // Images saved without a size fall back to the inline image's.
          instance.addFilter("itemData", (itemData) => {
            if (itemData.width && itemData.height) return itemData;
            const img = itemData.element?.querySelector("img");
            if (img?.naturalWidth) {
              itemData.width = img.naturalWidth;
              itemData.height = img.naturalHeight;
            }
            return itemData;
          });

          instance.on("uiRegister", () => {
            instance.pswp?.ui?.registerElement({
              name: "post-caption",
              className: "pswp__post-caption",
              appendTo: "root",
              onInit: (element, pswp) => {
                const update = () => {
                  element.textContent =
                    pswp.currSlide?.data.element?.dataset.caption ?? "";
                };
                pswp.on("change", update);
                update();
              },
            });
          });

          extend?.(instance);
          instance.init();
          lightbox = instance;
          return instance;
        },
      );
      return loadPromise;
    };

    const preloadOnIntent = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest(ZOOMABLE_IMAGE_SELECTOR)
      ) {
        void ensureLightbox();
      }
    };

    const openOnClick = (event: MouseEvent) => {
      if (
        lightbox ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      ) {
        return;
      }
      const link = event.target.closest<HTMLAnchorElement>(
        ZOOMABLE_IMAGE_SELECTOR,
      );
      if (!link || !gallery.contains(link)) return;
      event.preventDefault();
      const links = Array.from(
        gallery.querySelectorAll<HTMLAnchorElement>(ZOOMABLE_IMAGE_SELECTOR),
      );
      const index = links.indexOf(link);
      void ensureLightbox().then((instance) => {
        if (!cancelled && instance && index >= 0) {
          instance.loadAndOpen(index);
        }
      });
    };

    gallery.addEventListener("pointerenter", preloadOnIntent, true);
    gallery.addEventListener("focusin", preloadOnIntent, true);
    gallery.addEventListener("touchstart", preloadOnIntent, {
      capture: true,
      passive: true,
    });
    gallery.addEventListener("click", openOnClick);

    return () => {
      cancelled = true;
      gallery.removeEventListener("pointerenter", preloadOnIntent, true);
      gallery.removeEventListener("focusin", preloadOnIntent, true);
      gallery.removeEventListener("touchstart", preloadOnIntent, true);
      gallery.removeEventListener("click", openOnClick);
      lightbox?.destroy();
    };
  }, [galleryRef, galleryKey, extend]);
}
