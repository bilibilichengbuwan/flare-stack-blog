import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useThemeRecipe } from "@/features/theme/components/theme-recipe";
import { getLocale } from "@/paraglide/runtime";
import { aiCopy } from "../ai-copy";
import "./ai-page.css";

interface Turn {
  role: "user" | "assistant";
  content: string;
  model?: string;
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
    throw new Error(
      typeof data.error === "string" ? data.error : `http ${response.status}`,
    );
  }
  return data;
}

/** /ai: free chat + image generation. State lives in the page only. */
export function AiPage() {
  const { headingAccent } = useThemeRecipe();
  const copy = aiCopy(getLocale());
  const [tab, setTab] = useState<"chat" | "image">("chat");

  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState("");
  const logRef = useRef<HTMLDivElement>(null);

  const [prompt, setPrompt] = useState("");
  const [image, setImage] = useState("");
  const [imageModel, setImageModel] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState("");

  const scrollLog = () => {
    requestAnimationFrame(() => {
      const log = logRef.current;
      if (log) log.scrollTop = log.scrollHeight;
    });
  };

  const sendChat = async () => {
    const text = draft.trim();
    if (!text || chatBusy) return;
    const next: Turn[] = [...turns, { role: "user", content: text }];
    setTurns(next);
    setDraft("");
    setChatError("");
    setChatBusy(true);
    scrollLog();
    try {
      const data = await postJson("/api/ai/chat", {
        messages: next.map(({ role, content }) => ({ role, content })),
      });
      setTurns([
        ...next,
        {
          role: "assistant",
          content: typeof data.reply === "string" ? data.reply : "",
          model: typeof data.model === "string" ? data.model : undefined,
        },
      ]);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : copy.failed);
    } finally {
      setChatBusy(false);
      scrollLog();
    }
  };

  const generateImage = async () => {
    const text = prompt.trim();
    if (!text || imageBusy) return;
    setImageError("");
    setImageBusy(true);
    try {
      const data = await postJson("/api/ai/image", { prompt: text });
      setImage(
        `data:image/jpeg;base64,${typeof data.image === "string" ? data.image : ""}`,
      );
      setImageModel(typeof data.model === "string" ? data.model : "");
    } catch (error) {
      setImageError(error instanceof Error ? error.message : copy.failed);
    } finally {
      setImageBusy(false);
    }
  };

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
        <Button
          variant={tab === "chat" ? "primary" : "regular"}
          size="sm"
          role="tab"
          aria-selected={tab === "chat"}
          onClick={() => setTab("chat")}
        >
          {copy.chatTab}
        </Button>
        <Button
          variant={tab === "image" ? "primary" : "regular"}
          size="sm"
          role="tab"
          aria-selected={tab === "image"}
          onClick={() => setTab("image")}
        >
          {copy.imageTab}
        </Button>
      </div>

      {tab === "chat" ? (
        <div className="ai-panel">
          <div className="ai-log" ref={logRef} aria-live="polite">
            {turns.length === 0 ? (
              <p className="ai-empty">{copy.chatEmpty}</p>
            ) : (
              turns.map((turn, index) => (
                <div key={index} className="ai-turn" data-role={turn.role}>
                  <p>{turn.content}</p>
                  {turn.model ? (
                    <span className="ai-model">{turn.model}</span>
                  ) : null}
                </div>
              ))
            )}
            {chatBusy ? <p className="ai-empty">{copy.thinking}</p> : null}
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
                disabled={turns.length === 0 || chatBusy}
                onClick={() => {
                  setTurns([]);
                  setChatError("");
                }}
              >
                {copy.clear}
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
        </div>
      ) : (
        <div className="ai-panel">
          <div className="ai-canvas">
            {image ? (
              <img src={image} alt={prompt} />
            ) : (
              <p className="ai-empty">
                {imageBusy ? copy.generating : copy.imageEmpty}
              </p>
            )}
          </div>
          {imageModel ? <span className="ai-model">{imageModel}</span> : null}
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
                variant="primary"
                size="sm"
                loading={imageBusy}
                disabled={!prompt.trim()}
                onClick={() => void generateImage()}
              >
                {copy.generate}
              </Button>
            </div>
          </div>
        </div>
      )}

      <p className="ai-limits">{copy.limits}</p>
    </section>
  );
}
