import type { RefObject } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import capWasmUrl from "@cap.js/wasm/browser/cap_wasm_bg.wasm?url";
import hashwxWasmUrl from "@cap.js/wasm/browser/hashwx.wasm?url";
import { m } from "@/paraglide/messages";
import "./captcha.css";

/**
 * Self-hosted Cap human check (checkbox mode: one tap, then the browser
 * solves a proof-of-work in the background — no picture puzzles, no
 * third-party script). The widget and both WASM files are bundled from
 * node_modules and served same-origin; challenges come from `/cap/`.
 *
 * Visitors whose network looks like a datacenter / proxy exit (the
 * server decides, see `/cap/risk`) additionally get a slider: drag the
 * thumb onto the notch. Residential/mobile visitors never see it.
 */

declare global {
  interface Window {
    __captchaToken?: string | null;
    __slideToken?: string | null;
    CAP_CUSTOM_WASM_URL?: string;
    CAP_CUSTOM_HASHWX_URL?: string;
  }
}

export function getCaptchaToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.__captchaToken || null;
}

export function getSlideToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.__slideToken || null;
}

function setGlobalTokens(captcha: string | null, slide: string | null) {
  if (typeof window === "undefined") return;
  window.__captchaToken = captcha;
  window.__slideToken = slide;
}

interface Risk {
  enabled: boolean;
  slideRequired: boolean;
}

let riskPromise: Promise<Risk> | null = null;

function fetchRisk(): Promise<Risk> {
  if (!riskPromise) {
    riskPromise = fetch("/cap/risk", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) throw new Error("risk check failed");
        const data = (await res.json()) as Partial<Risk>;
        return {
          enabled: data.enabled === true,
          slideRequired: data.slideRequired === true,
        };
      })
      .catch(() => {
        // Unknown risk must not silently drop the check on the client;
        // the server still enforces, and the widget will surface errors.
        riskPromise = null;
        return { enabled: true, slideRequired: false };
      });
  }
  return riskPromise;
}

let widgetLoadPromise: Promise<void> | null = null;

function loadWidget(): Promise<void> {
  if (
    typeof customElements !== "undefined" &&
    customElements.get("cap-widget")
  ) {
    return Promise.resolve();
  }
  if (!widgetLoadPromise) {
    window.CAP_CUSTOM_WASM_URL = capWasmUrl;
    window.CAP_CUSTOM_HASHWX_URL = hashwxWasmUrl;
    widgetLoadPromise = import("cap-widget").then(() => undefined);
  }
  return widgetLoadPromise;
}

interface SlideState {
  challenge: string;
  target: number;
}

function SlideChallenge({
  action,
  onVerify,
  resetSignal,
}: {
  action: string;
  onVerify: (token: string) => void;
  resetSignal: number;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [slide, setSlide] = useState<SlideState | null>(null);
  const [position, setPosition] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "done" | "error">(
    "loading",
  );
  const dragRef = useRef<{
    pointerId: number;
    startedAt: number;
    points: Array<{ x: number; t: number }>;
  } | null>(null);

  const load = useCallback(() => {
    setState("loading");
    setPosition(0);
    fetch("/cap/slide/challenge", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("slide challenge failed");
        const data = (await res.json()) as SlideState;
        setSlide(data);
        setState("ready");
      })
      .catch(() => setState("error"));
  }, [action]);

  useEffect(() => {
    load();
  }, [load, resetSignal]);

  const positionFromEvent = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  };

  const finish = async (finalX: number) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!slide || !drag) return;
    try {
      const res = await fetch("/cap/slide/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          challenge: slide.challenge,
          finalX,
          points: drag.points,
        }),
      });
      const data = (await res.json()) as { success?: boolean; token?: string };
      if (res.ok && data.success && data.token) {
        setState("done");
        onVerify(data.token);
        return;
      }
      throw new Error("slide verify failed");
    } catch {
      setState("error");
      load();
    }
  };

  return (
    <div className="captcha-slide">
      <p className="captcha-slide-label">{m.captcha_slide_label()}</p>
      <div
        ref={trackRef}
        className="captcha-slide-track"
        data-state={state}
        onPointerDown={(event) => {
          if (state !== "ready") return;
          (event.target as HTMLElement).setPointerCapture(event.pointerId);
          const x = positionFromEvent(event.clientX);
          dragRef.current = {
            pointerId: event.pointerId,
            startedAt: performance.now(),
            points: [{ x, t: 0 }],
          };
          setPosition(x);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          const x = positionFromEvent(event.clientX);
          drag.points.push({ x, t: performance.now() - drag.startedAt });
          setPosition(x);
        }}
        onPointerUp={(event) => {
          const drag = dragRef.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          const x = positionFromEvent(event.clientX);
          drag.points.push({ x, t: performance.now() - drag.startedAt });
          setPosition(x);
          void finish(x);
        }}
        onPointerCancel={() => {
          dragRef.current = null;
          setPosition(0);
        }}
      >
        {slide && (
          <span
            className="captcha-slide-notch"
            style={{ left: `${slide.target * 100}%` }}
            aria-hidden="true"
          />
        )}
        <span
          className="captcha-slide-thumb"
          style={{ left: `${position * 100}%` }}
          role="slider"
          aria-label={m.captcha_slide_label()}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(position * 100)}
          tabIndex={0}
          onKeyDown={(event) => {
            if (state !== "ready") return;
            const step =
              event.key === "ArrowRight"
                ? 0.02
                : event.key === "ArrowLeft"
                  ? -0.02
                  : 0;
            if (step !== 0) {
              event.preventDefault();
              const next = Math.min(1, Math.max(0, position + step));
              if (!dragRef.current) {
                dragRef.current = {
                  pointerId: -1,
                  startedAt: performance.now(),
                  points: [{ x: position, t: 0 }],
                };
              }
              dragRef.current.points.push({
                x: next,
                t: performance.now() - dragRef.current.startedAt,
              });
              setPosition(next);
            } else if (event.key === "Enter" && dragRef.current) {
              event.preventDefault();
              void finish(position);
            }
          }}
        >
          ›
        </span>
      </div>
      {state === "error" && (
        <p className="captcha-slide-error">{m.captcha_slide_error()}</p>
      )}
      {state === "done" && (
        <p className="captcha-slide-done">{m.captcha_slide_done()}</p>
      )}
    </div>
  );
}

