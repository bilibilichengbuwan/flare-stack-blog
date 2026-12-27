import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { sessionQuery } from "@/features/auth/queries";
import { useThemeRecipe } from "@/features/theme/components/theme-recipe";
import { getLocale } from "@/paraglide/runtime";
import { aiCopy } from "../ai-copy";
import {
  loadChatSessions,
  saveChatSessions,
  type ChatPackage,
  type ChatSession,
  type ChatTurn,
} from "../ai-history";
import { parseAiSteps, type AiStep } from "../ai-steps";
import {
  AI_IMAGE_TOKEN_COST,
  AI_MODELS,
  aiTierLabel,
  aiModelById,
  DEFAULT_CHAT_MODEL_ID,
  type AiModel,
} from "../ai-models";
import {
  Icon,
  Landscape,
  StudioFooter,
  StudioHeader,
  type Quota,
} from "./studio";
import "./ai-page.css";

type Tab = "chat" | "plaza";

/** Error whose message is safe to show as-is (already masked). */
class AiError extends Error {}

function errorText(error: unknown): string {
  // Anything that is not a pre-masked AiError (network down, etc.) shows
  // as a bare 429, same as an upstream failure.
  return error instanceof AiError && error.message ? error.message : "429";
}

async function postJson(
  url: string,
  body: unknown,
): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!response.ok) {
    // Upstream failures arrive masked as a bare 429 and stay bare here.
    // Only the user's own quota message and input/login guidance
    // (status < 429) pass through; no real error text ever shows.
    const message = typeof data.error === "string" ? data.error : "";
    const showMessage = data.code === "QUOTA_EXCEEDED" || response.status < 429;
    throw new AiError(showMessage && message ? message : "429");
  }
  return data;
}

/**
 * Chat with process timeline: the server streams stage events
 * (thinking / reasoning / tool calls) as SSE, then one final event
 * with the normal payload. Falls back to plain JSON if the response
 * is not an event stream (older deploy, proxy buffering).
 */
async function postChatStream(
  body: unknown,
  onStep: (step: AiStep) => void,
): Promise<Record<string, unknown>> {
  const response = await fetch("/api/ai/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...(body as object), stream: true }),
  });
  const type = response.headers.get("content-type") ?? "";
  if (!response.body || !type.includes("text/event-stream")) {
    const data = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!response.ok) {
      const message = typeof data.error === "string" ? data.error : "";
      const show = data.code === "QUOTA_EXCEEDED" || response.status < 429;
      throw new AiError(show && message ? message : "429");
    }
    return data;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let final: { status: number; data: Record<string, unknown> } | null = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut = buffer.indexOf("\n\n");
    while (cut >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      const line = block.split("\n").find((l) => l.startsWith("data:"));
      if (line) {
        try {
          const event = JSON.parse(line.slice(5)) as {
            type?: string;
            step?: unknown;
            status?: number;
            data?: Record<string, unknown>;
          };
          if (event.type === "step") {
            for (const step of parseAiSteps([event.step])) onStep(step);
          } else if (event.type === "final") {
            final = {
              status: event.status ?? 200,
              data: event.data ?? {},
            };
          }
        } catch {
          // Partial/garbled event: skip, final payload still decides.
        }
      }
      cut = buffer.indexOf("\n\n");
    }
  }
  if (!final) throw new AiError("429");
  if (final.status >= 400) {
    const message =
      typeof final.data.error === "string" ? final.data.error : "";
    const show = final.data.code === "QUOTA_EXCEEDED" || final.status < 429;
    throw new AiError(show && message ? message : "429");
  }
  return final.data;
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/** Validate the package payload from /api/ai/chat before trusting it. */
function parseChatPackage(raw: unknown): ChatPackage | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== "string" || !p.id) return null;
  const files = Array.isArray(p.files)
    ? p.files.flatMap((f) => {
        if (!f || typeof f !== "object") return [];
        const file = f as Record<string, unknown>;
        return typeof file.name === "string"
          ? [
              {
                name: file.name,
                size: typeof file.size === "number" ? file.size : 0,
              },
            ]
          : [];
      })
    : [];
  return {
    id: p.id,
    name: typeof p.name === "string" ? p.name : "ai-project.zip",
    size: typeof p.size === "number" ? p.size : null,
    expiresAt:
      typeof p.expiresAt === "number" ? p.expiresAt : Date.now() + 5 * 3600_000,
    files,
    ...(Array.isArray(p.incompleteFiles)
      ? {
          incompleteFiles: p.incompleteFiles.filter(
            (x): x is string => typeof x === "string",
          ),
        }
      : {}),
  };
}

