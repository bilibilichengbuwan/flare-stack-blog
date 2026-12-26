import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { sessionQuery } from "@/features/auth/queries";
import { getLocale } from "@/paraglide/runtime";
import { drawCopy } from "../ai-copy";
import {
  compressImage,
  cropToRatio,
  loadImageRecords,
  saveImageRecords,
  type ImageRecord,
} from "../ai-history";
import {
  AI_IMAGE_SIZES,
  AI_MODELS,
  AI_PLANS,
  aiModelById,
  aiTierLabel,
  DEFAULT_IMAGE_MODEL_ID,
  type AiImageSizeId,
} from "../ai-models";
import "./ai-page.css";
import "./draw-page.css";

type Tab = "generate" | "mine" | "gallery";

/** Error whose message is safe to show as-is (already masked). */
class AiError extends Error {}

function errorText(error: unknown): string {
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
    const message = typeof data.error === "string" ? data.error : "";
    const showMessage = data.code === "QUOTA_EXCEEDED" || response.status < 429;
    throw new AiError(showMessage && message ? message : "429");
  }
  return data;
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatTime(ts: number, locale: string): string {
  return new Date(ts).toLocaleString(locale === "en" ? "en-US" : "zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type Quota = {
  plan: string;
  windows: Array<{
    name: string;
    limit: number;
    used: number;
    remaining: number;
    resetAt: number | null;
  }>;
} | null;

/** /draw: image generation split out of /ai, warm-paper studio layout. */
export function DrawPage() {
  const locale = getLocale();
  const copy = drawCopy(locale);
  const lang = locale === "en" ? "en" : "zh";
  const [tab, setTab] = useState<Tab>("generate");
  const { data: session, isPending: sessionPending } = useQuery(sessionQuery);
  const signedIn = Boolean(session?.user);

  const [modelId, setModelId] = useState(DEFAULT_IMAGE_MODEL_ID);
  const [sizeId, setSizeId] = useState<AiImageSizeId>("square");
  const [styleId, setStyleId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [image, setImage] = useState("");
  const [imageModel, setImageModel] = useState("");
  const [imageNote, setImageNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [polishBusy, setPolishBusy] = useState(false);
  const [error, setError] = useState("");
  const [records, setRecords] = useState<ImageRecord[]>([]);
  const [quota, setQuota] = useState<Quota>(null);
  const [ideaOffset, setIdeaOffset] = useState(0);

  useEffect(() => {
    setRecords(loadImageRecords());
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    fetch("/api/ai/quota")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const q = (data as { quota?: Quota } | null)?.quota;
        if (q) setQuota(q);
      })
      .catch(() => {});
  }, [signedIn]);

  const hour = new Date().getHours();
  const greeting =
    hour < 12
      ? copy.greetingMorning
      : hour < 18
        ? copy.greetingAfternoon
        : copy.greetingEvening;

  const ideas = [0, 1, 2, 3].map(
    (i) => copy.ideas[(ideaOffset + i) % copy.ideas.length],
  );
  const imageModels = AI_MODELS.filter((m) => m.kind === "image");
  const style = copy.styles.find((s) => s.id === styleId);

  const generate = async () => {
    const text = prompt.trim();
    if (!text || busy) return;
    const full = style ? `${text}，${style.suffix}` : text;
    setError("");
    setImageNote("");
    setBusy(true);
    try {
      const data = await postJson("/api/ai/image", {
        prompt: full,
        model: modelId,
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
      const q = data.quota as Quota;
      if (q) setQuota(q);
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
      setRecords((prev) => saveImageRecords([record, ...prev]));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const polish = async () => {
    const text = prompt.trim();
    if (!text || polishBusy) return;
    setError("");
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
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPolishBusy(false);
    }
  };

  const viewRecord = (record: ImageRecord) => {
    setImage(record.thumb);
    setImageModel(record.model);
    setPrompt(record.prompt);
    setImageNote(copy.compressedNote);
    setTab("generate");
  };

  return (
    <section className="draw-page fuwari-content-enter">
      <header className="draw-top">
        <h1>{copy.title}</h1>
        <label className="draw-model">
          <span>{copy.modelLabel}</span>
          <select value={modelId} onChange={(e) => setModelId(e.target.value)}>
            {imageModels.map((m) => (
              <option
                key={m.id}
                value={m.id}
                disabled={m.status !== "available"}
              >
                {m.tierLabel[lang]}
              </option>
            ))}
          </select>
        </label>
      </header>

      {!signedIn && !sessionPending ? (
        <div className="draw-gate">
          <p className="draw-greeting">{greeting}</p>
          <p className="draw-hint">{copy.loginRequired}</p>
          <a className="draw-login" href="/login?redirectTo=/draw">
            {copy.loginCta}
          </a>
        </div>
      ) : tab === "generate" ? (
        <div className="draw-main">
          {!image ? (
            <>
              <p className="draw-greeting">{greeting}</p>
              <p className="draw-hint">{copy.greetingHint}</p>
              <div className="draw-ideas" aria-label={copy.ideasLabel}>
                {ideas.map((idea, i) => (
                  <button
                    key={`${idea.title}-${i}`}
                    type="button"
                    className="draw-idea"
                    data-tone={i}
                    onClick={() => setPrompt(idea.prompt)}
                  >
                    <img
                      className="draw-idea-art"
                      src={idea.image}
                      alt=""
                      width={600}
                      height={800}
                      loading="lazy"
                    />
                    <span className="draw-idea-tag">{idea.tag}</span>
                    <span className="draw-idea-title">{idea.title}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="draw-shuffle"
                onClick={() =>
                  setIdeaOffset((v) => (v + 4) % copy.ideas.length)
                }
              >
                {copy.shuffle}
              </button>
            </>
          ) : (
            <div className="draw-canvas">
              <img src={image} alt={prompt} />
            </div>
          )}
          {busy ? <p className="draw-hint">{copy.generating}</p> : null}
          {aiModelById(modelId)?.status !== "available" ? (
            <p className="draw-hint">{copy.imagePending}</p>
          ) : null}
          {imageModel && !imageModel.includes("/") ? (
            <span className="ai-model">{aiTierLabel(imageModel, lang)}</span>
          ) : null}
          {imageNote ? <p className="draw-hint">{imageNote}</p> : null}
          {error ? <p className="ai-error">{error}</p> : null}

          <div
            className="draw-styles"
            role="radiogroup"
            aria-label={copy.styleLabel}
          >
            <span className="draw-styles-label">{copy.styleLabel}</span>
            <button
              type="button"
              className="draw-chip"
              data-active={!styleId || undefined}
              onClick={() => setStyleId("")}
            >
              {copy.styleNone}
            </button>
            {copy.styles.map((s) => (
              <button
                key={s.id}
                type="button"
                className="draw-chip"
                data-active={styleId === s.id || undefined}
                onClick={() => setStyleId(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div
            className="draw-styles"
            role="radiogroup"
            aria-label={copy.sizeLabel}
          >
            <span className="draw-styles-label">{copy.sizeLabel}</span>
            {AI_IMAGE_SIZES.map((size) => (
              <button
                key={size.id}
                type="button"
                className="draw-chip"
                data-active={sizeId === size.id || undefined}
                onClick={() => setSizeId(size.id)}
              >
                {size.label[lang]}
              </button>
            ))}
          </div>

          <div className="draw-compose">
            <textarea
              value={prompt}
              rows={2}
              maxLength={1000}
              placeholder={copy.placeholder}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void generate();
                }
              }}
            />
            <div className="draw-actions">
              {image ? (
                <a
                  className="draw-download"
                  href={image}
                  download="chengbuwan-draw.jpg"
                >
                  {copy.download}
                </a>
              ) : null}
              <Button
                variant="plain"
                size="sm"
                loading={polishBusy}
                disabled={!prompt.trim() || busy}
                onClick={() => void polish()}
              >
                {polishBusy ? copy.polishing : copy.polish}
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={busy}
                disabled={
                  !prompt.trim() || aiModelById(modelId)?.status !== "available"
                }
                onClick={() => void generate()}
              >
                {copy.generate}
              </Button>
            </div>
          </div>
        </div>
      ) : tab === "mine" ? (
        <div className="draw-main">
          <div className="ai-history-head">
            <h2>{copy.tabMine}</h2>
            {records.length > 0 ? (
              <button
                type="button"
                className="ai-link-btn"
                onClick={() => setRecords(saveImageRecords([]))}
              >
                {copy.clearAll}
              </button>
            ) : null}
          </div>
          <p className="draw-hint">
            {copy.historyNote} {copy.compressedNote}
          </p>
          {records.length === 0 ? (
            <p className="draw-hint">{copy.mineEmpty}</p>
          ) : (
            <ul className="ai-image-history">
              {records.map((record) => (
                <li key={record.id}>
                  <button
                    type="button"
                    className="ai-thumb"
                    title={copy.view}
                    onClick={() => viewRecord(record)}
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
                        onClick={() => {
                          setPrompt(record.prompt);
                          setTab("generate");
                        }}
                      >
                        {copy.reuse}
                      </button>
                      <button
                        type="button"
                        className="ai-link-btn"
                        onClick={() =>
                          setRecords((prev) =>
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
      ) : (
        <div className="draw-main">
          <div className="ai-history-head">
            <h2>{copy.tabGallery}</h2>
          </div>
          {records.length === 0 ? (
            <p className="draw-hint">{copy.galleryEmpty}</p>
          ) : (
            <div className="draw-gallery">
              {records.map((record) => (
                <button
                  key={record.id}
                  type="button"
                  className="draw-gallery-item"
                  title={record.prompt}
                  onClick={() => viewRecord(record)}
                >
                  <img src={record.thumb} alt={record.prompt} />
                  <span>{record.prompt}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <nav className="draw-tabs" aria-label={copy.title}>
        {(
          [
            ["generate", copy.tabGenerate],
            ["mine", copy.tabMine],
            ["gallery", copy.tabGallery],
          ] as Array<[Tab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-active={tab === id || undefined}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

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
