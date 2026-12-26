import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CopyButton,
  Field,
  fileToImage,
  ImageDrop,
  type Locale,
  pick,
  Seg,
} from "./shared";

/* ---------- Word count ---------- */

export function WordCountTool({ locale }: { locale: Locale }) {
  const [text, setText] = useState("");
  const stats = useMemo(() => {
    const chars = text.length;
    const noSpace = text.replace(/\s/g, "").length;
    const cjk = (text.match(/[一-鿿぀-ヿ가-힯]/g) ?? []).length;
    const words = (text.match(/[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)*/g) ?? [])
      .length;
    const paragraphs = text.trim()
      ? text.split(/\n\s*\n|\n/).filter((p) => p.trim()).length
      : 0;
    const lines = text ? text.split("\n").length : 0;
    const sentences = (text.match(/[。！？.!?]+/g) ?? []).length;
    const minutes = Math.max(0, Math.ceil(cjk / 400 + words / 200));
    return {
      chars,
      noSpace,
      cjk,
      words,
      paragraphs,
      lines,
      sentences,
      minutes,
    };
  }, [text]);
  const cells: Array<[number, string, string]> = [
    [stats.chars, "总字数", "Characters"],
    [stats.noSpace, "不含空格", "No spaces"],
    [stats.cjk, "中日韩字", "CJK chars"],
    [stats.words, "英文单词", "Words"],
    [stats.paragraphs, "段落", "Paragraphs"],
    [stats.lines, "行数", "Lines"],
    [stats.sentences, "句子", "Sentences"],
    [stats.minutes, "阅读分钟", "Min to read"],
  ];
  return (
    <div>
      <textarea
        className="tl-textarea"
        style={{ minHeight: 220 }}
        placeholder={pick(
          locale,
          "把文字粘进来，或者直接打…",
          "Paste or type your text…",
        )}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="tl-stat-grid" style={{ marginTop: 18 }}>
        {cells.map(([value, zh, en]) => (
          <div className="tl-stat" key={en}>
            <b>{value.toLocaleString()}</b>
            <span>{pick(locale, zh, en)}</span>
          </div>
        ))}
      </div>
      <div className="tl-row" style={{ marginTop: 16 }}>
        <CopyButton text={text} locale={locale} />
        <button
          type="button"
          className="tl-btn tl-btn-ghost"
          onClick={() => setText("")}
        >
          {pick(locale, "清空", "Clear")}
        </button>
      </div>
    </div>
  );
}

/* ---------- JSON ---------- */

