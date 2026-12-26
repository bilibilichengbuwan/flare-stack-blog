import { useCallback, useEffect, useRef, useState } from "react";
import {
  canvasToBlob,
  downloadBlob,
  drawCover,
  Field,
  fileToImage,
  formatBytes,
  ImageDrop,
  type Locale,
  makeCanvas,
  pick,
  Seg,
} from "./shared";

/* ---------- Cover maker ---------- */

const COVER_PRESETS = [
  { bg: "#fff7ed", fg: "#1c1917", accent: "#ff5a2a" },
  { bg: "#1c1917", fg: "#fafaf9", accent: "#fbbf24" },
  { bg: "#ede9fe", fg: "#2e1065", accent: "#7c3aed" },
  { bg: "#e0f2fe", fg: "#0c2d48", accent: "#0284c7" },
  { bg: "#dcfce7", fg: "#14532d", accent: "#16a34a" },
  { bg: "#ffe4e6", fg: "#4c0519", accent: "#e11d48" },
];
const COVER_SIZES = {
  "16:9": [1280, 720],
  "4:3": [1200, 900],
  "1:1": [1080, 1080],
  "9:16": [720, 1280],
} as const;
type CoverSize = keyof typeof COVER_SIZES;

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): Array<string> {
  const lines: Array<string> = [];
  for (const raw of text.split("\n")) {
    let line = "";
    for (const ch of raw) {
      if (ctx.measureText(line + ch).width > maxWidth && line) {
        lines.push(line);
        line = ch;
      } else {
        line += ch;
      }
    }
    lines.push(line);
  }
  return lines;
}