export interface CaptchaProps {
  onVerify: (token: string) => void;
  onSlideVerify: (token: string) => void;
  onExpire?: () => void;
  action: string;
  enabled: boolean;
  slideRequired: boolean;
  resetSignal: number;
  widgetRef?: RefObject<HTMLElement | null>;
}

export function Captcha({
  onVerify,
  onSlideVerify,
  onExpire,
  action,
  enabled,
  slideRequired,
  resetSignal,
  widgetRef,
}: CaptchaProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!enabled || !containerRef.current) return;
    let mounted = true;
    let widget: HTMLElement | null = null;

    loadWidget()
      .then(() => {
        if (!mounted || !containerRef.current) return;
        widget = document.createElement("cap-widget");
        widget.setAttribute("data-cap-api-endpoint", "/cap/");
        widget.setAttribute("data-cap-action", action);
        widget.setAttribute("data-cap-i18n-initial-state", m.captcha_initial());
        widget.setAttribute(
          "data-cap-i18n-verifying-label",
          m.captcha_verifying(),
        );
        widget.setAttribute("data-cap-i18n-solved-label", m.captcha_solved());
        widget.setAttribute("data-cap-i18n-error-label", m.captcha_error());
        widget.addEventListener("solve", (event) => {
          const detail = (event as CustomEvent<{ token?: string }>).detail;
          if (detail?.token) onVerify(detail.token);
        });
        widget.addEventListener("reset", () => onExpire?.());
        widget.addEventListener("error", () => onExpire?.());
        containerRef.current.replaceChildren(widget);
        if (widgetRef) widgetRef.current = widget;
      })
      .catch(() => {
        // Widget failed to load; submit stays disabled via isPending and
        // the server would reject a tokenless request anyway.
      });

    return () => {
      mounted = false;
      widget?.remove();
      if (widgetRef) widgetRef.current = null;
    };
    // resetSignal remounts the widget for a fresh single-use token.
  }, [enabled, action, onVerify, onExpire, widgetRef, resetSignal]);

  if (!enabled) return null;

  return (
    <div className="captcha-box">
      <div ref={containerRef} className="captcha-widget" />
      {slideRequired && (
        <SlideChallenge
          action={action}
          onVerify={onSlideVerify}
          resetSignal={resetSignal}
        />
      )}
    </div>
  );
}

/**
 * Hook for forms: `{ isPending, token, slideToken, reset, captchaProps }`.
 * Spread `captchaProps` onto `<Captcha />`; send `token` as
 * `X-Captcha-Token` and `slideToken` as `X-Slide-Token`. Tokens are
 * single-use, so call `reset()` after each API call.
 */
export function useCaptcha(action: string) {
  const [token, setToken] = useState<string | null>(null);
  const [slideToken, setSlideToken] = useState<string | null>(null);
  const [risk, setRisk] = useState<Risk | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const widgetRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let mounted = true;
    void fetchRisk().then((value) => {
      if (mounted) setRisk(value);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const onVerify = useCallback(
    (next: string) => {
      setToken(next);
      setGlobalTokens(next, slideToken);
    },
    [slideToken],
  );
  const onSlideVerify = useCallback(
    (next: string) => {
      setSlideToken(next);
      setGlobalTokens(token, next);
    },
    [token],
  );
  const onExpire = useCallback(() => {
    setToken(null);
    setGlobalTokens(null, slideToken);
  }, [slideToken]);

  const reset = useCallback(() => {
    setToken(null);
    setSlideToken(null);
    setGlobalTokens(null, null);
    setResetSignal((value) => value + 1);
  }, []);

  const enabled = risk?.enabled ?? false;
  const slideRequired = risk?.slideRequired ?? false;

  return {
    isPending:
      risk === null ||
      (enabled && !token) ||
      (enabled && slideRequired && !slideToken),
    token,
    slideToken,
    reset,
    captchaProps: {
      onVerify,
      onSlideVerify,
      onExpire,
      action,
      enabled,
      slideRequired,
      resetSignal,
      widgetRef,
    } satisfies CaptchaProps,
  };
}
