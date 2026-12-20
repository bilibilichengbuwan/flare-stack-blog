import { useEffect, useRef } from "react";
import { clientEnv } from "@/lib/env/client.env";
import { getLocale } from "@/paraglide/runtime";

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

let scriptPromise: Promise<void> | null = null;

function loadAdSense(clientId: string): Promise<void> {
  // The verification snippet in the root <head> already loads the script;
  // pushing to the adsbygoogle queue before it arrives is supported.
  if (
    document.querySelector(
      'script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]',
    )
  ) {
    return Promise.resolve();
  }
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.async = true;
      script.crossOrigin = "anonymous";
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId)}`;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("adsense load failed"));
      document.head.appendChild(script);
    });
  }
  return scriptPromise;
}

/**
 * One restrained, manual AdSense slot. No Auto ads, no vignette/anchor
 * formats: the script loads lazily only when the slot nears the viewport,
 * and nothing renders until the publisher/slot IDs are configured.
 */
export function AdSlot({ slot }: { slot: "post" | "footer" }) {
  const env = clientEnv();
  const clientId = env.VITE_ADSENSE_CLIENT_ID;
  const slotId =
    slot === "post" ? env.VITE_ADSENSE_SLOT_POST : env.VITE_ADSENSE_SLOT_FOOTER;
  const ref = useRef<HTMLDivElement>(null);
  const pushed = useRef(false);

  useEffect(() => {
    if (!clientId || !slotId || !ref.current) return;
    const el = ref.current;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting) || pushed.current) return;
        pushed.current = true;
        observer.disconnect();
        loadAdSense(clientId)
          .then(() => {
            (window.adsbygoogle = window.adsbygoogle || []).push({});
          })
          .catch(() => {
            el.style.display = "none";
          });
      },
      { rootMargin: "200px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [clientId, slotId]);

  if (!clientId || !slotId) return null;

  return (
    <div ref={ref} className="my-6 w-full overflow-hidden text-center">
      <div className="mb-1 text-[11px] tracking-widest opacity-40">
        {getLocale() === "en" ? "Advertisement" : "广告"}
      </div>
      <ins
        className="adsbygoogle block"
        style={{ display: "block", minHeight: 90 }}
        data-ad-client={clientId}
        data-ad-slot={slotId}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </div>
  );
}