export function CoverTool({ locale }: { locale: Locale }) {
  const [title, setTitle] = useState(
    pick(locale, "在这里写大标题", "Your big title here"),
  );
  const [sub, setSub] = useState(
    pick(locale, "一行小字副标题", "A one-line subtitle"),
  );
  const [preset, setPreset] = useState(0);
  const [bg, setBg] = useState(COVER_PRESETS[0].bg);
  const [fg, setFg] = useState(COVER_PRESETS[0].fg);
  const [size, setSize] = useState<CoverSize>("16:9");
  const [fontScale, setFontScale] = useState(100);
  const [align, setAlign] = useState<"left" | "center">("left");
  const [bgImg, setBgImg] = useState<HTMLImageElement | null>(null);
  const [dim, setDim] = useState(35);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const [w, h] = COVER_SIZES[size];
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    const accent = COVER_PRESETS[preset].accent;
    if (bgImg) {
      const covered = drawCover(bgImg, w, h);
      ctx.drawImage(covered, 0, 0);
      ctx.fillStyle = `rgba(0,0,0,${dim / 100})`;
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(w * 0.92, h * 0.08, Math.min(w, h) * 0.34, 0, Math.PI * 2);
      ctx.globalAlpha = 0.16;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    const pad = w * 0.08;
    const titleSize = Math.round(Math.min(w, h) * 0.13 * (fontScale / 100));
    ctx.fillStyle = bgImg ? "#ffffff" : fg;
    ctx.font = `800 ${titleSize}px ui-rounded, "PingFang SC", sans-serif`;
    ctx.textBaseline = "top";
    const lines = wrapLines(ctx, title, w - pad * 2);
    const lineH = titleSize * 1.18;
    const subSize = Math.round(titleSize * 0.34);
    const blockH = lines.length * lineH + subSize * 2.2;
    let y = (h - blockH) / 2;
    const xFor = (line: string) =>
      align === "center" ? (w - ctx.measureText(line).width) / 2 : pad;
    // Accent bar
    ctx.fillStyle = accent;
    const barW = titleSize * 0.9;
    ctx.fillRect(
      align === "center" ? (w - barW) / 2 : pad,
      y - titleSize * 0.42,
      barW,
      Math.max(6, titleSize * 0.11),
    );
    ctx.fillStyle = bgImg ? "#ffffff" : fg;
    for (const line of lines) {
      ctx.fillText(line, xFor(line), y);
      y += lineH;
    }
    if (sub.trim()) {
      ctx.font = `500 ${subSize}px "PingFang SC", sans-serif`;
      ctx.globalAlpha = 0.72;
      ctx.fillText(sub, xFor(sub), y + subSize * 0.7);
      ctx.globalAlpha = 1;
    }
  }, [title, sub, preset, bg, fg, size, fontScale, align, bgImg, dim]);

  useEffect(draw, [draw]);

  return (
    <div className="tl-cols">
      <div>
        <Field label={pick(locale, "大标题", "Title")}>
          <textarea
            className="tl-textarea"
            style={{ minHeight: 84 }}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label={pick(locale, "副标题", "Subtitle")}>
          <input
            className="tl-input"
            value={sub}
            onChange={(e) => setSub(e.target.value)}
          />
        </Field>
        <Field label={pick(locale, "配色", "Colors")}>
          <div className="tl-row">
            {COVER_PRESETS.map((p, i) => (
              <button
                key={p.bg}
                type="button"
                aria-label={`preset ${i + 1}`}
                onClick={() => {
                  setPreset(i);
                  setBg(p.bg);
                  setFg(p.fg);
                }}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 14,
                  border:
                    preset === i
                      ? "2.5px solid var(--tl-accent)"
                      : "1px solid var(--tl-hair)",
                  background: `linear-gradient(135deg, ${p.bg} 55%, ${p.accent} 55%)`,
                  cursor: "pointer",
                }}
              />
            ))}
            <input
              type="color"
              className="tl-color-input"
              value={bg}
              onChange={(e) => setBg(e.target.value)}
              aria-label={pick(locale, "背景色", "Background")}
            />
            <input
              type="color"
              className="tl-color-input"
              value={fg}
              onChange={(e) => setFg(e.target.value)}
              aria-label={pick(locale, "文字色", "Text color")}
            />
          </div>
        </Field>
        <Field label={pick(locale, "尺寸", "Size")}>
          <Seg
            value={size}
            onChange={setSize}
            options={(Object.keys(COVER_SIZES) as Array<CoverSize>).map(
              (s) => ({ value: s, label: s }),
            )}
          />
        </Field>
        <Field
          label={`${pick(locale, "标题大小", "Title size")} ${fontScale}%`}
        >
          <input
            type="range"
            className="tl-range"
            min={50}
            max={170}
            value={fontScale}
            onChange={(e) => setFontScale(Number(e.target.value))}
          />
        </Field>
        <Field label={pick(locale, "对齐", "Align")}>
          <Seg
            value={align}
            onChange={setAlign}
            options={[
              { value: "left", label: pick(locale, "左对齐", "Left") },
              { value: "center", label: pick(locale, "居中", "Center") },
            ]}
          />
        </Field>
        <Field
          label={pick(locale, "背景图（可选）", "Background image (optional)")}
        >
          <ImageDrop
            locale={locale}
            onFiles={async ([file]) => setBgImg(await fileToImage(file))}
          />
          {bgImg ? (
            <div style={{ marginTop: 12 }}>
              <span className="tl-label">
                {pick(locale, "压暗", "Darken")} {dim}%
              </span>
              <input
                type="range"
                className="tl-range"
                min={0}
                max={80}
                value={dim}
                onChange={(e) => setDim(Number(e.target.value))}
              />
              <button
                type="button"
                className="tl-btn tl-btn-ghost"
                onClick={() => setBgImg(null)}
              >
                {pick(locale, "去掉背景图", "Remove image")}
              </button>
            </div>
          ) : null}
        </Field>
      </div>
      <div>
        <canvas
          ref={canvasRef}
          className="tl-preview"
          style={{ width: "100%" }}
        />
        <div className="tl-row" style={{ marginTop: 16 }}>
          <button
            type="button"
            className="tl-btn tl-btn-accent"
            onClick={async () => {
              if (canvasRef.current) {
                downloadBlob(
                  await canvasToBlob(canvasRef.current),
                  "cover.png",
                );
              }
            }}
          >
            {pick(locale, "下载 PNG", "Download PNG")}
          </button>
          <span className="tl-note" style={{ marginTop: 0 }}>
            {COVER_SIZES[size][0]}×{COVER_SIZES[size][1]}
          </span>
        </div>
      </div>
    </div>
  );
}

/* ---------- Crop ---------- */

const CROP_RATIOS = {
  free: 0,
  "1:1": 1,
  "4:3": 4 / 3,
  "3:4": 3 / 4,
  "16:9": 16 / 9,
  "9:16": 9 / 16,
} as const;
type CropRatio = keyof typeof CROP_RATIOS;

