import { ArrowLeft } from "lucide-react";
import { type ComponentType, lazy, Suspense } from "react";
import { getLocale } from "@/paraglide/runtime";
import { toolBySlug, toolText, toolsCopy } from "../tools-data";
import "./tools.css";

type ToolComponent = ComponentType<{ locale: string }>;

const REGISTRY: Record<string, () => Promise<{ default: ToolComponent }>> = {
  cover: () =>
    import("./image-tools").then((mod) => ({ default: mod.CoverTool })),
  "image-crop": () =>
    import("./image-tools").then((mod) => ({ default: mod.CropTool })),
  "image-compress": () =>
    import("./image-tools").then((mod) => ({ default: mod.CompressTool })),
  watermark: () =>
    import("./image-tools").then((mod) => ({ default: mod.WatermarkTool })),
  "grid-split": () =>
    import("./image-tools").then((mod) => ({ default: mod.GridTool })),
  "image-convert": () =>
    import("./image-tools").then((mod) => ({ default: mod.ConvertTool })),
  "word-count": () =>
    import("./text-tools").then((mod) => ({ default: mod.WordCountTool })),
  json: () => import("./text-tools").then((mod) => ({ default: mod.JsonTool })),
  password: () =>
    import("./text-tools").then((mod) => ({ default: mod.PasswordTool })),
  timestamp: () =>
    import("./text-tools").then((mod) => ({ default: mod.TimestampTool })),
  color: () =>
    import("./text-tools").then((mod) => ({ default: mod.ColorTool })),
  qr: () => import("./qr-tool").then((mod) => ({ default: mod.QrTool })),
  "bilibili-cover": () =>
    import("./fun-tools").then((mod) => ({ default: mod.BilibiliTool })),
  "tier-list": () =>
    import("./fun-tools").then((mod) => ({ default: mod.TierTool })),
  gif: () => import("./fun-tools").then((mod) => ({ default: mod.GifTool })),
  "flash-card": () =>
    import("./fun-tools").then((mod) => ({ default: mod.FlashTool })),
  "latency-locate": () =>
    import("./locate-tool").then((mod) => ({ default: mod.LocateTool })),
};

const LAZY: Record<string, ToolComponent> = {};
function lazyTool(slug: string): ToolComponent | undefined {
  const loader = REGISTRY[slug];
  if (!loader) return undefined;
  if (!LAZY[slug]) LAZY[slug] = lazy(loader);
  return LAZY[slug];
}

export function ToolPage({ slug }: { slug: string }) {
  const locale = getLocale();
  const copy = toolsCopy(locale);
  const tool = toolBySlug(slug);
  const Component = tool ? lazyTool(slug) : undefined;
  if (!tool || !Component) {
    return (
      <div className="tools-page">
        <div className="tools-wrap tl-tool-head">
          <a className="tl-back" href="/tools">
            <ArrowLeft size={16} /> {copy.back}
          </a>
          <h1>{copy.notFound}</h1>
        </div>
      </div>
    );
  }
  const text = toolText(tool, locale);
  return (
    <div className="tools-page">
      <div className="tools-wrap">
        <header className="tl-tool-head">
          <a className="tl-back" href="/tools">
            <ArrowLeft size={16} /> {copy.back}
          </a>
          <h1>
            {text.name}
            <span className="tl-dot">.</span>
          </h1>
          <p className="tl-lede">{text.line}</p>
        </header>
        <section className="tl-panel">
          <Suspense fallback={<p className="tl-note">…</p>}>
            <Component locale={locale} />
          </Suspense>
        </section>
      </div>
    </div>
  );
}
