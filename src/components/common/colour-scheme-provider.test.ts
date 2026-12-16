// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getStoredItem } from "@/lib/safe-storage";
import {
  ColourSchemeProvider,
  colourSchemeScript,
  colourSchemeStorageKey,
  useColourScheme,
} from "./colour-scheme-provider";

// The colour scheme script only matters during SSR and needs a router.
vi.mock("@tanstack/react-router", () => ({ ScriptOnce: () => null }));

/** A stand-in for the OS `prefers-color-scheme: dark` query. */
function fakeColorScheme(initiallyDark: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: initiallyDark,
    addEventListener: (_type: string, listener: () => void) => {
      listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void) => {
      listeners.delete(listener);
    },
  };
  window.matchMedia = vi.fn(() => query as unknown as MediaQueryList);
  return {
    change(dark: boolean) {
      query.matches = dark;
      for (const listener of listeners) listener();
    },
  };
}

function ColourSchemeProbe() {
  const { colourScheme, setColourScheme } = useColourScheme();
  return createElement(
    "span",
    null,
    createElement("span", { "data-testid": "colour-scheme" }, colourScheme),
    createElement(
      "button",
      {
        "data-testid": "choose-dark",
        onClick: () => setColourScheme("dark"),
      },
      "dark",
    ),
  );
}

function renderWithColourScheme() {
  render(
    createElement(ColourSchemeProvider, null, createElement(ColourSchemeProbe)),
  );
  return () => screen.getByTestId("colour-scheme").textContent;
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
});

afterEach(cleanup);

it("follows an OS colour-scheme change while the preference is system", () => {
  const colorScheme = fakeColorScheme(false);
  const colourScheme = renderWithColourScheme();
  expect(colourScheme()).toBe("light");

  act(() => colorScheme.change(true));

  expect(colourScheme()).toBe("dark");
  expect(document.documentElement.classList.contains("dark")).toBe(true);
});

it("keeps the saved choice under the legacy storage key", () => {
  expect(colourSchemeStorageKey).toBe("ui-theme");
});

it("applies the saved choice before first paint through the same key", () => {
  fakeColorScheme(false);
  localStorage.setItem(colourSchemeStorageKey, "dark");

  // The inline script is a string by design; run it the way a browser would.
  // oxlint-disable-next-line typescript/no-implied-eval
  new Function(colourSchemeScript)();

  const classes = document.documentElement.classList;
  expect(classes.contains("dark")).toBe(true);
  expect(classes.contains("system")).toBe(false);
});

it("still works where the browser refuses storage", () => {
  const colorScheme = fakeColorScheme(false);
  const descriptor = Object.getOwnPropertyDescriptor(window, "localStorage");
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    get() {
      throw new Error("storage is disabled");
    },
  });
  try {
    // Rendering and following the OS scheme need no storage.
    const colourScheme = renderWithColourScheme();
    expect(colourScheme()).toBe("light");
    act(() => colorScheme.change(true));
    expect(colourScheme()).toBe("dark");

    // Choosing a scheme applies for the page, and the choice is kept
    // in the memory fallback instead of throwing.
    act(() => screen.getByTestId("choose-dark").click());
    expect(colourScheme()).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(getStoredItem(colourSchemeStorageKey)).toBe("dark");

    // The pre-paint script falls back to the OS scheme too.
    document.documentElement.className = "";
    // oxlint-disable-next-line typescript/no-implied-eval
    new Function(colourSchemeScript)();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.classList.contains("system")).toBe(true);
  } finally {
    if (descriptor) Object.defineProperty(window, "localStorage", descriptor);
  }
});
