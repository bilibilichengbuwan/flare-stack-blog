// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { getStoredItem } from "@/lib/safe-storage";
import { DEFAULT_ETHEREAL_STYLE, useEtherealStyle } from "./style-panel";

const descriptor = Object.getOwnPropertyDescriptor(window, "localStorage");

afterEach(() => {
  if (descriptor) Object.defineProperty(window, "localStorage", descriptor);
  window.localStorage.clear();
  const host = window as unknown as Record<string, unknown>;
  delete host.__flareSafeLocalStorage;
});

it("keeps a restyle for the page where the browser refuses storage", () => {
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    get() {
      throw new Error("storage is disabled");
    },
  });

  const { result } = renderHook(() => useEtherealStyle());
  expect(result.current.style).toEqual(DEFAULT_ETHEREAL_STYLE);

  act(() => result.current.update({ sakura: true, hue: 120 }));
  expect(result.current.style.sakura).toBe(true);
  expect(result.current.style.hue).toBe(120);

  // The choice landed in the memory fallback the next read uses, so a
  // remounted shell keeps it instead of flashing the defaults. (The
  // hook's first read runs its client branch only in a browser; the
  // fallback it reads is the one asserted here.)
  expect(JSON.parse(getStoredItem("ethereal-style") ?? "{}")).toMatchObject({
    sakura: true,
    hue: 120,
  });

  act(() => result.current.reset());
  expect(result.current.style).toEqual(DEFAULT_ETHEREAL_STYLE);
  expect(getStoredItem("ethereal-style")).toBeNull();
});