export function CropTool({ locale }: { locale: Locale }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [src, setSrc] = useState("");
  const [ratio, setRatio] = useState<CropRatio>("free");
  const [box, setBox] = useState({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: "move" | "resize";
    startX: number;
    startY: number;
    box: typeof box;
  } | null>(null);

  const applyRatio = useCallback(
    (r: CropRatio, image: HTMLImageElement | null) => {
      setRatio(r);
      if (!image || CROP_RATIOS[r] === 0) return;
      const imgRatio = image.naturalWidth / image.naturalHeight;
      const target = CROP_RATIOS[r] / imgRatio; // w/h in relative coords
      let w = 0.84;
      let h = w / target;
      if (h > 0.84) {
        h = 0.84;
        w = h * target;
      }
      setBox({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
    },
    [],
  );

  const onPointer = (mode: "move" | "resize") => (e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { mode, startX: e.clientX, startY: e.clientY, box };
  };
  const onMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage || !img) return;
    const rect = stage.getBoundingClientRect();
    const dx = (e.clientX - drag.startX) / rect.width;
    const dy = (e.clientY - drag.startY) / rect.height;
    const b = { ...drag.box };
    if (drag.mode === "move") {
      b.x = Math.min(Math.max(0, b.x + dx), 1 - b.w);
      b.y = Math.min(Math.max(0, b.y + dy), 1 - b.h);
    } else {
      b.w = Math.min(Math.max(0.05, b.w + dx), 1 - b.x);
      if (CROP_RATIOS[ratio] > 0) {
        const target =
          CROP_RATIOS[ratio] / (img.naturalWidth / img.naturalHeight);
        b.h = b.w / target;
        if (b.y + b.h > 1) {
          b.h = 1 - b.y;
          b.w = b.h * target;
        }
      } else {
        b.h = Math.min(Math.max(0.05, b.h + dy), 1 - b.y);
      }
    }
    setBox(b);
  };

  if (!img) {
    return (
      <ImageDrop
        locale={locale}
        onFiles={async ([file]) => {
          const image = await fileToImage(file);
          setSrc(URL.createObjectURL(file));
          setImg(image);
          setBox({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
        }}
      />
    );
  }
  const outW = Math.round(box.w * img.naturalWidth);
  const outH = Math.round(box.h * img.naturalHeight);
  return (
    <div>
      <div className="tl-row" style={{ marginBottom: 16 }}>
        <Seg
          value={ratio}
          onChange={(r) => applyRatio(r, img)}
          options={(Object.keys(CROP_RATIOS) as Array<CropRatio>).map((r) => ({
            value: r,
            label: r === "free" ? pick(locale, "自由", "Free") : r,
          }))}
        />
        <span className="tl-note" style={{ marginTop: 0 }}>
          {outW}×{outH}px
        </span>
      </div>
      <div
        className="tl-crop-stage"
        ref={stageRef}
        onPointerMove={onMove}
        onPointerUp={() => (dragRef.current = null)}
      >
        <img
          src={src}
          alt=""
          className="tl-preview"
          style={{ maxHeight: 520, width: "auto", maxWidth: "100%" }}
          draggable={false}
        />
        <div
          className="tl-crop-box"
          style={{
            left: `${box.x * 100}%`,
            top: `${box.y * 100}%`,
            width: `${box.w * 100}%`,
            height: `${box.h * 100}%`,
          }}
          onPointerDown={onPointer("move")}
        >
          <span
            className="tl-crop-handle"
            onPointerDown={(e) => {
              e.stopPropagation();
              onPointer("resize")(e);
            }}
          />
        </div>
      </div>
      <div className="tl-row" style={{ marginTop: 18 }}>
        <button
          type="button"
          className="tl-btn tl-btn-accent"
          onClick={async () => {
            const canvas = makeCanvas(outW, outH);
            canvas
              .getContext("2d")!
              .drawImage(
                img,
                box.x * img.naturalWidth,
                box.y * img.naturalHeight,
                outW,
                outH,
                0,
                0,
                outW,
                outH,
              );
            downloadBlob(await canvasToBlob(canvas), "cropped.png");
          }}
        >
          {pick(locale, "下载裁切图", "Download crop")}
        </button>
        <button
          type="button"
          className="tl-btn tl-btn-ghost"
          onClick={() => setImg(null)}
        >
          {pick(locale, "换一张", "Another image")}
        </button>
      </div>
    </div>
  );
}

/* ---------- Batch image processing (compress / convert) ---------- */

interface BatchResult {
  name: string;
  url: string;
  blob: Blob;
  before: number;
  width: number;
  height: number;
}

function useBatch() {
  const [results, setResults] = useState<Array<BatchResult>>([]);
  const [busy, setBusy] = useState(false);
  return { results, setResults, busy, setBusy };
}

function BatchList({
  locale,
  results,
}: {
  locale: Locale;
  results: Array<BatchResult>;
}) {
  if (results.length === 0) return null;
  return (
    <>
      <div className="tl-file-list">
        {results.map((r) => (
          <div className="tl-file-row" key={r.name + r.url}>
            <img src={r.url} alt="" />
            <span className="tl-grow">
              {r.name}
              <br />
              <small style={{ color: "var(--tl-muted)" }}>
                {r.width}×{r.height} · {formatBytes(r.before)} →{" "}
                {formatBytes(r.blob.size)}
              </small>
            </span>
            <button
              type="button"
              className="tl-btn tl-btn-ghost"
              onClick={() => downloadBlob(r.blob, r.name)}
            >
              {pick(locale, "下载", "Save")}
            </button>
          </div>
        ))}
      </div>
      {results.length > 1 ? (
        <button
          type="button"
          className="tl-btn tl-btn-accent"
          style={{ marginTop: 14 }}
          onClick={() => {
            results.forEach((r, i) =>
              setTimeout(() => downloadBlob(r.blob, r.name), i * 350),
            );
          }}
        >
          {pick(locale, "全部下载", "Download all")}
        </button>
      ) : null}
    </>
  );
}

async function processBatch(
  files: Array<File>,
  format: string,
  quality: number,
  maxWidth: number,
): Promise<Array<BatchResult>> {
  const ext = format === "image/jpeg" ? "jpg" : format.split("/")[1];
  const out: Array<BatchResult> = [];
  for (const file of files) {
    const img = await fileToImage(file);
    const scale =
      maxWidth > 0 && img.naturalWidth > maxWidth
        ? maxWidth / img.naturalWidth
        : 1;
    const w = Math.round(img.naturalWidth * scale);
    const h = Math.round(img.naturalHeight * scale);
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext("2d")!;
    if (format === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await canvasToBlob(canvas, format, quality / 100);
    out.push({
      name: `${file.name.replace(/\.[^.]+$/, "")}.${ext}`,
      url: URL.createObjectURL(blob),
      blob,
      before: file.size,
      width: w,
      height: h,
    });
  }
  return out;
}

export function CompressTool({ locale }: { locale: Locale }) {
  const [quality, setQuality] = useState(75);
  const [maxWidth, setMaxWidth] = useState(1920);
  const [format, setFormat] = useState("image/jpeg");
  const { results, setResults, busy, setBusy } = useBatch();
  return (
    <div>
      <div className="tl-cols">
        <Field label={`${pick(locale, "质量", "Quality")} ${quality}`}>
          <input
            type="range"
            className="tl-range"
            min={10}
            max={100}
            value={quality}
            onChange={(e) => setQuality(Number(e.target.value))}
          />
        </Field>
        <Field
          label={pick(locale, "最大宽度（0 不限）", "Max width (0 = none)")}
        >
          <input
            type="number"
            className="tl-input"
            value={maxWidth}
            min={0}
            onChange={(e) => setMaxWidth(Number(e.target.value))}
          />
        </Field>
      </div>
      <Field label={pick(locale, "输出格式", "Format")}>
        <Seg
          value={format}
          onChange={setFormat}
          options={[
            { value: "image/jpeg", label: "JPG" },
            { value: "image/webp", label: "WebP" },
          ]}
        />
      </Field>
      <ImageDrop
        locale={locale}
        multiple
        hint={
          busy
            ? pick(locale, "压缩中…", "Compressing…")
            : pick(
                locale,
                "选图片，选完自动压缩",
                "Pick images, they compress right away",
              )
        }
        onFiles={async (files) => {
          setBusy(true);
          try {
            setResults(await processBatch(files, format, quality, maxWidth));
          } finally {
            setBusy(false);
          }
        }}
      />
      <BatchList locale={locale} results={results} />
    </div>
  );
}

export function ConvertTool({ locale }: { locale: Locale }) {
  const [format, setFormat] = useState("image/png");
  const [quality, setQuality] = useState(90);
  const { results, setResults, busy, setBusy } = useBatch();
  return (
    <div>
      <div className="tl-cols">
        <Field label={pick(locale, "转成", "Convert to")}>
          <Seg
            value={format}
            onChange={setFormat}
            options={[
              { value: "image/png", label: "PNG" },
              { value: "image/jpeg", label: "JPG" },
              { value: "image/webp", label: "WebP" },
            ]}
          />
        </Field>
        {format !== "image/png" ? (
          <Field label={`${pick(locale, "质量", "Quality")} ${quality}`}>
            <input
              type="range"
              className="tl-range"
              min={10}
              max={100}
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
            />
          </Field>
        ) : (
          <div />
        )}
      </div>
      <ImageDrop
        locale={locale}
        multiple
        hint={
          busy
            ? pick(locale, "转换中…", "Converting…")
            : pick(
                locale,
                "选图片，选完自动转换",
                "Pick images, they convert right away",
              )
        }
        onFiles={async (files) => {
          setBusy(true);
          try {
            setResults(await processBatch(files, format, quality, 0));
          } finally {
            setBusy(false);
          }
        }}
      />
      <BatchList locale={locale} results={results} />
    </div>
  );
}

/* ---------- Watermark ---------- */

const WM_POS = ["tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br"] as const;

export function WatermarkTool({ locale }: { locale: Locale }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [text, setText] = useState("chengbuwan.com");
  const [sizePct, setSizePct] = useState(4);
  const [opacity, setOpacity] = useState(55);
  const [color, setColor] = useState("#ffffff");
  const [pos, setPos] = useState<string>("br");
  const [tile, setTile] = useState(false);
  const [angle, setAngle] = useState(-24);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img) return;
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const fontSize = Math.max(12, (img.naturalWidth * sizePct) / 100);
    ctx.font = `600 ${fontSize}px "PingFang SC", sans-serif`;
    ctx.fillStyle = color;
    ctx.globalAlpha = opacity / 100;
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = fontSize / 8;
    const tw = ctx.measureText(text).width;
    if (tile) {
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((angle * Math.PI) / 180);
      const stepX = tw + fontSize * 3;
      const stepY = fontSize * 4.2;
      const diag = Math.hypot(canvas.width, canvas.height);
      for (let y = -diag / 2; y < diag / 2; y += stepY) {
        for (let x = -diag / 2; x < diag / 2; x += stepX) {
          ctx.fillText(text, x, y);
        }
      }
      ctx.restore();
    } else {
      const pad = fontSize * 0.9;
      const col = pos[1];
      const row = pos[0];
      const x =
        col === "l"
          ? pad
          : col === "c"
            ? (canvas.width - tw) / 2
            : canvas.width - tw - pad;
      const y =
        row === "t"
          ? pad + fontSize
          : row === "m"
            ? canvas.height / 2
            : canvas.height - pad;
      ctx.fillText(text, x, y);
    }
    ctx.globalAlpha = 1;
  }, [img, text, sizePct, opacity, color, pos, tile, angle]);

  useEffect(draw, [draw]);

  if (!img) {
    return (
      <ImageDrop
        locale={locale}
        onFiles={async ([file]) => setImg(await fileToImage(file))}
      />
    );
  }
  return (
    <div className="tl-cols">
      <div>
        <Field label={pick(locale, "水印文字", "Watermark text")}>
          <input
            className="tl-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </Field>
        <Field label={`${pick(locale, "字号", "Size")} ${sizePct}%`}>
          <input
            type="range"
            className="tl-range"
            min={1.5}
            max={12}
            step={0.5}
            value={sizePct}
            onChange={(e) => setSizePct(Number(e.target.value))}
          />
        </Field>
        <Field label={`${pick(locale, "不透明度", "Opacity")} ${opacity}%`}>
          <input
            type="range"
            className="tl-range"
            min={5}
            max={100}
            value={opacity}
            onChange={(e) => setOpacity(Number(e.target.value))}
          />
        </Field>
        <Field label={pick(locale, "颜色", "Color")}>
          <input
            type="color"
            className="tl-color-input"
            value={color}
            onChange={(e) => setColor(e.target.value)}
          />
        </Field>
        <Field label={pick(locale, "方式", "Mode")}>
          <Seg
            value={tile ? "tile" : "single"}
            onChange={(v) => setTile(v === "tile")}
            options={[
              { value: "single", label: pick(locale, "单个", "Single") },
              { value: "tile", label: pick(locale, "平铺斜排", "Tiled") },
            ]}
          />
        </Field>
        {tile ? (
          <Field label={`${pick(locale, "角度", "Angle")} ${angle}°`}>
            <input
              type="range"
              className="tl-range"
              min={-60}
              max={60}
              value={angle}
              onChange={(e) => setAngle(Number(e.target.value))}
            />
          </Field>
        ) : (
          <Field label={pick(locale, "位置", "Position")}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 44px)",
                gap: 6,
              }}
            >
              {WM_POS.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-label={p}
                  onClick={() => setPos(p)}
                  style={{
                    height: 36,
                    borderRadius: 10,
                    border: "1px solid var(--tl-hair)",
                    background:
                      pos === p ? "var(--tl-accent)" : "var(--tl-sunken)",
                    cursor: "pointer",
                  }}
                />
              ))}
            </div>
          </Field>
        )}
      </div>
      <div>
        <canvas
          ref={canvasRef}
          className="tl-preview"
          style={{ width: "100%" }}
        />
        <div className="tl-row" style={{ marginTop: 16 }}>
          <button
            type="button"
            className="tl-btn tl-btn-accent"
            onClick={async () => {
              if (canvasRef.current) {
                downloadBlob(
                  await canvasToBlob(canvasRef.current),
                  "watermarked.png",
                );
              }
            }}
          >
            {pick(locale, "下载 PNG", "Download PNG")}
          </button>
          <button
            type="button"
            className="tl-btn tl-btn-ghost"
            onClick={() => setImg(null)}
          >
            {pick(locale, "换一张", "Another image")}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Grid split ---------- */

