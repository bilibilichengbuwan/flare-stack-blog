import jsQR from "jsqr";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import {
  canvasToBlob,
  CopyButton,
  downloadBlob,
  Field,
  fileToImage,
  ImageDrop,
  type Locale,
  makeCanvas,
  pick,
} from "./shared";

/* ---------- QR ---------- */

export function QrTool({ locale }: { locale: Locale }) {
  const [text, setText] = useState("https://www.chengbuwan.com");
  const [fg, setFg] = useState("#0a0a0a");
  const [bg, setBg] = useState("#ffffff");
  const [size, setSize] = useState(512);
  const [dataUrl, setDataUrl] = useState("");
  const [error, setError] = useState("");
  const [decoded, setDecoded] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!text) {
      setDataUrl("");
      return;
    }
    QRCode.toDataURL(text, {
      width: size,
      margin: 2,
      color: { dark: fg, light: bg },
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (!cancelled) {
          setDataUrl(url);
          setError("");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(
            pick(
              locale,
              "内容太长，二维码装不下。",
              "Too much content for one QR code.",
            ),
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [text, fg, bg, size, locale]);

  return (
    <div className="tl-cols">
      <div>
        <span className="tl-label">{pick(locale, "生成", "Generate")}</span>
        <Field label={pick(locale, "内容", "Content")}>
          <textarea
            className="tl-textarea"
            style={{ minHeight: 96 }}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={pick(
              locale,
              "链接、文字、Wi-Fi 信息…",
              "Link, text, Wi-Fi details…",
            )}
          />
        </Field>
        <div className="tl-row">
          <label className="tl-label" style={{ margin: 0 }}>
            {pick(locale, "前景", "Foreground")}
          </label>
          <input
            type="color"
            className="tl-color-input"
            value={fg}
            onChange={(e) => setFg(e.target.value)}
          />
          <label className="tl-label" style={{ margin: 0 }}>
            {pick(locale, "背景", "Background")}
          </label>
          <input
            type="color"
            className="tl-color-input"
            value={bg}
            onChange={(e) => setBg(e.target.value)}
          />
        </div>
        <Field label={`${pick(locale, "尺寸", "Size")} ${size}px`}>
          <input
            type="range"
            className="tl-range"
            min={256}
            max={1024}
            step={64}
            value={size}
            onChange={(e) => setSize(Number(e.target.value))}
          />
        </Field>
        {error ? <div className="tl-error">{error}</div> : null}
        {dataUrl ? (
          <div style={{ textAlign: "center" }}>
            <img
              src={dataUrl}
              alt="QR"
              className="tl-preview"
              style={{ width: 240, margin: "0 auto" }}
            />
            <button
              type="button"
              className="tl-btn tl-btn-accent"
              style={{ marginTop: 14 }}
              onClick={async () => {
                const canvas = makeCanvas(size, size);
                const img = await fileToImage(
                  await (
                    await fetch(dataUrl)
                  )
                    .blob()
                    .then(
                      (b) => new File([b], "qr.png", { type: "image/png" }),
                    ),
                );
                canvas.getContext("2d")!.drawImage(img, 0, 0, size, size);
                downloadBlob(await canvasToBlob(canvas), "qrcode.png");
              }}
            >
              {pick(locale, "下载 PNG", "Download PNG")}
            </button>
          </div>
        ) : null}
      </div>
      <div>
        <span className="tl-label">{pick(locale, "识别", "Decode")}</span>
        <ImageDrop
          locale={locale}
          hint={pick(
            locale,
            "选一张带二维码的图片",
            "Pick an image containing a QR code",
          )}
          onFiles={async ([file]) => {
            const img = await fileToImage(file);
            const scale = Math.min(
              1,
              1200 / Math.max(img.naturalWidth, img.naturalHeight),
            );
            const canvas = makeCanvas(
              img.naturalWidth * scale,
              img.naturalHeight * scale,
            );
            const ctx = canvas.getContext("2d")!;
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const imageData = ctx.getImageData(
              0,
              0,
              canvas.width,
              canvas.height,
            );
            const found = jsQR(imageData.data, canvas.width, canvas.height);
            setDecoded(found ? found.data : "");
          }}
        />
        {decoded !== null ? (
          decoded ? (
            <div style={{ marginTop: 16 }}>
              <textarea
                className="tl-textarea"
                style={{ minHeight: 96 }}
                value={decoded}
                readOnly
              />
              <div className="tl-row" style={{ marginTop: 10 }}>
                <CopyButton text={decoded} locale={locale} />
                {/^https?:\/\//.test(decoded) ? (
                  <a
                    className="tl-btn tl-btn-ghost"
                    href={decoded}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {pick(locale, "打开链接", "Open link")}
                  </a>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="tl-error">
              {pick(
                locale,
                "没认出二维码。换一张更清楚、二维码占画面大一点的图试试。",
                "No QR code found. Try a clearer image where the code is bigger.",
              )}
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}