function formatTime(ts: number, locale: string): string {
  return new Date(ts).toLocaleString(locale === "en" ? "en-US" : "zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Only format complete fences. Copying and downloads use the original reply. */
function ReplyText({ content }: { content: string }) {
  const blocks = [];
  let offset = 0;
  const fence = /^```([^`\r\n]*)\r?\n([\s\S]*?)^```[ \t]*\r?$/gm;
  for (const match of content.matchAll(fence)) {
    const text = content.slice(offset, match.index).replace(/(\r?\n)+$/, "");
    if (text) blocks.push(<p key={offset}>{text}</p>);
    const label = match[1].trim();
    blocks.push(
      <figure key={match.index} className="ai-code">
        {label ? <figcaption>{label}</figcaption> : null}
        <pre>
          <code>{match[2]}</code>
        </pre>
      </figure>,
    );
    offset = match.index + match[0].length;
  }
  if (!offset) return <p>{content}</p>;
  const remaining = content.slice(offset).replace(/^(\r?\n)+/, "");
  if (remaining) blocks.push(<p key={offset}>{remaining}</p>);
  return <>{blocks}</>;
}

type AiCopy = ReturnType<typeof aiCopy>;

/** Server step labels are Chinese; map the stage word for English UI. */
function stepLabel(step: AiStep, copy: AiCopy, lang: string): string {
  if (lang === "zh") return step.label;
  switch (step.kind) {
    case "thinking": {
      const model = step.label.split("·")[1]?.trim();
      return model ? `${copy.stepThinking} · ${model}` : copy.stepThinking;
    }
    case "reasoning":
      return copy.reasoning;
    case "pending":
      return copy.stepPending;
    case "generating":
      return copy.stepGenerating;
    case "failover":
      return copy.stepFailover;
    default:
      return step.label;
  }
}

/** Codex-style process timeline: stage dots, tool lines, reasoning. */
function StepTimeline({
  steps,
  copy,
  lang,
  live,
}: {
  steps: AiStep[];
  copy: AiCopy;
  lang: string;
  live?: boolean;
}) {
  return (
    <ol className="ai-steps" data-live={live || undefined}>
      {steps.map((step, i) => (
        <li key={i} className="ai-step" data-kind={step.kind}>
          <span className="ai-step-dot" aria-hidden="true" />
          <span className="ai-step-body">
            {step.kind === "reasoning" && step.detail ? (
              // Real upstream reasoning: the whole step line expands.
              // Models without reasoning (e.g. cbw, thinking off) only
              // ever get plain stage steps, nothing to open.
              <details className="ai-step-reasoning">
                <summary>
                  {copy.reasoning}
                  <span className="ai-step-reasoning-hint">
                    {copy.reasoningHint}
                  </span>
                </summary>
                <p>{step.detail}</p>
              </details>
            ) : (
              <>
                <span className="ai-step-label">
                  {stepLabel(step, copy, lang)}
                  {step.kind === "tool_result" && step.ok === false ? " ✕" : ""}
                </span>
                {step.detail ? (
                  <span className="ai-step-detail">{step.detail}</span>
                ) : null}
              </>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** /ai: chat, model picker, history and model plaza. */
export function AiPage() {
  const { headingAccent } = useThemeRecipe();
  const locale = getLocale();
  const copy = aiCopy(locale);
  const lang = locale === "en" ? "en" : "zh";
  const [tab, setTab] = useState<Tab>("chat");
  const { data: session, isPending: sessionPending } = useQuery(sessionQuery);
  const signedIn = Boolean(session?.user);

  const [chatModelId, setChatModelId] = useState(DEFAULT_CHAT_MODEL_ID);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [sessionId, setSessionId] = useState<string>(() => newId());
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [draft, setDraft] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatElapsed, setChatElapsed] = useState(0);
  useEffect(() => {
    if (!chatBusy) {
      setChatElapsed(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(
      () => setChatElapsed(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [chatBusy]);
  const [chatError, setChatError] = useState("");
  const [pendingTool, setPendingTool] = useState<{
    token: string;
    description: string;
    steps: AiStep[];
  } | null>(null);
  const [liveSteps, setLiveSteps] = useState<AiStep[]>([]);
  const logRef = useRef<HTMLDivElement>(null);

  const [quota, setQuota] = useState<Quota>(null);
  const modelButtonRef = useRef<HTMLButtonElement>(null);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [plazaQuery, setPlazaQuery] = useState("");
  const [plazaKind, setPlazaKind] = useState<"all" | "chat" | "image">("all");

  useEffect(() => {
    setSessions(loadChatSessions());
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    // Cloud chats (Europe server) merge over the local cache by updatedAt.
    fetch("/api/ai/chats")
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const data = raw as { chats?: ChatSession[] } | null;
        if (!data?.chats?.length) return;
        setSessions((prev) => {
          const byId = new Map(prev.map((s) => [s.id, s]));
          for (const cloud of data.chats!) {
            const local = byId.get(cloud.id);
            if (!local || cloud.updatedAt >= local.updatedAt) {
              byId.set(cloud.id, cloud);
            }
          }
          return saveChatSessions(
            [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt),
          );
        });
      })
      .catch(() => {});
    fetch("/api/ai/quota")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const q = (data as { quota?: typeof quota } | null)?.quota;
        if (q) setQuota(q);
      })
      .catch(() => {});
  }, [signedIn]);

  const applyQuota = (data: Record<string, unknown>) => {
    const q = data.quota as typeof quota;
    if (q) setQuota(q);
  };

  const scrollLog = () => {
    requestAnimationFrame(() => {
      const log = logRef.current;
      if (log) log.scrollTop = log.scrollHeight;
    });
  };

  const persistSession = (nextTurns: ChatTurn[], modelId: string) => {
    if (nextTurns.length === 0) return;
    const firstUser = nextTurns.find((t) => t.role === "user");
    const session: ChatSession = {
      id: sessionId,
      title: (firstUser?.content ?? "").slice(0, 40),
      modelId,
      updatedAt: Date.now(),
      turns: nextTurns,
    };
    setSessions((prev) =>
      saveChatSessions([session, ...prev.filter((s) => s.id !== sessionId)]),
    );
    if (signedIn) {
      void fetch("/api/ai/chats", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(session),
      }).catch(() => {});
    }
  };

  const sendChat = async () => {
    const text = draft.trim();
    if (!text || chatBusy) return;
    const next: ChatTurn[] = [...turns, { role: "user", content: text }];
    setTurns(next);
    setDraft("");
    setChatError("");
    setChatBusy(true);
    setLiveSteps([]);
    scrollLog();
    const streamed: AiStep[] = [];
    try {
      const data = await postChatStream(
        {
          model: chatModelId,
          messages: next.map(({ role, content }) => ({ role, content })),
        },
        (step) => {
          streamed.push(step);
          setLiveSteps([...streamed]);
          scrollLog();
        },
      );
      const pkg = parseChatPackage(data.package);
      const steps = parseAiSteps(data.steps);
      const done: ChatTurn[] = [
        ...next,
        {
          role: "assistant",
          content: typeof data.reply === "string" ? data.reply : "",
          model: typeof data.tier === "string" ? data.tier : undefined,
          ...(pkg ? { package: pkg } : {}),
          ...(steps.length ? { steps } : {}),
        },
      ];
      applyQuota(data);
      const pt = data.pendingTool as
        | { token?: unknown; description?: unknown }
        | undefined;
      setPendingTool(
        pt && typeof pt.token === "string"
          ? {
              token: pt.token,
              description:
                typeof pt.description === "string" ? pt.description : "",
              steps: parseAiSteps(data.steps),
            }
          : null,
      );
      if (data.switched) setChatError(copy.switchedNote);
      setTurns(done);
      persistSession(done, chatModelId);
    } catch (error) {
      setChatError(errorText(error));
      persistSession(next, chatModelId);
    } finally {
      setChatBusy(false);
      setLiveSteps([]);
      scrollLog();
    }
  };

  const confirmPendingTool = async () => {
    if (!pendingTool || chatBusy) return;
    const token = pendingTool.token;
    setLiveSteps(pendingTool.steps);
    setPendingTool(null);
    setChatBusy(true);
    setChatError("");
    try {
      const data = await postJson("/api/ai/chat", { confirmTool: token });
      const steps = parseAiSteps(data.steps);
      const done: ChatTurn[] = [
        ...turns,
        {
          role: "assistant",
          content: typeof data.reply === "string" ? data.reply : "",
          ...(steps.length ? { steps } : {}),
        },
      ];
      setTurns(done);
      persistSession(done, chatModelId);
    } catch (error) {
      setChatError(errorText(error));
    } finally {
      setChatBusy(false);
      setLiveSteps([]);
      scrollLog();
    }
  };

  const startNewChat = () => {
    setTurns([]);
    setSessionId(newId());
    setChatError("");
    setDraft("");
  };

  const restoreSession = (session: ChatSession) => {
    setTurns(session.turns);
    setSessionId(session.id);
    if (aiModelById(session.modelId)?.status === "available") {
      setChatModelId(session.modelId);
    }
    setChatError("");
    scrollLog();
  };

  const deleteSession = (id: string) => {
    setSessions((prev) => saveChatSessions(prev.filter((s) => s.id !== id)));
    if (signedIn) {
      void fetch(`/api/ai/chats/${id}`, { method: "DELETE" }).catch(() => {});
    }
    if (id === sessionId) startNewChat();
  };

  const [filesBusy, setFilesBusy] = useState(false);
  const downloadFiles = async (content: string) => {
    const files = extractCodeFiles(content);
    if (!files.length || filesBusy) return;
    setFilesBusy(true);
    try {
      const data = await postJson("/api/ai/files", { files });
      if (typeof data.id === "string") {
        const a = document.createElement("a");
        a.href = `/api/ai/files/${data.id}`;
        a.download = "";
        a.click();
      }
    } catch (error) {
      setChatError(errorText(error));
    } finally {
      setFilesBusy(false);
    }
  };

  const usePlazaModel = (model: AiModel) => {
    if (model.status !== "available") return;
    if (model.kind === "chat") {
      setChatModelId(model.id);
      setTab("chat");
    } else {
      window.location.href = "/draw";
    }
  };

  const chatModels = AI_MODELS.filter((m) => m.kind === "chat");
  const plazaModels = AI_MODELS.filter((m) => {
    if (plazaKind !== "all" && m.kind !== plazaKind) return false;
    const q = plazaQuery.trim().toLowerCase();
    if (!q) return true;
    return m.tierLabel[lang].toLowerCase().includes(q);
  });

  const needsLogin = !signedIn && !sessionPending;
  const welcome = (
    <div className="ai-greeting">
      <Landscape />
      <h2>{copy.chatGreeting}</h2>
      <p>{copy.intro}</p>
    </div>
  );

  return (
    <section className="ai-page fuwari-content-enter">
      <StudioHeader<Tab>
        title={copy.title}
        accent={headingAccent !== "off"}
        tabs={[
          ["chat", copy.chatTab],
          ["plaza", copy.plazaTab],
        ]}
        current={tab}
        onChange={setTab}
      />

      {needsLogin && tab !== "plaza" ? (
        <div className="ai-login-gate">
          {welcome}
          <p className="ai-empty">{copy.loginRequired}</p>
          <a className="ai-primary" href="/login?redirectTo=/ai">
            {copy.loginCta}
            <Icon name="right" />
          </a>
        </div>
      ) : tab === "chat" ? (
        <div className="ai-chat-panel">
          <div
            className="ai-log"
            data-empty={!turns.length || undefined}
            ref={logRef}
            aria-live="polite"
          >
            {turns.length === 0
              ? welcome
              : turns.map((turn, index) => {
                  const files =
                    turn.role === "assistant" && !turn.package
                      ? extractCodeFiles(turn.content)
                      : [];
                  return (
                    <div key={index} className="ai-turn" data-role={turn.role}>
                      {turn.role === "assistant" && turn.steps?.length ? (
                        <details className="ai-process">
                          <summary>
                            {copy.processTitle} · {turn.steps.length}
                          </summary>
                          <StepTimeline
                            steps={turn.steps}
                            copy={copy}
                            lang={lang}
                          />
                        </details>
                      ) : null}
                      {turn.role === "assistant" ? (
                        <ReplyText content={turn.content} />
                      ) : (
                        <p>{turn.content}</p>
                      )}
                      {turn.role === "assistant" ? (
                        <div className="ai-turn-ops">
                          {turn.model && !turn.model.includes("/") ? (
                            <span className="ai-model">
                              {aiTierLabel(turn.model, lang)}
                            </span>
                          ) : null}
                          <button
                            type="button"
                            className="ai-link-btn"
                            onClick={() =>
                              void navigator.clipboard
                                ?.writeText(turn.content)
                                .catch(() => {})
                            }
                          >
                            <Icon name="copy" />
                            {copy.copyReply}
                          </button>
                        </div>
                      ) : null}
                      {turn.role === "assistant" && turn.package ? (
                        <span className="ai-package-card">
                          <span className="ai-package-head">
                            <span className="ai-package-name">
                              {turn.package.name}
                            </span>
                            {turn.package.size ? (
                              <span className="ai-model">
                                {formatBytes(turn.package.size)}
                              </span>
                            ) : null}
                          </span>
                          <span className="ai-package-files">
                            {turn.package.files.map((f) => (
                              <span key={f.name} className="ai-package-file">
                                {f.name}
                                <span className="ai-model">
                                  {formatBytes(f.size)}
                                </span>
                              </span>
                            ))}
                          </span>
                          {turn.package.incompleteFiles?.length ? (
                            <span className="ai-error">
                              {copy.packageIncomplete}{" "}
                              {turn.package.incompleteFiles.join("、")}
                            </span>
                          ) : null}
                          {Date.now() > turn.package.expiresAt ? (
                            <span className="ai-model">
                              {copy.packageExpired}
                            </span>
                          ) : (
                            <span className="ai-download-row">
                              <a
                                className="ai-download"
                                href={`/api/ai/files/${turn.package.id}`}
                                download=""
                              >
                                <Icon name="download" />
                                {copy.packageDownload}
                              </a>
                              <span className="ai-model">
                                {copy.packageExpires}{" "}
                                {formatTime(turn.package.expiresAt, locale)}
                              </span>
                            </span>
                          )}
                        </span>
                      ) : null}
                      {files.length > 0 ? (
                        <span className="ai-download-row">
                          <button
                            className="ai-download"
                            type="button"
                            disabled={filesBusy}
                            onClick={() => void downloadFiles(turn.content)}
                          >
                            <Icon name="download" />
                            {copy.downloadFiles}
                            {files.length > 1
                              ? ` (${files.length} · zip)`
                              : ` (${files[0].name})`}
                          </button>
                          <span className="ai-model">{copy.filesNote}</span>
                        </span>
                      ) : null}
                      {turn.role === "assistant" &&
                      replyIncomplete(turn.content) ? (
                        <span className="ai-error">{copy.incompleteNote}</span>
                      ) : null}
                    </div>
                  );
                })}
            {chatBusy ? (
              liveSteps.length ? (
                <div className="ai-process-live">
                  <StepTimeline
                    steps={liveSteps}
                    copy={copy}
                    lang={lang}
                    live
                  />
                  <p className="ai-empty">
                    {chatElapsed > 0 ? `${chatElapsed}s` : ""}
                    {chatElapsed >= 60 ? ` ${copy.thinkingSlow}` : ""}
                  </p>
                </div>
              ) : (
                <p className="ai-empty">
                  {copy.thinking}
                  {chatElapsed > 0 ? ` ${chatElapsed}s` : ""}
                  {chatElapsed >= 60 ? ` ${copy.thinkingSlow}` : ""}
                </p>
              )
            ) : null}
          </div>
          {chatError ? (
            <p className="ai-error" role="alert">
              {chatError}
            </p>
          ) : null}
          {pendingTool ? (
            <div className="ai-package-card" role="alert">
              <span className="ai-package-head">
                <span className="ai-package-name">待确认操作</span>
              </span>
              {pendingTool.steps.length ? (
                <StepTimeline
                  steps={pendingTool.steps}
                  copy={copy}
                  lang={lang}
                />
              ) : null}
              <p>{pendingTool.description}</p>
              <span className="ai-download-row">
                <button
                  className="ai-download"
                  type="button"
                  disabled={chatBusy}
                  onClick={() => void confirmPendingTool()}
                >
                  确认执行
                </button>
                <button
                  className="ai-download"
                  type="button"
                  disabled={chatBusy}
                  onClick={() => setPendingTool(null)}
                >
                  取消
                </button>
              </span>
            </div>
          ) : null}
          <div className="ai-compose">
            <textarea
              value={draft}
              rows={2}
              maxLength={4000}
              aria-label={copy.chatPlaceholder}
              placeholder={copy.chatPlaceholder}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  void sendChat();
                }
              }}
            />
            <div className="ai-compose-bar">
              <div
                className="ai-model-control"
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) {
                    setModelPickerOpen(false);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && modelPickerOpen) {
                    setModelPickerOpen(false);
                    modelButtonRef.current?.focus();
                  }
                }}
              >
                <button
                  ref={modelButtonRef}
                  type="button"
                  className="ai-model-trigger"
                  title={copy.pickModel}
                  aria-expanded={modelPickerOpen}
                  onClick={() => setModelPickerOpen((v) => !v)}
                >
                  <span>
                    {aiModelById(chatModelId)?.tierLabel[lang] ??
                      copy.modelLabel}
                  </span>
                  <Icon name="down" />
                </button>
                {modelPickerOpen ? (
                  <div
                    className="ai-model-picker"
                    role="group"
                    aria-label={copy.pickModel}
                  >
                    <p>{copy.pickModel}</p>
                    {chatModels.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={chatModelId === m.id}
                        disabled={m.status !== "available"}
                        onClick={() => {
                          setChatModelId(m.id);
                          setModelPickerOpen(false);
                          modelButtonRef.current?.focus();
                        }}
                      >
                        {m.tierLabel[lang]}
                        {m.free ? (
                          <span className="ai-free">{copy.freeBadge}</span>
                        ) : null}
                        {m.trainWarning ? (
                          <span>{copy.trainWarning}</span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                className="ai-new-chat"
                disabled={chatBusy}
                onClick={startNewChat}
              >
                <Icon name="plus" />
                {copy.newChat}
              </button>
              <button
                type="button"
                className="ai-primary ai-send-btn"
                aria-label={copy.send}
                title={copy.send}
                disabled={!draft.trim() || chatBusy}
                onClick={() => void sendChat()}
              >
                {chatBusy ? "…" : <Icon name="up" />}
              </button>
            </div>
          </div>

          <div className="ai-history">
            <div className="ai-history-head">
              <h2>
                <Icon name="history" />
                {copy.history}
              </h2>
              {sessions.length > 0 ? (
                <button
                  type="button"
                  className="ai-link-btn"
                  onClick={() => {
                    if (signedIn) {
                      for (const session of sessions) {
                        void fetch(`/api/ai/chats/${session.id}`, {
                          method: "DELETE",
                        }).catch(() => {});
                      }
                    }
                    setSessions(saveChatSessions([]));
                    startNewChat();
                  }}
                >
                  {copy.clearAll}
                </button>
              ) : null}
            </div>
            <p className="ai-history-note">{copy.historyNote}</p>
            {sessions.length === 0 ? (
              <p className="ai-empty">{copy.historyEmpty}</p>
            ) : (
              <ul className="ai-history-list">
                {sessions.map((session) => (
                  <li key={session.id}>
                    <button
                      type="button"
                      className="ai-history-main"
                      aria-current={session.id === sessionId || undefined}
                      onClick={() => restoreSession(session)}
                    >
                      <span className="ai-history-title">
                        {session.title || copy.chatTab}
                      </span>
                      <span className="ai-history-meta">
                        {aiModelById(session.modelId)?.tierLabel[lang] ?? ""}
                        {" · "}
                        {formatTime(session.updatedAt, locale)}
                        {" · "}
                        {copy.restore}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="ai-link-btn"
                      onClick={() => deleteSession(session.id)}
                    >
                      {copy.remove}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <div className="ai-panel">
          <div className="ai-controls">
            <label className="ai-search">
              <Icon name="search" />
              <input
                type="search"
                value={plazaQuery}
                aria-label={copy.plazaSearch}
                placeholder={copy.plazaSearch}
                onChange={(event) => setPlazaQuery(event.target.value)}
              />
            </label>
            {(
              [
                ["all", copy.plazaAll],
                ["chat", copy.plazaChat],
                ["image", copy.plazaImage],
              ] as Array<["all" | "chat" | "image", string]>
            ).map(([id, label]) => (
              <button
                type="button"
                key={id}
                className="ai-choice"
                aria-pressed={plazaKind === id}
                onClick={() => setPlazaKind(id)}
              >
                {label}
              </button>
            ))}
          </div>
          {plazaModels.length === 0 ? (
            <p className="ai-empty">{copy.plazaEmpty}</p>
          ) : (
            <ul className="ai-plaza">
              {plazaModels.map((model) => (
                <li key={model.id}>
                  <div className="ai-plaza-main">
                    <div className="ai-plaza-head">
                      <span className="ai-plaza-name">
                        {model.tierLabel[lang]}
                      </span>
                      <span className="ai-status" data-status={model.status}>
                        {model.status === "available"
                          ? copy.available
                          : copy.pending}
                      </span>
                      <span className="ai-kind">
                        {model.kind === "chat"
                          ? copy.plazaChat
                          : copy.plazaImage}
                      </span>
                      {model.free ? (
                        <span className="ai-warning">{copy.freeBadge}</span>
                      ) : null}
                      {model.trainWarning ? (
                        <span className="ai-warning">{copy.trainWarning}</span>
                      ) : null}
                    </div>
                    <span className="ai-model">
                      {model.free
                        ? lang === "en"
                          ? "Free for a limited time · no quota charge"
                          : "限时免费 · 不扣额度"
                        : model.kind === "chat"
                          ? lang === "en"
                            ? "By usage · 30k/5h, 100k/day, 300k/week"
                            : "按用量扣 · 5 小时 3 万 / 天 10 万 / 周 30 万"
                          : lang === "en"
                            ? `${AI_IMAGE_TOKEN_COST.toLocaleString()} tokens each`
                            : `每张扣 ${AI_IMAGE_TOKEN_COST.toLocaleString()} token`}
                    </span>
                  </div>
                  <button
                    className="ai-link-btn"
                    type="button"
                    disabled={model.status !== "available"}
                    onClick={() => usePlazaModel(model)}
                  >
                    {copy.plazaUse}
                    <Icon name="right" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <StudioFooter quota={signedIn ? quota : null} lang={lang} copy={copy} />
    </section>
  );
}

const CODE_EXT: Record<string, string> = {
  php: "php",
  html: "html",
  css: "css",
  js: "js",
  javascript: "js",
  ts: "ts",
  typescript: "ts",
  jsx: "jsx",
  tsx: "tsx",
  py: "py",
  python: "py",
  json: "json",
  sql: "sql",
  sh: "sh",
  bash: "sh",
  md: "md",
  vue: "vue",
};

/** Client-side mirror of the server check, so old history replies that
 * were cut off are flagged too: unclosed fence or unclosed HTML. */
export function replyIncomplete(content: string): boolean {
  if ((content.match(/^```/gm)?.length ?? 0) % 2 === 1) return true;
  return (
    /<!doctype html|<html[\s>]/i.test(content) && !/<\/html\s*>/i.test(content)
  );
}