export function GridTool({ locale }: { locale: Locale }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [src, setSrc] = useState("");
  const [n, setN] = useState("3");
  const [parts, setParts] = useState<Array<BatchResult>>([]);

  const split = useCallback(async (image: HTMLImageElement, count: number) => {
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const sx = (image.naturalWidth - side) / 2;
    const sy = (image.naturalHeight - side) / 2;
    const cell = Math.floor(side / count);
    const out: Array<BatchResult> = [];
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        const canvas = makeCanvas(cell, cell);
        canvas
          .getContext("2d")!
          .drawImage(
            image,
            sx + c * cell,
            sy + r * cell,
            cell,
            cell,
            0,
            0,
            cell,
            cell,
          );
        const blob = await canvasToBlob(canvas);
        out.push({
          name: `grid-${r * count + c + 1}.png`,
          url: URL.createObjectURL(blob),
          blob,
          before: 0,
          width: cell,
          height: cell,
        });
      }
    }
    setParts(out);
  }, []);

  if (!img) {
    return (
      <ImageDrop
        locale={locale}
        onFiles={async ([file]) => {
          const image = await fileToImage(file);
          setSrc(URL.createObjectURL(file));
          setImg(image);
          await split(image, Number(n));
        }}
      />
    );
  }
  const count = Number(n);
  return (
    <div className="tl-cols">
      <div>
        <Field label={pick(locale, "切法", "Grid")}>
          <Seg
            value={n}
            onChange={(v) => {
              setN(v);
              void split(img, Number(v));
            }}
            options={[
              { value: "2", label: "2×2" },
              { value: "3", label: "3×3" },
              { value: "4", label: "4×4" },
            ]}
          />
        </Field>
        <p className="tl-note">
          {pick(
            locale,
            "先居中裁成正方形再切。下载顺序从左上到右下，发朋友圈时倒着选。",
            "Center-cropped to a square first. Files run top-left to bottom-right.",
          )}
        </p>
        <div className="tl-row">
          <button
            type="button"
            className="tl-btn tl-btn-accent"
            onClick={() =>
              parts.forEach((p, i) =>
                setTimeout(() => downloadBlob(p.blob, p.name), i * 350),
              )
            }
          >
            {pick(
              locale,
              `全部下载 ${parts.length} 张`,
              `Download all ${parts.length}`,
            )}
          </button>
          <button
            type="button"
            className="tl-btn tl-btn-ghost"
            onClick={() => {
              setImg(null);
              setParts([]);
            }}
          >
            {pick(locale, "换一张", "Another image")}
          </button>
        </div>
      </div>
      <div>
        <div style={{ position: "relative", lineHeight: 0 }}>
          <img
            src={src}
            alt=""
            className="tl-preview"
            style={{ width: "100%" }}
          />
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "grid",
              gridTemplateColumns: `repeat(${count}, 1fr)`,
              gridTemplateRows: `repeat(${count}, 1fr)`,
            }}
          >
            {parts.map((p) => (
              <button
                key={p.name}
                type="button"
                title={p.name}
                onClick={() => downloadBlob(p.blob, p.name)}
                style={{
                  border: "1px solid rgba(255,255,255,0.85)",
                  background: "transparent",
                  cursor: "pointer",
                  padding: 0,
                }}
              />
            ))}
          </div>
        </div>
        <p className="tl-note">
          {pick(
            locale,
            "点任意一格单独下载。",
            "Tap any cell to download it alone.",
          )}
        </p>
      </div>
    </div>
  );
}
