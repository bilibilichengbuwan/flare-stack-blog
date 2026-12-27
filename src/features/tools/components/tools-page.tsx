import {
  Braces,
  Clock3,
  Crop,
  FileImage,
  Film,
  Grid3x3,
  ImageDown,
  KeyRound,
  Layers,
  type LucideIcon,
  Palette,
  QrCode,
  Radar,
  ShieldCheck,
  Sparkles,
  Stamp,
  TextCursorInput,
  Trophy,
  Tv,
} from "lucide-react";
import { getLocale } from "@/paraglide/runtime";
import { TOOLS, toolText, toolsCopy } from "../tools-data";
import "./tools.css";

const ICONS: Record<string, LucideIcon> = {
  cover: FileImage,
  "bilibili-cover": Tv,
  "tier-list": Trophy,
  gif: Film,
  "word-count": TextCursorInput,
  "image-crop": Crop,
  "image-compress": ImageDown,
  watermark: Stamp,
  "grid-split": Grid3x3,
  qr: QrCode,
  color: Palette,
  json: Braces,
  password: KeyRound,
  timestamp: Clock3,
  "image-convert": Layers,
  "flash-card": Sparkles,
  "latency-locate": Radar,
};

/**
 * /tools list: pastel-glow portal language, same family as the home
 * page. Cards are solid faces with pastel icon chips; glass only on
 * the local-processing pill.
 */
export function ToolsPage() {
  const locale = getLocale();
  const copy = toolsCopy(locale);
  return (
    <div className="tools-page">
      <div className="tl-hero-wrap">
        <header className="tl-hero tools-wrap">
          <p className="tl-eyebrow">{copy.eyebrow.toUpperCase()}</p>
          <h1>
            {copy.headline.replace(/。$/, "")}
            <span className="tl-dot">.</span>
          </h1>
          <p className="tl-lede">{copy.lede}</p>
          <span className="tl-local-pill">
            <ShieldCheck size={15} />
            {copy.local}
          </span>
        </header>
      </div>
      <div className="tools-wrap">
        <section className="tl-grid">
          {TOOLS.map((tool) => {
            const text = toolText(tool, locale);
            const Icon = ICONS[tool.slug] ?? Sparkles;
            return (
              <a
                className="tl-card"
                key={tool.slug}
                href={`/tools/${tool.slug}`}
              >
                <span className={`tl-chip tl-tone-${tool.tone}`}>
                  <Icon />
                </span>
                <h2>{text.name}</h2>
                <p>{text.line}</p>
              </a>
            );
          })}
        </section>
        <p className="tl-foot">{copy.footNote}</p>
      </div>
    </div>
  );
}
