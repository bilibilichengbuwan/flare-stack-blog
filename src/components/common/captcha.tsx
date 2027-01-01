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
 * One solve is enough: the token stays valid for a short window and a
 * handful of submissions (see `verifyCapToken`), so a wrong password,
 * a resent sign-in code or a corrected form never asks the visitor to
 * solve again. Forms must not reset the widget after a submit attempt.
 */

declare global {
  interface Window {
    __captchaToken?: string | null;
    CAP_CUSTOM_WASM_URL?: string;
    CAP_CUSTOM_HASHWX_URL?: string;
  }
}

export function getCaptchaToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.__captchaToken || null;
}

function setGlobalToken(token: string | null) {
  if (typeof window === "undefined") return;
  window.__captchaToken = token;
}

interface Risk {
  enabled: boolean;
}

let riskPromise: Promise<Risk> | null = null;

function fetchRisk(): Promise<Risk> {
  if (!riskPromise) {
    riskPromise = fetch("/cap/risk", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) throw new Error("risk check failed");
        const data = (await res.json()) as Partial<Risk>;
        return { enabled: data.enabled === true };
      })
      .catch(() => {
        // Unknown risk must not silently drop the check on the client;
        // the server still enforces, and the widget will surface errors.
        riskPromise = null;
        return { enabled: true };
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

export interface CaptchaProps {
  onVerify: (token: string) => void;
  onExpire?: () => void;
  action: string;
  enabled: boolean;
  resetSignal: number;
  widgetRef?: RefObject<HTMLElement | null>;
}

export function Captcha({
  onVerify,
  onExpire,
  action,
  enabled,
  resetSignal,
  widgetRef,
}: CaptchaProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Callbacks live in refs so a re-render (e.g. the token landing in
  // state) never remounts the widget and throws away a solved check.
  const onVerifyRef = useRef(onVerify);
  onVerifyRef.current = onVerify;
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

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
          if (detail?.token) onVerifyRef.current(detail.token);
        });
        widget.addEventListener("reset", () => onExpireRef.current?.());
        widget.addEventListener("error", () => onExpireRef.current?.());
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
    // resetSignal remounts the widget for a fresh token (expiry only;
    // ordinary submit attempts keep the solved token).
  }, [enabled, action, widgetRef, resetSignal]);

  if (!enabled) return null;

  return (
    <div className="captcha-box">
      <div ref={containerRef} className="captcha-widget" />
    </div>
  );
}

/**
 * Hook for forms: `{ isPending, token, reset, captchaProps }`.
 * Spread `captchaProps` onto `<Captcha />`; send `token` as
 * `X-Captcha-Token`. The token survives a few submissions within its
 * short lifetime, so forms should not call `reset()` after an attempt —
 * only the widget expiring (or an explicit captcha failure) needs one.
 */
export function useCaptcha(action: string) {
  const [token, setToken] = useState<string | null>(null);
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

  const onVerify = useCallback((next: string) => {
    setToken(next);
    setGlobalToken(next);
  }, []);
  const onExpire = useCallback(() => {
    setToken(null);
    setGlobalToken(null);
  }, []);

  const reset = useCallback(() => {
    setToken(null);
    setGlobalToken(null);
    setResetSignal((value) => value + 1);
  }, []);

  const enabled = risk?.enabled ?? false;

  return {
    isPending: risk === null || (enabled && !token),
    token,
    reset,
    captchaProps: {
      onVerify,
      onExpire,
      action,
      enabled,
      resetSignal,
      widgetRef,
    } satisfies CaptchaProps,
  };
}
