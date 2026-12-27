import { getStoredItem, setStoredItem } from "@/lib/safe-storage";
import type { AiStep } from "./ai-steps";

export type { AiStep };

/**
 * Local-only history for the /ai page. Nothing leaves the browser: chat
 * sessions and compressed image copies live in localStorage (via the safe
 * wrapper, so private browsing degrades to memory instead of crashing).
 * Caps keep the store small: 20 chat sessions, 12 images at ≤512px.
 */

export interface ChatPackage {
  id: string;
  name: string;
  size: number | null;
  /** Epoch ms; the Europe store deletes the package after this. */
  expiresAt: number;
  files: Array<{ name: string; size: number }>;
  incompleteFiles?: string[];
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  model?: string;
  /** Code-tier zip package written on the Europe store, if any. */
  package?: ChatPackage;
  /** Process timeline (thinking / tool calls), collapsible in history. */
  steps?: AiStep[];
}

export interface ChatSession {
  id: string;
  title: string;
  modelId: string;
  updatedAt: number;
  turns: ChatTurn[];
}

export interface ImageRecord {
  id: string;
  prompt: string;
  model: string;
  sizeId: string;
  createdAt: number;
  /** Compressed JPEG data URL (≤512px), not the full-size original. */
  thumb: string;
}

const CHAT_KEY = "ai-chat-history-v1";
const IMAGE_KEY = "ai-image-history-v1";
export const MAX_CHAT_SESSIONS = 20;
export const MAX_IMAGE_RECORDS = 12;

function readList<T>(key: string): T[] {
  try {
    const raw = getStoredItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeList<T>(key: string, list: T[]): void {
  // Quota: drop oldest entries until the write fits.
  let items = list;
  for (;;) {
    try {
      setStoredItem(key, JSON.stringify(items));
      return;
    } catch {
      if (items.length <= 1) return;
      items = items.slice(0, -1);
    }
  }
}

export function loadChatSessions(): ChatSession[] {
  return readList<ChatSession>(CHAT_KEY).filter(
    (s) => s && Array.isArray(s.turns) && s.turns.length > 0,
  );
}

export function saveChatSessions(sessions: ChatSession[]): ChatSession[] {
  const capped = sessions.slice(0, MAX_CHAT_SESSIONS);
  writeList(CHAT_KEY, capped);
  return capped;
}

export function loadImageRecords(): ImageRecord[] {
  return readList<ImageRecord>(IMAGE_KEY).filter(
    (r) => r && typeof r.thumb === "string",
  );
}

export function saveImageRecords(records: ImageRecord[]): ImageRecord[] {
  const capped = records.slice(0, MAX_IMAGE_RECORDS);
  writeList(IMAGE_KEY, capped);
  return capped;
}

/** Downscale a data URL to a ≤512px JPEG for history storage. */
export function compressImage(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 512 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.72));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Center-crop a square FLUX result to the chosen ratio, at the target
 * pixel size, so portrait/landscape downloads match the label.
 */
export function cropToRatio(
  dataUrl: string,
  width: number,
  height: number,
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (img.width === width && img.height === height) {
        return resolve(dataUrl);
      }
      const target = width / height;
      const source = img.width / img.height;
      let sw = img.width;
      let sh = img.height;
      if (source > target) sw = Math.round(img.height * target);
      else sh = Math.round(img.width / target);
      const sx = Math.round((img.width - sw) / 2);
      const sy = Math.round((img.height - sh) / 2);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", 0.92));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
