import { DurableObject } from "cloudflare:workers";

/**
 * Relay between the blog Worker and the AI store on the Europe server
 * (Altare, Amsterdam). The sandbox has no inbound port for this, so the
 * store agent long-polls `poll()` and answers via `respond()`; user-facing
 * handlers `submit()` a request and await the matching response. Nothing
 * is persisted here — chats and generated files live only on Altare.
 *
 * The queue is capped: when the agent is down or saturated, extra
 * submissions fail fast with 503 instead of piling up unboundedly in
 * memory (each queued body can be megabytes). Callers mask 5xx to the
 * bare 429 users already see for upstream trouble.
 */
export interface AiStoreRequest {
  id: string;
  method: string;
  path: string;
  uid: string;
  body?: unknown;
}

export interface AiStoreResponse {
  status: number;
  json?: unknown;
  /** Base64 blob for file downloads. */
  blob?: string;
  contentType?: string;
  fileName?: string;
}

interface Pending {
  resolve: (res: AiStoreResponse) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Queued + in-flight submissions allowed at once. */
export const MAX_RELAY_PENDING = 64;
/** Long-poll waiters (one agent; a small margin for reconnect overlap). */
export const MAX_RELAY_POLLERS = 4;

export class AiStoreRelay extends DurableObject {
  private queue: AiStoreRequest[] = [];
  private pending = new Map<string, Pending>();
  private pollWaiters: Array<(req: AiStoreRequest | null) => void> = [];

  submit(
    req: Omit<AiStoreRequest, "id">,
    timeoutMs = 20_000,
  ): Promise<AiStoreResponse> {
    if (this.pending.size >= MAX_RELAY_PENDING) {
      return Promise.resolve({
        status: 503,
        json: { error: "云端存储忙，稍后再试。" },
      });
    }
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        // Drop it from the queue too: a timed-out request must not be
        // executed later as if it were fresh.
        this.queue = this.queue.filter((queued) => queued.id !== id);
        resolve({ status: 503, json: { error: "云端存储暂时连不上。" } });
      }, timeoutMs);
      this.pending.set(id, { resolve, timer });
      const full = { ...req, id };
      const waiter = this.pollWaiters.shift();
      if (waiter) waiter(full);
      else this.queue.push(full);
    });
  }

  poll(): Promise<AiStoreRequest | null> {
    const queued = this.queue.shift();
    if (queued) return Promise.resolve(queued);
    if (this.pollWaiters.length >= MAX_RELAY_POLLERS) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      const waiter = (req: AiStoreRequest | null) => {
        clearTimeout(timer);
        resolve(req);
      };
      const timer = setTimeout(() => {
        this.pollWaiters = this.pollWaiters.filter((w) => w !== waiter);
        resolve(null);
      }, 25_000);
      this.pollWaiters.push(waiter);
    });
  }

  respond(id: string, res: AiStoreResponse): { ok: boolean } {
    const pending = this.pending.get(id);
    if (!pending) return { ok: false };
    this.pending.delete(id);
    clearTimeout(pending.timer);
    pending.resolve(res);
    return { ok: true };
  }
}
