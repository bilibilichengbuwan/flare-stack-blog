/**
 * The browser's storage, reached safely. With site data disabled
 * (private browsing, blocked cookies, some in-app browsers) merely
 * reading `window.localStorage` throws, and a full quota makes writes
 * throw; a bare call in an initializer or a click handler then takes
 * the feature down with it. Everything here goes through one probe:
 * storage that refuses is remembered as blocked, and reads and writes
 * fall back to a memory map for the rest of the page's life, so a
 * choice still holds and a request still goes out — it just does not
 * survive a reload.
 *
 * The memory map hangs on `window`, so a remounted shell or a second
 * copy of this module in another bundle reads the same fallback the
 * first one wrote.
 */

type MemoryHost = {
  __flareSafeLocalStorage?: Map<string, string>;
  __flareSafeSessionStorage?: Map<string, string>;
};

type StorageKind = "localStorage" | "sessionStorage";

const MEMORY_KEYS = {
  localStorage: "__flareSafeLocalStorage",
  sessionStorage: "__flareSafeSessionStorage",
} as const;

function memoryMap(kind: StorageKind, create: boolean) {
  if (typeof window === "undefined") return null;
  const host = window as unknown as MemoryHost;
  const key = MEMORY_KEYS[kind];
  if (!host[key] && create) host[key] = new Map<string, string>();
  return host[key] ?? null;
}

function safeStorage(kind: StorageKind) {
  let blocked = false;

  function realStorage(): Storage | null {
    if (typeof window === "undefined") return null;
    try {
      const storage = window[kind];
      if (!storage) {
        blocked = true;
        return null;
      }
      if (blocked) {
        // Storage refused before; probe it. If it answers now, it is
        // authoritative again and the memory fallback is dropped, so
        // a value kept there while storage was off cannot shadow
        // what storage holds (or no longer holds). A write that fell
        // back over quota never sets `blocked`, so its memory copy
        // survives this.
        storage.getItem("__flareSafeStorageProbe");
        blocked = false;
        memoryMap(kind, false)?.clear();
      }
      return storage;
    } catch {
      blocked = true;
      return null;
    }
  }

  return {
    get(key: string): string | null {
      const storage = realStorage();
      if (storage) {
        try {
          const value = storage.getItem(key);
          if (value !== null) return value;
        } catch {
          blocked = true;
        }
      }
      // A write that fell back to memory (quota, a refused set) is
      // read back from there.
      return memoryMap(kind, false)?.get(key) ?? null;
    },
    set(key: string, value: string): void {
      const storage = realStorage();
      if (storage) {
        try {
          storage.setItem(key, value);
          memoryMap(kind, false)?.delete(key);
          return;
        } catch {
          // A refused write (quota, storage switched off mid-page)
          // lands in memory instead of breaking the caller.
        }
      }
      memoryMap(kind, true)?.set(key, value);
    },
    remove(key: string): void {
      const storage = realStorage();
      if (storage) {
        try {
          storage.removeItem(key);
          memoryMap(kind, false)?.delete(key);
          return;
        } catch {
          blocked = true;
        }
      }
      memoryMap(kind, false)?.delete(key);
    },
  };
}

const local = safeStorage("localStorage");
const session = safeStorage("sessionStorage");

/** A `localStorage` value, or the memory fallback's; `null` when neither holds it. */
export function getStoredItem(key: string): string | null {
  return local.get(key);
}

/** Keeps a value in `localStorage`, or in memory when storage refuses it. */
export function setStoredItem(key: string, value: string): void {
  local.set(key, value);
}

/** Forgets a `localStorage` value, in storage and in the memory fallback. */
export function removeStoredItem(key: string): void {
  local.remove(key);
}

/** A `sessionStorage` value, or the memory fallback's; `null` when neither holds it. */
export function getSessionItem(key: string): string | null {
  return session.get(key);
}

/** Keeps a value in `sessionStorage`, or in memory when storage refuses it. */
export function setSessionItem(key: string, value: string): void {
  session.set(key, value);
}

/** Forgets a `sessionStorage` value, in storage and in the memory fallback. */
export function removeSessionItem(key: string): void {
  session.remove(key);
}
