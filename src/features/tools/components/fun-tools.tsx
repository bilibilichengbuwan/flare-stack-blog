import { useCallback, useEffect, useRef, useState } from "react";
import { encodeGif } from "../gif-encode";
import {
  canvasToBlob,
  CopyButton,
  downloadBlob,
  downloadUrl,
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

/* ---------- Bilibili cover ---------- */

interface BiliInfo {
  title: string;
  pic: string;
  owner: string;
}

export function BilibiliTool({ locale }: { locale: Locale }) {
  const [link, setLink] = useState("");
  const [info, setInfo] = useState<BiliInfo | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const fetchCover = async () => {
    const bv = link.match(/BV[0-9A-Za-z]{10}/)?.[0];
    const av = link.match(/av(\d+)/i)?.[1];
    if (!bv && !av) {
      setError(
        pick(
          locale,
          "没找到 BV 号或 av 号。贴完整视频链接，或者直接贴 BV 号。",
          "No BV or av id found. Paste the full video link or the BV id.",
        ),
      );
      return;
    }
    setBusy(true);
    setError("");
    setInfo(null);
    try {
      const query = bv ? `bvid=${bv}` : `aid=${av}`;
      const res = await fetch(
        `https://api.bilibili.com/x/web-interface/view?${query}`,
      );
      const json = (await res.json()) as {
        code: number;
        message?: string;
        data?: { title: string; pic: string; owner?: { name: string } };
      };
      if (json.code !== 0 || !json.data) {
        setError(
          pick(
            locale,
            `B站接口返回：${json.message ?? json.code}。视频可能不存在或已删除。`,
            `Bilibili said: ${json.message ?? json.code}. The video may be gone.`,
          ),
        );
        return;
      }
      setInfo({
        title: json.data.title,
        pic: json.data.pic.replace(/^http:/, "https:"),
        owner: json.data.owner?.name ?? "",
      });
    } catch {
      setError(
        pick(
          locale,
          "请求被浏览器拦下了（跨域或网络问题）。换个网络再试，或者确认链接没贴错。",
          "The request was blocked (CORS or network). Check the link and try again.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tl-cols">
      <div>
        <Field label={pick(locale, "视频链接或 BV 号", "Video link or BV id")}>
          <input
            className="tl-input"
            placeholder="https://www.bilibili.com/video/BV…"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void fetchCover();
            }}
          />
        </Field>
        <button
          type="button"
          className="tl-btn tl-btn-accent"
          onClick={() => void fetchCover()}
          disabled={busy || !link.trim()}
        >
          {busy
            ? pick(locale, "提取中…", "Fetching…")
            : pick(locale, "提取封面", "Get cover")}
        </button>
        <p className="tl-note">
          {pick(
            locale,
            "只向 B站公开接口问这个视频的封面地址，不登录、不记录。",
            "Only asks Bilibili's public API for this video's cover URL. No login, no logging.",
          )}
        </p>
        {error ? <div className="tl-error">{error}</div> : null}
      </div>
      <div>
        {info ? (
          <>
            <img
              src={info.pic}
              alt={info.title}
              className="tl-preview"
              style={{ width: "100%" }}
              referrerPolicy="no-referrer"
            />
            <p style={{ fontWeight: 700, margin: "14px 0 4px" }}>
              {info.title}
            </p>
            {info.owner ? (
              <p className="tl-note" style={{ marginTop: 0 }}>
                UP {info.owner}
              </p>
            ) : null}
            <div className="tl-row" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="tl-btn tl-btn-accent"
                onClick={async () => {
                  try {
                    const res = await fetch(info.pic);
                    if (!res.ok) throw new Error("bad");
                    downloadBlob(await res.blob(), "bilibili-cover.jpg");
                  } catch {
                    downloadUrl(info.pic, "bilibili-cover.jpg");
                  }
                }}
              >
                {pick(locale, "下载封面", "Download cover")}
              </button>
              <CopyButton text={info.pic} locale={locale} />
            </div>
          </>
        ) : (
          <p className="tl-note" style={{ marginTop: 0 }}>
            {pick(locale, "封面会显示在这里。", "The cover will show up here.")}
          </p>
        )}
      </div>
    </div>
  );
}

/* ---------- Tier list ---------- */

interface TierItem {
  id: number;
  label: string;
  img?: HTMLImageElement;
  url?: string;
}
const TIERS = [
  { zh: "夯", en: "S", color: "#fca5a5" },
  { zh: "顶级", en: "A", color: "#fdba74" },
  { zh: "人上人", en: "B", color: "#fde68a" },
  { zh: "NPC", en: "C", color: "#a7f3d0" },
  { zh: "拉完了", en: "D", color: "#bae6fd" },
];

export function TierTool({ locale }: { locale: Locale }) {
  const [items, setItems] = useState<Array<TierItem>>([]);
  const [placement, setPlacement] = useState<Record<number, number>>({});
  const [draft, setDraft] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const nextId = useRef(1);

  const addText = () => {
    const label = draft.trim();
    if (!label) return;
    const id = nextId.current++;
    setItems((list) => [...list, { id, label }]);
    setPlacement((p) => ({ ...p, [id]: -1 }));
    setDraft("");
  };

  const move = (id: number, tier: number) => {
    setPlacement((p) => ({ ...p, [id]: tier }));
    setSelected(null);
  };

  const renderItem = (item: TierItem) => (
    <span
      key={item.id}
      className="tl-tier-item"
      draggable
      data-drag={selected === item.id}
      style={
        selected === item.id
          ? { outline: "2.5px solid var(--tl-accent)" }
          : undefined
      }
      onDragStart={(e) => e.dataTransfer.setData("text/plain", String(item.id))}
      onClick={(e) => {
        e.stopPropagation();
        setSelected(selected === item.id ? null : item.id);
      }}
    >
      {item.url ? <img src={item.url} alt="" /> : null}
      {item.label}
    </span>
  );

  const exportPng = async () => {
    const width = 1200;
    const tagW = 150;
    const rowH = 118;
    const canvas = makeCanvas(width, rowH * TIERS.length);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#f5f5f4";
    ctx.fillRect(0, 0, width, canvas.height);
    TIERS.forEach((tier, ti) => {
      const y = ti * rowH;
      ctx.fillStyle = tier.color;
      ctx.fillRect(0, y, tagW, rowH);
      ctx.fillStyle = "#1c1917";
      ctx.font = '800 40px "PingFang SC", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(pick(locale, tier.zh, tier.en), tagW / 2, y + rowH / 2);
      ctx.textAlign = "left";
      let x = tagW + 16;
      for (const item of items.filter((i) => placement[i.id] === ti)) {
        ctx.font = '600 30px "PingFang SC", sans-serif';
        const textW = ctx.measureText(item.label).width;
        const chipW = textW + (item.img ? 92 : 36);
        if (x + chipW > width - 12) break;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.roundRect(x, y + 22, chipW, rowH - 44, 16);
        ctx.fill();
        let tx = x + 18;
        if (item.img) {
          const thumb = drawCover(item.img, 56, 56);
          ctx.drawImage(thumb, x + 12, y + (rowH - 56) / 2);
          tx = x + 80;
        }
        ctx.fillStyle = "#1c1917";
        ctx.fillText(item.label, tx, y + rowH / 2);
        x += chipW + 12;
      }
    });
    downloadBlob(await canvasToBlob(canvas), "tier-list.png");
  };

  return (
    <div>
      <div className="tl-row" style={{ marginBottom: 14 }}>
        <input
          className="tl-input"
          style={{ flex: "1 1 200px", width: "auto" }}
          placeholder={pick(
            locale,
            "加个条目，比如：奶茶",
            "Add an item, e.g. milk tea",
          )}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") addText();
          }}
        />
        <button type="button" className="tl-btn" onClick={addText}>
          {pick(locale, "添加", "Add")}
        </button>
      </div>
      <div style={{ marginBottom: 16 }}>
        <ImageDrop
          locale={locale}
          multiple
          hint={pick(locale, "也可以加图片条目", "Or add image items")}
          onFiles={async (files) => {
            for (const file of files) {
              const img = await fileToImage(file);
              const id = nextId.current++;
              setItems((list) => [
                ...list,
                {
                  id,
                  label: file.name.replace(/\.[^.]+$/, "").slice(0, 12),
                  img,
                  url: URL.createObjectURL(file),
                },
              ]);
              setPlacement((p) => ({ ...p, [id]: -1 }));
            }
          }}
        />
      </div>
      {TIERS.map((tier, ti) => (
        <div
          className="tl-tier-row"
          key={tier.zh}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            const id = Number(e.dataTransfer.getData("text/plain"));
            if (id) move(id, ti);
          }}
          onClick={() => {
            if (selected !== null) move(selected, ti);
          }}
        >
          <span className="tl-tier-tag" style={{ background: tier.color }}>
            {pick(locale, tier.zh, tier.en)}
          </span>
          <span className="tl-tier-items">
            {items.filter((i) => placement[i.id] === ti).map(renderItem)}
          </span>
        </div>
      ))}
      <div
        className="tl-tier-row"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const id = Number(e.dataTransfer.getData("text/plain"));
          if (id) move(id, -1);
        }}
        onClick={() => {
          if (selected !== null) move(selected, -1);
        }}
      >
        <span className="tl-tier-tag" style={{ background: "#e7e5e4" }}>
          {pick(locale, "待排", "Pool")}
        </span>
        <span className="tl-tier-items">
          {items.filter((i) => placement[i.id] === -1).map(renderItem)}
          {items.length === 0 ? (
            <span className="tl-note" style={{ marginTop: 0 }}>
              {pick(locale, "先在上面添加条目", "Add some items above first")}
            </span>
          ) : null}
        </span>
      </div>
      <p className="tl-note">
        {pick(
          locale,
          "电脑上拖动条目，手机上点一下条目再点目标行。",
          "Drag items on desktop; on phones tap an item, then tap a row.",
        )}
      </p>
      <div className="tl-row" style={{ marginTop: 12 }}>
        <button
          type="button"
          className="tl-btn tl-btn-accent"
          disabled={items.length === 0}
          onClick={() => void exportPng()}
        >
          {pick(locale, "导出图片", "Export image")}
        </button>
        <button
          type="button"
          className="tl-btn tl-btn-ghost"
          onClick={() => {
            setItems([]);
            setPlacement({});
          }}
        >
          {pick(locale, "清空", "Clear")}
        </button>
      </div>
    </div>
  );
}