export function JsonTool({ locale }: { locale: Locale }) {
  const [input, setInput] = useState('{"name":"chengbuwan","tools":[1,2,3]}');
  const [indent, setIndent] = useState("2");
  const result = useMemo(() => {
    if (!input.trim()) return { ok: true as const, out: "" };
    try {
      const value = JSON.parse(input);
      return {
        ok: true as const,
        out: JSON.stringify(value, null, Number(indent)),
        min: JSON.stringify(value),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const posMatch = message.match(/position (\d+)/i);
      let where = "";
      if (posMatch) {
        const pos = Number(posMatch[1]);
        const before = input.slice(0, pos);
        const line = before.split("\n").length;
        const col = pos - before.lastIndexOf("\n");
        where = pick(
          locale,
          `第 ${line} 行第 ${col} 列附近：…${input.slice(Math.max(0, pos - 18), pos + 18)}…`,
          `Near line ${line}, column ${col}: …${input.slice(Math.max(0, pos - 18), pos + 18)}…`,
        );
      }
      return { ok: false as const, message, where };
    }
  }, [input, indent, locale]);
  return (
    <div className="tl-cols">
      <div>
        <Field label={pick(locale, "输入 JSON", "Input JSON")}>
          <textarea
            className="tl-textarea tl-mono"
            style={{ minHeight: 300 }}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            spellCheck={false}
          />
        </Field>
        <Field label={pick(locale, "缩进", "Indent")}>
          <Seg
            value={indent}
            onChange={setIndent}
            options={[
              { value: "2", label: "2" },
              { value: "4", label: "4" },
              { value: "0", label: pick(locale, "压缩", "Minify") },
            ]}
          />
        </Field>
      </div>
      <div>
        <Field label={pick(locale, "结果", "Result")}>
          {result.ok ? (
            <textarea
              className="tl-textarea tl-mono"
              style={{ minHeight: 300 }}
              value={result.out}
              readOnly
              spellCheck={false}
            />
          ) : (
            <div className="tl-error" style={{ marginTop: 0 }}>
              {pick(locale, "JSON 有误：", "Invalid JSON: ")}
              {result.message}
              {result.where ? (
                <>
                  <br />
                  {result.where}
                </>
              ) : null}
            </div>
          )}
        </Field>
        {result.ok && result.out ? (
          <div className="tl-row">
            <CopyButton text={result.out} locale={locale} />
            <span className="tl-note" style={{ marginTop: 0 }}>
              {pick(locale, "校验通过", "Valid JSON")} · {result.out.length}{" "}
              {pick(locale, "字符", "chars")}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ---------- Password & UUID ---------- */

function randomPassword(length: number, sets: Array<string>): string {
  const pool = sets.join("");
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => pool[b % pool.length]);
  // Guarantee at least one char from each selected set.
  sets.forEach((set, i) => {
    const pickBytes = new Uint32Array(2);
    crypto.getRandomValues(pickBytes);
    chars[pickBytes[0] % length] = set[pickBytes[1] % set.length];
    void i;
  });
  return chars.join("");
}

export function PasswordTool({ locale }: { locale: Locale }) {
  const [length, setLength] = useState(16);
  const [opts, setOpts] = useState({
    lower: true,
    upper: true,
    digit: true,
    symbol: true,
  });
  const [passwords, setPasswords] = useState<Array<string>>([]);
  const [uuids, setUuids] = useState<Array<string>>([]);

  const generate = useCallback(() => {
    const sets: Array<string> = [];
    if (opts.lower) sets.push("abcdefghjkmnpqrstuvwxyz");
    if (opts.upper) sets.push("ABCDEFGHJKMNPQRSTUVWXYZ");
    if (opts.digit) sets.push("23456789");
    if (opts.symbol) sets.push("!@#$%^&*()-_=+[]{}<>?");
    if (sets.length === 0) sets.push("abcdefghjkmnpqrstuvwxyz");
    setPasswords(Array.from({ length: 5 }, () => randomPassword(length, sets)));
    setUuids(Array.from({ length: 5 }, () => crypto.randomUUID()));
  }, [length, opts]);

  useEffect(generate, [generate]);

  const toggle = (key: keyof typeof opts, zh: string, en: string) => (
    <button
      type="button"
      className="tl-btn tl-btn-ghost"
      data-on={opts[key]}
      style={
        opts[key]
          ? { background: "var(--tl-ink)", color: "var(--tl-surface)" }
          : undefined
      }
      onClick={() => setOpts((o) => ({ ...o, [key]: !o[key] }))}
    >
      {pick(locale, zh, en)}
    </button>
  );

  const list = (items: Array<string>) => (
    <div className="tl-file-list">
      {items.map((item) => (
        <div className="tl-file-row" key={item}>
          <span className="tl-grow tl-mono" style={{ fontSize: 15 }}>
            {item}
          </span>
          <CopyButton text={item} locale={locale} />
        </div>
      ))}
    </div>
  );

  return (
    <div className="tl-cols">
      <div>
        <Field label={`${pick(locale, "密码长度", "Length")} ${length}`}>
          <input
            type="range"
            className="tl-range"
            min={6}
            max={64}
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
          />
        </Field>
        <Field label={pick(locale, "包含", "Include")}>
          <div className="tl-row">
            {toggle("lower", "小写", "a-z")}
            {toggle("upper", "大写", "A-Z")}
            {toggle("digit", "数字", "0-9")}
            {toggle("symbol", "符号", "Symbols")}
          </div>
        </Field>
        <button
          type="button"
          className="tl-btn tl-btn-accent"
          onClick={generate}
        >
          {pick(locale, "换一批", "Regenerate")}
        </button>
        <p className="tl-note">
          {pick(
            locale,
            "用浏览器加密随机生成，不经过网络。易混字符（0/O、1/l）已去掉。",
            "Generated with the browser's crypto RNG. Look-alike characters (0/O, 1/l) are excluded.",
          )}
        </p>
      </div>
      <div>
        <span className="tl-label">
          {pick(locale, "随机密码", "Passwords")}
        </span>
        {list(passwords)}
        <span className="tl-label" style={{ marginTop: 22 }}>
          UUID v4
        </span>
        {list(uuids)}
      </div>
    </div>
  );
}

/* ---------- Timestamp ---------- */

export function TimestampTool({ locale }: { locale: Locale }) {
  const [now, setNow] = useState(() => Date.now());
  const [input, setInput] = useState("");
  const [dateInput, setDateInput] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const parsed = useMemo(() => {
    const raw = input.trim();
    if (!raw) return null;
    const num = Number(raw);
    if (!Number.isFinite(num)) return { error: true as const };
    const ms = raw.replace("-", "").length <= 10 ? num * 1000 : num;
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return { error: true as const };
    return { error: false as const, date, ms };
  }, [input]);

  const fromDate = useMemo(() => {
    if (!dateInput) return null;
    const date = new Date(dateInput);
    if (Number.isNaN(date.getTime())) return null;
    return date;
  }, [dateInput]);

  const fmt = (d: Date) =>
    d.toLocaleString(locale === "en" ? "en-GB" : "zh-CN", {
      hour12: false,
    });

  return (
    <div>
      <div className="tl-stat-grid" style={{ marginBottom: 24 }}>
        <div className="tl-stat">
          <b>{Math.floor(now / 1000)}</b>
          <span>{pick(locale, "当前秒级时间戳", "Now, seconds")}</span>
        </div>
        <div className="tl-stat">
          <b>{now}</b>
          <span>{pick(locale, "当前毫秒级", "Now, milliseconds")}</span>
        </div>
        <div className="tl-stat">
          <b style={{ fontSize: 18, paddingTop: 6 }}>{fmt(new Date(now))}</b>
          <span>{pick(locale, "本地时间", "Local time")}</span>
        </div>
      </div>
      <div className="tl-cols">
        <div>
          <Field
            label={pick(
              locale,
              "时间戳 → 日期（秒或毫秒都行）",
              "Timestamp → date (s or ms)",
            )}
          >
            <input
              className="tl-input tl-mono"
              placeholder="1798252800"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              inputMode="numeric"
            />
          </Field>
          {parsed?.error ? (
            <div className="tl-error">
              {pick(locale, "这不是有效的时间戳。", "Not a valid timestamp.")}
            </div>
          ) : parsed ? (
            <div className="tl-file-list">
              {[
                [pick(locale, "本地时间", "Local"), fmt(parsed.date)],
                ["UTC", parsed.date.toUTCString()],
                ["ISO 8601", parsed.date.toISOString()],
              ].map(([k, v]) => (
                <div className="tl-file-row" key={k}>
                  <span className="tl-grow">
                    <small style={{ color: "var(--tl-muted)" }}>{k}</small>
                    <br />
                    <span className="tl-mono">{v}</span>
                  </span>
                  <CopyButton text={v} locale={locale} />
                </div>
              ))}
            </div>
          ) : null}
        </div>
        <div>
          <Field label={pick(locale, "日期 → 时间戳", "Date → timestamp")}>
            <input
              type="datetime-local"
              className="tl-input"
              value={dateInput}
              onChange={(e) => setDateInput(e.target.value)}
            />
          </Field>
          {fromDate ? (
            <div className="tl-file-list">
              {[
                [
                  pick(locale, "秒", "Seconds"),
                  String(Math.floor(fromDate.getTime() / 1000)),
                ],
                [
                  pick(locale, "毫秒", "Milliseconds"),
                  String(fromDate.getTime()),
                ],
              ].map(([k, v]) => (
                <div className="tl-file-row" key={k}>
                  <span className="tl-grow">
                    <small style={{ color: "var(--tl-muted)" }}>{k}</small>
                    <br />
                    <span className="tl-mono">{v}</span>
                  </span>
                  <CopyButton text={v} locale={locale} />
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/* ---------- Color ---------- */

function hexToRgb(hex: string): [number, number, number] | null {
  const m = hex.trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(m)) {
    return [
      parseInt(m[0] + m[0], 16),
      parseInt(m[1] + m[1], 16),
      parseInt(m[2] + m[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(m)) {
    return [
      parseInt(m.slice(0, 2), 16),
      parseInt(m.slice(2, 4), 16),
      parseInt(m.slice(4, 6), 16),
    ];
  }
  return null;
}
const toHex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, Math.round(l * 100)];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return [Math.round(h), Math.round(s * 100), Math.round(l * 100)];
}
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  s /= 100;
  l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const seg = Math.floor(h / 60) % 6;
  const table: Array<[number, number, number]> = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ];
  const [r, g, b] = table[seg];
  return [
    Math.round((r + m) * 255),
    Math.round((g + m) * 255),
    Math.round((b + m) * 255),
  ];
}

export function ColorTool({ locale }: { locale: Locale }) {
  const [rgb, setRgb] = useState<[number, number, number]>([255, 90, 42]);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [src, setSrc] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hex = toHex(...rgb);
  const hsl = rgbToHsl(...rgb);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img) return;
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    canvas.getContext("2d")!.drawImage(img, 0, 0);
  }, [img]);

  const rows: Array<[string, string]> = [
    ["HEX", hex.toUpperCase()],
    ["RGB", `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`],
    ["HSL", `hsl(${hsl[0]}, ${hsl[1]}%, ${hsl[2]}%)`],
  ];

  return (
    <div className="tl-cols">
      <div>
        <div className="tl-swatch" style={{ background: hex }} />
        <div className="tl-file-list">
          {rows.map(([k, v]) => (
            <div className="tl-file-row" key={k}>
              <span className="tl-grow">
                <small style={{ color: "var(--tl-muted)" }}>{k}</small>
                <br />
                <span className="tl-mono">{v}</span>
              </span>
              <CopyButton text={v} locale={locale} />
            </div>
          ))}
        </div>
        <div style={{ marginTop: 18 }}>
          <Field label="HEX">
            <input
              className="tl-input tl-mono"
              value={hex}
              onChange={(e) => {
                const parsed = hexToRgb(e.target.value);
                if (parsed) setRgb(parsed);
              }}
            />
          </Field>
          {(["R", "G", "B"] as const).map((label, i) => (
            <Field key={label} label={`${label} ${rgb[i]}`}>
              <input
                type="range"
                className="tl-range"
                min={0}
                max={255}
                value={rgb[i]}
                onChange={(e) => {
                  const next = [...rgb] as [number, number, number];
                  next[i] = Number(e.target.value);
                  setRgb(next);
                }}
              />
            </Field>
          ))}
          <Field label={`H ${hsl[0]}°`}>
            <input
              type="range"
              className="tl-range"
              min={0}
              max={360}
              value={hsl[0]}
              onChange={(e) =>
                setRgb(hslToRgb(Number(e.target.value), hsl[1], hsl[2]))
              }
            />
          </Field>
          <div className="tl-row">
            <input
              type="color"
              className="tl-color-input"
              value={hex}
              onChange={(e) => {
                const parsed = hexToRgb(e.target.value);
                if (parsed) setRgb(parsed);
              }}
              aria-label={pick(locale, "系统取色器", "System color picker")}
            />
            <span className="tl-note" style={{ marginTop: 0 }}>
              {pick(
                locale,
                "点色块用系统取色器",
                "Tap the swatch for the system picker",
              )}
            </span>
          </div>
        </div>
      </div>
      <div>
        <span className="tl-label">
          {pick(locale, "从图片取色", "Pick from an image")}
        </span>
        {img ? (
          <>
            <canvas
              ref={canvasRef}
              className="tl-preview"
              style={{ width: "100%", cursor: "crosshair" }}
              onClick={(e) => {
                const canvas = canvasRef.current;
                if (!canvas) return;
                const rect = canvas.getBoundingClientRect();
                const x = Math.floor(
                  ((e.clientX - rect.left) / rect.width) * canvas.width,
                );
                const y = Math.floor(
                  ((e.clientY - rect.top) / rect.height) * canvas.height,
                );
                const data = canvas
                  .getContext("2d")!
                  .getImageData(x, y, 1, 1).data;
                setRgb([data[0], data[1], data[2]]);
              }}
            />
            <p className="tl-note">
              {pick(
                locale,
                "点图片任意位置取色。",
                "Tap anywhere on the image to pick.",
              )}
            </p>
            <button
              type="button"
              className="tl-btn tl-btn-ghost"
              onClick={() => setImg(null)}
            >
              {pick(locale, "换一张", "Another image")}
            </button>
            <img src={src} alt="" hidden />
          </>
        ) : (
          <ImageDrop
            locale={locale}
            onFiles={async ([file]) => {
              setSrc(URL.createObjectURL(file));
              setImg(await fileToImage(file));
            }}
          />
        )}
      </div>
    </div>
  );
}
