// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

/**
 * The wrapper remembers a blocked storage for the module's life, so
 * each storage condition gets a fresh module.
 */
async function freshStorage() {
  vi.resetModules();
  return import("./safe-storage");
}

function blockStorage(kind: "localStorage" | "sessionStorage") {
  Object.defineProperty(window, kind, {
    configurable: true,
    get() {
      throw new Error("storage is disabled");
    },
  });
}

const originalDescriptors = {
  localStorage: Object.getOwnPropertyDescriptor(window, "localStorage"),
  sessionStorage: Object.getOwnPropertyDescriptor(window, "sessionStorage"),
};

afterEach(() => {
  vi.restoreAllMocks();
  for (const kind of ["localStorage", "sessionStorage"] as const) {
    const original = originalDescriptors[kind];
    if (original) Object.defineProperty(window, kind, original);
  }
  window.localStorage.clear();
  window.sessionStorage.clear();
  const host = window as unknown as Record<string, unknown>;
  delete host.__flareSafeLocalStorage;
  delete host.__flareSafeSessionStorage;
});

it("round-trips through the real storage when it works", async () => {
  const storage = await freshStorage();
  storage.setStoredItem("key", "value");
  expect(window.localStorage.getItem("key")).toBe("value");
  expect(storage.getStoredItem("key")).toBe("value");
  storage.removeStoredItem("key");
  expect(storage.getStoredItem("key")).toBeNull();
});

it("falls back to memory, shared across module copies, when storage is disabled", async () => {
  blockStorage("localStorage");
  const storage = await freshStorage();

  expect(storage.getStoredItem("missing")).toBeNull();
  expect(() => storage.setStoredItem("key", "value")).not.toThrow();
  expect(storage.getStoredItem("key")).toBe("value");

  // A second copy of the module (another bundle, a remount) reads the
  // same fallback.
  const again = await freshStorage();
  expect(again.getStoredItem("key")).toBe("value");

  again.removeStoredItem("key");
  expect(storage.getStoredItem("key")).toBeNull();
});

it("keeps a value in memory when a write is refused but reads still work", async () => {
  const real = window.localStorage;
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => real.getItem(key),
      setItem: () => {
        throw new Error("quota exceeded");
      },
      removeItem: (key: string) => real.removeItem(key),
    },
  });
  const storage = await freshStorage();

  storage.setStoredItem("key", "value");
  expect(storage.getStoredItem("key")).toBe("value");
});

it("drops the memory fallback when storage answers again", async () => {
  blockStorage("localStorage");
  const storage = await freshStorage();
  storage.setStoredItem("key", "kept in memory");
  expect(storage.getStoredItem("key")).toBe("kept in memory");

  // Storage comes back (site data re-enabled): it is authoritative,
  // and the fallback value no longer shadows it.
  Object.defineProperty(
    window,
    "localStorage",
    originalDescriptors.localStorage!,
  );
  window.localStorage.setItem("key", "in storage");
  expect(storage.getStoredItem("key")).toBe("in storage");
  window.localStorage.removeItem("key");
  expect(storage.getStoredItem("key")).toBeNull();
});

it("keeps the session fallback apart from the local one", async () => {
  blockStorage("sessionStorage");
  const storage = await freshStorage();

  storage.setSessionItem("key", "session");
  storage.setStoredItem("key", "local");
  expect(storage.getSessionItem("key")).toBe("session");
  expect(storage.getStoredItem("key")).toBe("local");
  storage.removeSessionItem("key");
  expect(storage.getSessionItem("key")).toBeNull();
  expect(storage.getStoredItem("key")).toBe("local");
});
