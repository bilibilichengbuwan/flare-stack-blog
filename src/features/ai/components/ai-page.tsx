import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { sessionQuery } from "@/features/auth/queries";
import { useThemeRecipe } from "@/features/theme/components/theme-recipe";
import { getLocale } from "@/paraglide/runtime";
import { aiCopy } from "../ai-copy";
import {
  compressImage,
  cropToRatio,
  loadChatSessions,
  loadImageRecords,
  saveChatSessions,
  saveImageRecords,
  type ChatPackage,
  type ChatSession,
  type ChatTurn,
  type ImageRecord,
} from "../ai-history";
import {
  AI_PLANS,
  AI_IMAGE_SIZES,
  AI_IMAGE_TOKEN_COST,
  AI_MODELS,
  aiTierLabel,
  aiModelById,
  DEFAULT_CHAT_MODEL_ID,
  DEFAULT_IMAGE_MODEL_ID,
  type AiImageSizeId,
  type AiModel,
} from "../ai-models";
import "./ai-page.css";

type Tab = "chat" | "image" | "plaza";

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

/** /ai: free chat + image generation, model picker, local history, plaza. */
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
  const logRef = useRef<HTMLDivElement>(null);

  const [imageModelId, setImageModelId] = useState(DEFAULT_IMAGE_MODEL_ID);
  const [sizeId, setSizeId] = useState<AiImageSizeId>("square");
  const [prompt, setPrompt] = useState("");
  const [image, setImage] = useState("");
  const [imageModel, setImageModel] = useState("");
  const [imageNote, setImageNote] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const [polishBusy, setPolishBusy] = useState(false);
  const [imageError, setImageError] = useState("");
  const [imageRecords, setImageRecords] = useState<ImageRecord[]>([]);

  const [quota, setQuota] = useState<{
    plan: string;
    windows: Array<{
      name: string;
      limit: number;
      used: number;
      remaining: number;
      resetAt: number | null;
    }>;
  } | null>(null);
  const [plazaQuery, setPlazaQuery] = useState("");
  const [plazaKind, setPlazaKind] = useState<"all" | "chat" | "image">("all");

  useEffect(() => {
    setSessions(loadChatSessions());
    setImageRecords(loadImageRecords());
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
    scrollLog();
    try {
      const data = await postJson("/api/ai/chat", {
        model: chatModelId,
        messages: next.map(({ role, content }) => ({ role, content })),
      });
      const pkg = parseChatPackage(data.package);
      const done: ChatTurn[] = [
        ...next,
        {
          role: "assistant",
          content: typeof data.reply === "string" ? data.reply : "",
          model: typeof data.tier === "string" ? data.tier : undefined,
          ...(pkg ? { package: pkg } : {}),
        },
      ];
      applyQuota(data);
      if (data.switched) setChatError(copy.switchedNote);
      setTurns(done);
      persistSession(done, chatModelId);
    } catch (error) {
      setChatError(errorText(error));
      persistSession(next, chatModelId);
    } finally {
      setChatBusy(false);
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

  const generateImage = async () => {
    const text = prompt.trim();
    if (!text || imageBusy) return;
    setImageError("");
    setImageNote("");
    setImageBusy(true);
    try {
      const data = await postJson("/api/ai/image", {
        prompt: text,
        model: imageModelId,
        size: sizeId,
      });
      const returned = typeof data.image === "string" ? data.image : "";
      const raw = returned.startsWith("data:")
        ? returned
        : `data:image/jpeg;base64,${returned}`;
      const width = typeof data.width === "number" ? data.width : 1024;
      const height = typeof data.height === "number" ? data.height : 1024;
      const native = data.nativeSize === true;
      const final =
        !native && width !== height
          ? await cropToRatio(raw, width, height)
          : raw;
      if (!native && width !== height) setImageNote(copy.croppedNote);
      applyQuota(data);
      setImage(final);
      const modelName = typeof data.tier === "string" ? data.tier : "";
      setImageModel(modelName);
      const thumb = await compressImage(final);
      const record: ImageRecord = {
        id: newId(),
        prompt: text,
        model: modelName,
        sizeId,
        createdAt: Date.now(),
        thumb,
      };
      setImageRecords((prev) => saveImageRecords([record, ...prev]));
    } catch (error) {
      setImageError(errorText(error));
    } finally {
      setImageBusy(false);
    }
  };

  const polishPrompt = async () => {
    const text = prompt.trim();
    if (!text || polishBusy) return;
    setImageError("");
    setPolishBusy(true);
    try {
      const data = await postJson("/api/ai/chat", {
        model: "tier-fast",
        messages: [
          {
            role: "system",
            content:
              "You expand short image ideas into one vivid image-generation prompt. Keep the user's subject and intent, add composition, light, style and detail. Reply with the prompt only, no explanation, under 120 words. Use the same language as the user.",
          },
          { role: "user", content: text },
        ],
      });
      if (typeof data.reply === "string" && data.reply.trim()) {
        setPrompt(data.reply.trim().slice(0, 1000));
      }
    } catch (error) {
      setImageError(errorText(error));
    } finally {
      setPolishBusy(false);
    }
  };

  const usePlazaModel = (model: AiModel) => {
    if (model.status !== "available") return;
    if (model.kind === "chat") {
      setChatModelId(model.id);
      setTab("chat");
    } else {
      setImageModelId(model.id);
      setTab("image");
    }
  };

  const chatModels = AI_MODELS.filter((m) => m.kind === "chat");
  const imageModels = AI_MODELS.filter((m) => m.kind === "image");
  const plazaModels = AI_MODELS.filter((m) => {
    if (plazaKind !== "all" && m.kind !== plazaKind) return false;
    const q = plazaQuery.trim().toLowerCase();
    if (!q) return true;
    return m.tierLabel[lang].toLowerCase().includes(q);
  });

  const modelSelect = (
    models: AiModel[],
    value: string,
    onChange: (id: string) => void,
  ) => (
    <label className="ai-field">
      <span>{copy.modelLabel}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {models.map((m) => (
          <option key={m.id} value={m.id} disabled={m.status !== "available"}>
            {m.tierLabel[lang]}
            {m.status !== "available" ? `（${copy.pending}）` : ""}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <section className="ai-page fuwari-card-base fuwari-card-panel fuwari-content-enter">
      <header
        className="ai-heading"
        data-accent={headingAccent === "off" ? "off" : undefined}
      >
        <h1>{copy.title}</h1>
        <p>{copy.intro}</p>
      </header>

      <div className="ai-tabs" role="tablist">
        {(
          [
            ["chat", copy.chatTab],
            ["image", copy.imageTab],
            ["plaza", copy.plazaTab],
          ] as Array<[Tab, string]>
        ).map(([id, label]) => (
          <Button
            key={id}
            variant={tab === id ? "primary" : "regular"}
            size="sm"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </Button>
        ))}
      </div>

      {!signedIn && !sessionPending && tab !== "plaza" ? (
        <div className="ai-panel ai-login-gate">
          <p className="ai-empty">{copy.loginRequired}</p>
          <a className="ai-download" href="/login?redirectTo=/ai">
            {copy.loginCta}
          </a>
        </div>
      ) : tab === "chat" ? (
        <div className="ai-panel">
          <div className="ai-controls">
            {modelSelect(chatModels, chatModelId, setChatModelId)}
          </div>
          <div className="ai-log" ref={logRef} aria-live="polite">
            {turns.length === 0 ? (
              <p className="ai-empty">{copy.chatEmpty}</p>
            ) : (
              turns.map((turn, index) => (
                <div key={index} className="ai-turn" data-role={turn.role}>
                  <p>{turn.content}</p>
                  {turn.model && !turn.model.includes("/") ? (
                    <span className="ai-model">
                      {aiTierLabel(turn.model, lang)}
                    </span>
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
                        <span className="ai-model">{copy.packageExpired}</span>
                      ) : (
                        <span className="ai-download-row">
                          <a
                            className="ai-download"
                            href={`/api/ai/files/${turn.package.id}`}
                            download=""
                          >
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
                  {turn.role === "assistant" &&
                  !turn.package &&
                  extractCodeFiles(turn.content).length > 0 ? (
                    <span className="ai-download-row">
                      <Button
                        variant="plain"
                        size="sm"
                        disabled={filesBusy}
                        onClick={() => void downloadFiles(turn.content)}
                      >
                        {copy.downloadFiles}
                        {extractCodeFiles(turn.content).length > 1
                          ? ` (${extractCodeFiles(turn.content).length} · zip)`
                          : ` (${extractCodeFiles(turn.content)[0].name})`}
                      </Button>
                      <span className="ai-model">{copy.filesNote}</span>
                    </span>
                  ) : null}
                  {turn.role === "assistant" &&
                  replyIncomplete(turn.content) ? (
                    <span className="ai-error">{copy.incompleteNote}</span>
                  ) : null}
                </div>
              ))
            )}
            {chatBusy ? (
              <p className="ai-empty">
                {copy.thinking}
                {chatElapsed > 0 ? ` ${chatElapsed}s` : ""}
                {chatElapsed >= 60 ? ` ${copy.thinkingSlow}` : ""}
              </p>
            ) : null}
          </div>
          {chatError ? <p className="ai-error">{chatError}</p> : null}
          <div className="ai-compose">
            <textarea
              value={draft}
              rows={3}
              maxLength={4000}
              placeholder={copy.chatPlaceholder}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void sendChat();
                }
              }}
            />
            <div className="ai-actions">
              <Button
                variant="plain"
                size="sm"
                disabled={chatBusy}
                onClick={startNewChat}
              >
                {copy.newChat}
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={chatBusy}
                disabled={!draft.trim()}
                onClick={() => void sendChat()}
              >
                {copy.send}
              </Button>
            </div>
          </div>

          <div className="ai-history">
            <div className="ai-history-head">
              <h2>{copy.history}</h2>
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
      ) : tab === "image" ? (
        <div className="ai-panel">
          <div className="ai-controls">
            {modelSelect(imageModels, imageModelId, setImageModelId)}
          </div>
          <div
            className="ai-controls"
            role="radiogroup"
            aria-label={copy.sizeLabel}
          >
            <span className="ai-field-label">{copy.sizeLabel}</span>
            {AI_IMAGE_SIZES.map((size) => (
              <Button
                key={size.id}
                variant={sizeId === size.id ? "primary" : "regular"}
                size="sm"
                role="radio"
                aria-checked={sizeId === size.id}
                onClick={() => setSizeId(size.id)}
              >
                {size.label[lang]}
              </Button>
            ))}
          </div>
          <div className="ai-canvas">
            {image ? (
              <img src={image} alt={prompt} />
            ) : (
              <p className="ai-empty">
                {imageBusy ? copy.generating : copy.imageEmpty}
              </p>
            )}
          </div>
          {aiModelById(imageModelId)?.status !== "available" ? (
            <p className="ai-history-note">{copy.imagePending}</p>
          ) : null}
          {imageModel && !imageModel.includes("/") ? (
            <span className="ai-model">{aiTierLabel(imageModel, lang)}</span>
          ) : null}
          {imageNote ? <p className="ai-history-note">{imageNote}</p> : null}
          {imageError ? <p className="ai-error">{imageError}</p> : null}
          <div className="ai-compose">
            <textarea
              value={prompt}
              rows={3}
              maxLength={1000}
              placeholder={copy.imagePlaceholder}
              onChange={(event) => setPrompt(event.target.value)}
            />
            <div className="ai-actions">
              {image ? (
                <a
                  className="ai-download"
                  href={image}
                  download="chengbuwan-ai.jpg"
                >
                  {copy.download}
                </a>
              ) : null}
              <Button
                variant="plain"
                size="sm"
                loading={polishBusy}
                disabled={!prompt.trim() || imageBusy}
                onClick={() => void polishPrompt()}
              >
                {polishBusy ? copy.polishing : copy.polish}
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={imageBusy}
                disabled={
                  !prompt.trim() ||
                  aiModelById(imageModelId)?.status !== "available"
                }
                onClick={() => void generateImage()}
              >
                {copy.generate}
              </Button>
            </div>
          </div>

          <div className="ai-history">
            <div className="ai-history-head">
              <h2>{copy.history}</h2>
              {imageRecords.length > 0 ? (
                <button
                  type="button"
                  className="ai-link-btn"
                  onClick={() => setImageRecords(saveImageRecords([]))}
                >
                  {copy.clearAll}
                </button>
              ) : null}
            </div>
            <p className="ai-history-note">
              {copy.historyNote} {copy.compressedNote}
            </p>
            {imageRecords.length === 0 ? (
              <p className="ai-empty">{copy.historyEmpty}</p>
            ) : (
              <ul className="ai-image-history">
                {imageRecords.map((record) => (
                  <li key={record.id}>
                    <button
                      type="button"
                      className="ai-thumb"
                      title={copy.view}
                      onClick={() => {
                        setImage(record.thumb);
                        setImageModel(record.model);
                        setPrompt(record.prompt);
                        setImageNote(copy.compressedNote);
                      }}
                    >
                      <img src={record.thumb} alt={record.prompt} />
                    </button>
                    <div className="ai-image-meta">
                      <span className="ai-history-title">{record.prompt}</span>
                      <span className="ai-history-meta">
                        {record.model.includes("/")
                          ? ""
                          : aiTierLabel(record.model, lang)}
                        {" · "}
                        {formatTime(record.createdAt, locale)}
                      </span>
                      <span className="ai-image-ops">
                        <button
                          type="button"
                          className="ai-link-btn"
                          onClick={() => setPrompt(record.prompt)}
                        >
                          {copy.reuse}
                        </button>
                        <button
                          type="button"
                          className="ai-link-btn"
                          onClick={() =>
                            setImageRecords((prev) =>
                              saveImageRecords(
                                prev.filter((r) => r.id !== record.id),
                              ),
                            )
                          }
                        >
                          {copy.remove}
                        </button>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <div className="ai-panel">
          <div className="ai-controls">
            <input
              className="ai-search"
              type="search"
              value={plazaQuery}
              placeholder={copy.plazaSearch}
              onChange={(event) => setPlazaQuery(event.target.value)}
            />
            {(
              [
                ["all", copy.plazaAll],
                ["chat", copy.plazaChat],
                ["image", copy.plazaImage],
              ] as Array<["all" | "chat" | "image", string]>
            ).map(([id, label]) => (
              <Button
                key={id}
                variant={plazaKind === id ? "primary" : "regular"}
                size="sm"
                aria-pressed={plazaKind === id}
                onClick={() => setPlazaKind(id)}
              >
                {label}
              </Button>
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
                      <span className="ai-badge" data-status={model.status}>
                        {model.status === "available"
                          ? copy.available
                          : copy.pending}
                      </span>
                      <span className="ai-badge" data-kind={model.kind}>
                        {model.kind === "chat"
                          ? copy.plazaChat
                          : copy.plazaImage}
                      </span>
                      {model.trainWarning ? (
                        <span className="ai-badge">{copy.trainWarning}</span>
                      ) : null}
                    </div>
                    <span className="ai-model">
                      {model.kind === "chat"
                        ? lang === "en"
                          ? "By usage · 30k/5h, 100k/day, 300k/week"
                          : "按用量扣 · 5 小时 3 万 / 天 10 万 / 周 30 万"
                        : lang === "en"
                          ? `${AI_IMAGE_TOKEN_COST.toLocaleString()} tokens each`
                          : `每张扣 ${AI_IMAGE_TOKEN_COST.toLocaleString()} token`}
                    </span>
                  </div>
                  <Button
                    variant="regular"
                    size="sm"
                    disabled={model.status !== "available"}
                    onClick={() => usePlazaModel(model)}
                  >
                    {copy.plazaUse}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {signedIn && quota ? (
        <div className="ai-quota" aria-label={copy.quotaToday}>
          {quota.windows.map((w) => {
            const pct = Math.min(
              100,
              Math.round((w.used / Math.max(1, w.limit)) * 100),
            );
            const label =
              AI_PLANS.free.windows?.find((x) => x.name === w.name)?.label[
                lang
              ] ?? w.name;
            return (
              <div key={w.name} className="ai-quota-row">
                <span className="ai-quota-label">{label}</span>
                <span
                  className="ai-quota-bar"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${label} ${pct}%`}
                >
                  <span
                    className="ai-quota-fill"
                    data-full={pct >= 90 || undefined}
                    style={{ width: `${pct}%` }}
                  />
                </span>
                <span className="ai-quota-pct">{pct}%</span>
                <span className="ai-quota-num">
                  {w.used.toLocaleString()} / {w.limit.toLocaleString()} token
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
      <p className="ai-limits">{copy.limits}</p>
      <p className="ai-legal">
        <a href="/terms">{copy.termsLink}</a>
        <span aria-hidden="true">·</span>
        <a href="/aigc">{copy.aigcLink}</a>
        <span aria-hidden="true">·</span>
        <a href="/privacy">{copy.privacyLink}</a>
      </p>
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
