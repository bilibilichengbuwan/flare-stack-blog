/**
 * Process timeline for the /ai page (owner request 2026-12-27, Codex-style):
 * what the model is doing while it answers — thinking, calling a blog
 * tool, waiting for confirmation, generating. Steps are real execution
 * stages recorded server-side; reasoning text is only ever the upstream
 * model's own (reasoning_content / <think> block), never invented here.
 */
export type AiStepKind =
  | "thinking"
  | "reasoning"
  | "tool"
  | "tool_result"
  | "pending"
  | "generating"
  | "failover";

export interface AiStep {
  kind: AiStepKind;
  /** Short stage line, e.g. 正在调用工具 list_posts. */
  label: string;
  /** Optional detail: reasoning text, arg summary, result summary. */
  detail?: string;
  /** Tool results only: whether the tool succeeded. */
  ok?: boolean;
}

const REASONING_CAP = 4000;

/**
 * Pull the model's own reasoning out of an upstream reply: an explicit
 * reasoning_content / reasoning / thinking message field when the
 * channel sends one, else <think>…</think> blocks inside the content
 * (which the reply path strips before display). Returns undefined when
 * the upstream sent none — the page then shows stages only.
 */
export function extractReasoning(
  message: Record<string, unknown> | undefined,
  content: string,
): string | undefined {
  for (const key of ["reasoning_content", "reasoning", "thinking"]) {
    const value = message?.[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim().slice(0, REASONING_CAP);
    }
  }
  // Some OpenAI-compatible channels send structured blocks instead:
  // reasoning_details / thinking_blocks, each with a text field.
  for (const key of ["reasoning_details", "thinking_blocks"]) {
    const value = message?.[key];
    if (!Array.isArray(value)) continue;
    const parts = value
      .flatMap((block) => {
        if (!block || typeof block !== "object") return [];
        const text = (block as Record<string, unknown>).text;
        return typeof text === "string" && text.trim() ? [text.trim()] : [];
      })
      .join("\n\n");
    if (parts) return parts.slice(0, REASONING_CAP);
  }
  const blocks = [...content.matchAll(/<think>([\s\S]*?)<\/think>/g)]
    .map((m) => m[1].trim())
    .filter(Boolean);
  if (blocks.length) return blocks.join("\n\n").slice(0, REASONING_CAP);
  // Unclosed <think> (truncated reasoning): take what is there.
  const open = /<think>([\s\S]*)$/.exec(content);
  if (open && open[1].trim()) return open[1].trim().slice(0, REASONING_CAP);
  return undefined;
}

/** Validate steps arriving from the server / saved history. */
export function parseAiSteps(raw: unknown): AiStep[] {
  if (!Array.isArray(raw)) return [];
  const kinds = new Set([
    "thinking",
    "reasoning",
    "tool",
    "tool_result",
    "pending",
    "generating",
    "failover",
  ]);
  return raw
    .flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const s = item as Record<string, unknown>;
      if (typeof s.kind !== "string" || !kinds.has(s.kind)) return [];
      if (typeof s.label !== "string" || !s.label) return [];
      return [
        {
          kind: s.kind as AiStepKind,
          label: s.label.slice(0, 200),
          ...(typeof s.detail === "string" && s.detail
            ? { detail: s.detail.slice(0, REASONING_CAP) }
            : {}),
          ...(typeof s.ok === "boolean" ? { ok: s.ok } : {}),
        },
      ];
    })
    .slice(0, 40);
}