/** Pull fenced code blocks out of a reply as downloadable files. A fence
 * like ```php index.php names the file; otherwise index.<ext> by language.
 * Files are only downloaded — nothing runs them on the server. */
export function extractCodeFiles(
  content: string,
): Array<{ name: string; content: string }> {
  const files: Array<{ name: string; content: string }> = [];
  const seen = new Set<string>();
  const re = /```([A-Za-z0-9#+.-]*)(?:[ \t]+([^\n`]+))?\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(content)) !== null) {
    const lang = (match[1] || "").toLowerCase();
    const named = (match[2] || "").trim();
    let name = /^[A-Za-z0-9._/-]+\.[A-Za-z0-9]+$/.test(named)
      ? named.replace(/^\/+/, "")
      : "";
    if (!name) {
      let ext = CODE_EXT[lang];
      if (!ext) {
        const body = match[3].trimStart();
        if (/^<!doctype html|^<html[\s>]/i.test(body)) ext = "html";
        else if (body.startsWith("<?php")) ext = "php";
        else continue;
      }
      name =
        files.length === 0 ? `index.${ext}` : `file${files.length + 1}.${ext}`;
    }
    if (seen.has(name)) continue;
    seen.add(name);
    files.push({ name, content: match[3] });
    if (files.length >= 50) break;
  }
  if (files.length === 0) {
    // Truncated reply: the last fence never closed. Still offer the
    // partial file for salvage; replyIncomplete flags it in the UI.
    const open = content.match(
      /```([A-Za-z0-9#+.-]*)(?:[ \t]+([^\n`]+))?\n([\s\S]*)$/,
    );
    if (open && (content.match(/^```/gm)?.length ?? 0) % 2 === 1) {
      const lang = (open[1] || "").toLowerCase();
      const named = (open[2] || "").trim();
      let name = /^[A-Za-z0-9._/-]+\.[A-Za-z0-9]+$/.test(named)
        ? named.replace(/^\/+/, "")
        : "";
      if (!name) {
        let ext = CODE_EXT[lang];
        if (!ext) {
          const body = open[3].trimStart();
          if (/^<!doctype html|^<html[\s>]/i.test(body)) ext = "html";
          else if (body.startsWith("<?php")) ext = "php";
        }
        if (ext) name = `index.${ext}`;
      }
      if (name) files.push({ name, content: open[3] });
    }
  }
  if (files.length === 0) {
    // Model dumped raw HTML/PHP with no code fence at all.
    const trimmed = content.trim();
    const htmlStart = trimmed.search(/<!doctype html|<html[\s>]/i);
    if (htmlStart >= 0) {
      files.push({ name: "index.html", content: trimmed.slice(htmlStart) });
    } else if (trimmed.startsWith("<?php")) {
      files.push({ name: "index.php", content: trimmed });
    }
  }
  return files;
}
