import { useEffect, useRef } from "react";
import { getLocale } from "@/paraglide/runtime";

declare global {
  interface Window {
    atOptions?: Record<string, unknown>;
  }
}

const NATIVE_CONTAINER_ID = "container-ca6c836286703369e550127c5ea055c4";
const NATIVE_SCRIPT_SRC =
  "https://bauval.org/21/ca6c836286703369e550127c5ea055c4";

const BANNERS = {
  mobile: {
    key: "6ed5f19bb7268c4b9800a4d0062d9997",
    width: 320,
    height: 50,
  },
  desktop: {
    key: "a0b1efe362673314ccf02bd35533b44c",
    width: 728,
    height: 90,
  },
} as const;

function AdLabel() {
  return (
    <div className="mb-1 text-[11px] tracking-widest opacity-40">
      {getLocale() === "en" ? "Advertisement" : "广告"}
    </div>
  );
}

/**
 * Append an Adsterra script, retrying once after a pause if the first
 * load fails (a transient network drop should not leave a dead slot;
 * a hard block still ends with the slot hidden, as before).
 */
function appendAdScript(
  el: HTMLDivElement,
  src: string,
  configure?: (script: HTMLScriptElement) => void,
) {
  const attempt = (retriesLeft: number) => {
    const script = document.createElement("script");
    script.dataset.cfasync = "false";
    script.async = true;
    script.fetchPriority = "low";
    configure?.(script);
    script.src = src;
    script.onerror = () => {
      script.remove();
      if (retriesLeft > 0) {
        window.setTimeout(() => attempt(retriesLeft - 1), 3000);
      } else {
        el.style.display = "none";
      }
    };
    el.appendChild(script);
  };
  attempt(1);
}

function loadBanner(el: HTMLDivElement) {
  const banner = window.matchMedia("(min-width: 768px)").matches
    ? BANNERS.desktop
    : BANNERS.mobile;
  el.style.minHeight = `${banner.height}px`;
  window.atOptions = {
    key: banner.key,
    format: "iframe",
    height: banner.height,
    width: banner.width,
    params: {},
  };
  appendAdScript(el, `https://bauval.org/22/${banner.key}`);
}

function useLazyLoad<T extends HTMLElement>(load: (el: T) => void) {
  const ref = useRef<T>(null);
  const loaded = useRef(false);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || loaded.current) return;
        loaded.current = true;
        observer.disconnect();
        loadRef.current(el);
      },
      { rootMargin: "300px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return ref;
}

/**
 * One Adsterra banner: 320x50 on narrow screens, 728x90 on wide ones.
 * Adult ads are off in the Adsterra dashboard. The script loads lazily
 * when the slot nears the viewport and the container reserves its
 * height up front so the page does not jump when the ad fills.
 */
export function AdsterraBanner() {
  const ref = useLazyLoad<HTMLDivElement>(loadBanner);
  return (
    <div className="my-6 w-full overflow-hidden text-center">
      <AdLabel />
      <div
        ref={ref}
        className="mx-auto flex w-full max-w-[728px] items-center justify-center overflow-hidden"
        style={{ minHeight: 50 }}
      />
    </div>
  );
}

/**
 * Adsterra units at the foot of a post: the banner above one native
 * banner (native runs on post pages only).
 */
export function AdsterraPostAds() {
  const nativeRef = useLazyLoad<HTMLDivElement>((el) => {
    appendAdScript(el, NATIVE_SCRIPT_SRC, (script) => {
      script.async = true;
      script.fetchPriority = "low";
    });
  });

  return (
    <div>
      <AdsterraBanner />
      <div
        ref={nativeRef}
        className="mx-auto mb-6 w-full overflow-hidden text-center"
      >
        <div id={NATIVE_CONTAINER_ID} />
      </div>
    </div>
  );
}