/* ---------- GIF maker ---------- */

export function GifTool({ locale }: { locale: Locale }) {
  const [mode, setMode] = useState<"images" | "video">("images");
  const [frames, setFrames] = useState<Array<HTMLImageElement>>([]);
  const [delay, setDelay] = useState(30);
  const [width, setWidth] = useState("480");
  const [result, setResult] = useState<{ url: string; blob: Blob } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [videoInfo, setVideoInfo] = useState("");

  const build = useCallback(
    async (images: Array<HTMLImageElement>, delayCs: number) => {
      if (images.length === 0) return;
      setBusy(true);
      setError("");
      // Let the busy label paint before the heavy encode.
      await new Promise((r) => setTimeout(r, 30));
      try {
        const w = Number(width);
        const first = images[0];
        const h = Math.round((w * first.naturalHeight) / first.naturalWidth);
        const gifFrames = images.map((img) => {
          const canvas = drawCover(img, w, h);
          return {
            data: canvas.getContext("2d")!.getImageData(0, 0, w, h).data,
            delayCs,
          };
        });
        const blob = encodeGif(w, h, gifFrames);
        setResult({ url: URL.createObjectURL(blob), blob });
      } catch {
        setError(
          pick(
            locale,
            "生成失败，图片可能太大了。",
            "Failed. The images may be too large.",
          ),
        );
      } finally {
        setBusy(false);
      }
    },
    [width, locale],
  );

  const fromVideo = async (file: File) => {
    setBusy(true);
    setError("");
    try {
      const url = URL.createObjectURL(file);
      const video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.src = url;
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("video"));
      });
      const duration = Math.min(video.duration, 6);
      const fps = 8;
      const count = Math.max(2, Math.floor(duration * fps));
      setVideoInfo(
        pick(
          locale,
          `截取前 ${duration.toFixed(1)} 秒，${count} 帧`,
          `First ${duration.toFixed(1)}s, ${count} frames`,
        ),
      );
      const w = Number(width);
      const h = Math.round((w * video.videoHeight) / video.videoWidth);
      const gifFrames = [];
      for (let i = 0; i < count; i++) {
        video.currentTime = (i / fps) % video.duration;
        await new Promise<void>((resolve) => {
          video.onseeked = () => resolve();
        });
        const canvas = makeCanvas(w, h);
        canvas.getContext("2d")!.drawImage(video, 0, 0, w, h);
        gifFrames.push({
          data: canvas.getContext("2d")!.getImageData(0, 0, w, h).data,
          delayCs: Math.round(100 / fps),
        });
      }
      const blob = encodeGif(w, h, gifFrames);
      setResult({ url: URL.createObjectURL(blob), blob });
      URL.revokeObjectURL(url);
    } catch {
      setError(
        pick(
          locale,
          "这个视频读不了，换 MP4 试试。",
          "Could not read that video. Try an MP4.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tl-cols">
      <div>
        <Field label={pick(locale, "来源", "Source")}>
          <Seg
            value={mode}
            onChange={setMode}
            options={[
              { value: "images", label: pick(locale, "多张图片", "Images") },
              { value: "video", label: pick(locale, "视频片段", "Video") },
            ]}
          />
        </Field>
        <Field label={pick(locale, "宽度", "Width")}>
          <Seg
            value={width}
            onChange={setWidth}
            options={[
              { value: "320", label: "320px" },
              { value: "480", label: "480px" },
              { value: "640", label: "640px" },
            ]}
          />
        </Field>
        {mode === "images" ? (
          <>
            <Field
              label={`${pick(locale, "每帧停留", "Frame delay")} ${(delay / 100).toFixed(2)}s`}
            >
              <input
                type="range"
                className="tl-range"
                min={5}
                max={200}
                step={5}
                value={delay}
                onChange={(e) => setDelay(Number(e.target.value))}
              />
            </Field>
            <ImageDrop
              locale={locale}
              multiple
              hint={pick(
                locale,
                "按顺序选 2 张以上图片",
                "Pick 2+ images in order",
              )}
              onFiles={async (files) => {
                const images = await Promise.all(files.map(fileToImage));
                setFrames(images);
                await build(images, delay);
              }}
            />
            {frames.length > 0 ? (
              <button
                type="button"
                className="tl-btn tl-btn-ghost"
                style={{ marginTop: 12 }}
                disabled={busy}
                onClick={() => void build(frames, delay)}
              >
                {pick(
                  locale,
                  "按新设置重新生成",
                  "Regenerate with new settings",
                )}
              </button>
            ) : null}
          </>
        ) : (
          <>
            <ImageDrop
              locale={locale}
              accept="video/*"
              hint={pick(
                locale,
                "选一个视频，截前 6 秒",
                "Pick a video, first 6 seconds",
              )}
              onFiles={([file]) => void fromVideo(file)}
            />
            {videoInfo ? <p className="tl-note">{videoInfo}</p> : null}
          </>
        )}
        {busy ? (
          <p className="tl-note">{pick(locale, "生成中，稍等…", "Working…")}</p>
        ) : null}
        {error ? <div className="tl-error">{error}</div> : null}
      </div>
      <div>
        {result ? (
          <>
            <img
              src={result.url}
              alt="GIF"
              className="tl-preview"
              style={{ width: "100%" }}
            />
            <div className="tl-row" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="tl-btn tl-btn-accent"
                onClick={() => downloadBlob(result.blob, "animation.gif")}
              >
                {pick(locale, "下载 GIF", "Download GIF")}
              </button>
              <span className="tl-note" style={{ marginTop: 0 }}>
                {formatBytes(result.blob.size)}
              </span>
            </div>
          </>
        ) : (
          <p className="tl-note" style={{ marginTop: 0 }}>
            {pick(locale, "GIF 会显示在这里。", "Your GIF will show up here.")}
          </p>
        )}
      </div>
    </div>
  );
}

/* ---------- Flash card ---------- */

export function FlashTool({ locale }: { locale: Locale }) {
  const [title, setTitle] = useState(pick(locale, "闪卡", "Flash"));
  const [sub, setSub] = useState("chengbuwan.com/tools");
  const [bg, setBg] = useState("#1c1917");
  const [fg, setFg] = useState("#fafaf9");
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [result, setResult] = useState<{ url: string; blob: Blob } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const previewRef = useRef<HTMLCanvasElement>(null);

  const drawFrame = useCallback(
    (ctx: CanvasRenderingContext2D, w: number, h: number, t: number) => {
      if (img) {
        ctx.drawImage(drawCover(img, w, h), 0, 0);
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        ctx.fillRect(0, 0, w, h);
      } else {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);
      }
      // Rounded frame
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(18, 18, w - 36, h - 36, 28);
      ctx.stroke();
      ctx.fillStyle = img ? "#ffffff" : fg;
      ctx.textAlign = "center";
      ctx.font = `800 ${Math.round(h * 0.17)}px ui-rounded, "PingFang SC", sans-serif`;
      ctx.textBaseline = "middle";
      ctx.fillText(title, w / 2, h / 2 - h * 0.05);
      ctx.font = `500 ${Math.round(h * 0.052)}px "PingFang SC", sans-serif`;
      ctx.globalAlpha = 0.75;
      ctx.fillText(sub, w / 2, h / 2 + h * 0.13);
      ctx.globalAlpha = 1;
      // Light sweep
      const sweepX = -w * 0.6 + t * w * 2.2;
      const grad = ctx.createLinearGradient(
        sweepX,
        0,
        sweepX + w * 0.55,
        h * 0.4,
      );
      grad.addColorStop(0, "rgba(255,255,255,0)");
      grad.addColorStop(0.5, "rgba(255,255,255,0.55)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    },
    [img, bg, fg, title, sub],
  );

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas) return;
    canvas.width = 720;
    canvas.height = 450;
    drawFrame(canvas.getContext("2d")!, 720, 450, 0.45);
  }, [drawFrame]);

  const generate = async () => {
    setBusy(true);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const w = 720;
      const h = 450;
      const count = 28;
      const frames = [];
      for (let i = 0; i < count; i++) {
        const canvas = makeCanvas(w, h);
        const ctx = canvas.getContext("2d")!;
        drawFrame(ctx, w, h, i / (count - 1));
        frames.push({
          data: ctx.getImageData(0, 0, w, h).data,
          delayCs: 6,
        });
      }
      const blob = encodeGif(w, h, frames);
      setResult({ url: URL.createObjectURL(blob), blob });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tl-cols">
      <div>
        <Field label={pick(locale, "卡面大字", "Card title")}>
          <input
            className="tl-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label={pick(locale, "小字", "Small text")}>
          <input
            className="tl-input"
            value={sub}
            onChange={(e) => setSub(e.target.value)}
          />
        </Field>
        <div className="tl-row" style={{ marginBottom: 18 }}>
          <label className="tl-label" style={{ margin: 0 }}>
            {pick(locale, "底色", "Background")}
          </label>
          <input
            type="color"
            className="tl-color-input"
            value={bg}
            onChange={(e) => setBg(e.target.value)}
          />
          <label className="tl-label" style={{ margin: 0 }}>
            {pick(locale, "字色", "Text")}
          </label>
          <input
            type="color"
            className="tl-color-input"
            value={fg}
            onChange={(e) => setFg(e.target.value)}
          />
        </div>
        <Field
          label={pick(locale, "底图（可选）", "Background image (optional)")}
        >
          <ImageDrop
            locale={locale}
            onFiles={async ([file]) => setImg(await fileToImage(file))}
          />
          {img ? (
            <button
              type="button"
              className="tl-btn tl-btn-ghost"
              style={{ marginTop: 10 }}
              onClick={() => setImg(null)}
            >
              {pick(locale, "去掉底图", "Remove image")}
            </button>
          ) : null}
        </Field>
        <button
          type="button"
          className="tl-btn tl-btn-accent"
          disabled={busy}
          onClick={() => void generate()}
        >
          {busy
            ? pick(locale, "生成中…", "Working…")
            : pick(locale, "生成流光 GIF", "Make the GIF")}
        </button>
      </div>
      <div>
        {result ? (
          <>
            <img
              src={result.url}
              alt="GIF"
              className="tl-preview"
              style={{ width: "100%" }}
            />
            <div className="tl-row" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="tl-btn tl-btn-accent"
                onClick={() => downloadBlob(result.blob, "flash-card.gif")}
              >
                {pick(locale, "下载 GIF", "Download GIF")}
              </button>
              <span className="tl-note" style={{ marginTop: 0 }}>
                {formatBytes(result.blob.size)}
              </span>
            </div>
          </>
        ) : (
          <canvas
            ref={previewRef}
            className="tl-preview"
            style={{ width: "100%" }}
          />
        )}
      </div>
    </div>
  );
}
