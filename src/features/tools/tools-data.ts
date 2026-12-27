/**
 * Tool registry for /tools. The list page, each tool page and the
 * sitemap all read from this list. Every tool runs in the browser;
 * nothing is uploaded (the Bilibili cover lookup only asks Bilibili's
 * public API for the cover URL of the link the user pasted).
 */
export interface ToolEntry {
  slug: string;
  /** Pastel chip tone, shared with the portal explore cards. */
  tone: "peach" | "apricot" | "lilac" | "pink" | "sky" | "mint";
  zh: { name: string; line: string };
  en: { name: string; line: string };
}

export const TOOLS: Array<ToolEntry> = [
  {
    slug: "cover",
    tone: "peach",
    zh: { name: "封面生成器", line: "大标题加配色，导出 16:9 封面图。" },
    en: {
      name: "Cover Maker",
      line: "Big title, your colors, 16:9 cover out.",
    },
  },
  {
    slug: "bilibili-cover",
    tone: "sky",
    zh: { name: "B站封面提取", line: "贴视频链接，拿原封面图。" },
    en: {
      name: "Bilibili Cover",
      line: "Paste a video link, get its cover image.",
    },
  },
  {
    slug: "tier-list",
    tone: "apricot",
    zh: { name: "从夯到拉分级图", line: "把条目拖进分级，导出一张图。" },
    en: {
      name: "Tier List",
      line: "Rank items from best to worst, export as image.",
    },
  },
  {
    slug: "gif",
    tone: "pink",
    zh: { name: "GIF 动图制作", line: "图片或视频片段转 GIF。" },
    en: { name: "GIF Maker", line: "Turn images or a video clip into a GIF." },
  },
  {
    slug: "word-count",
    tone: "mint",
    zh: { name: "字数统计", line: "字数、段落、阅读时长，边打边算。" },
    en: {
      name: "Word Counter",
      line: "Characters, paragraphs, reading time, live.",
    },
  },
  {
    slug: "image-crop",
    tone: "lilac",
    zh: { name: "图片裁切", line: "拖框裁切，常用比例一键套。" },
    en: { name: "Image Crop", line: "Drag to crop, common ratios built in." },
  },
  {
    slug: "image-compress",
    tone: "peach",
    zh: { name: "图片压缩", line: "批量压体积，本地处理不上传。" },
    en: {
      name: "Image Compress",
      line: "Shrink images in batch, all on your device.",
    },
  },
  {
    slug: "watermark",
    tone: "sky",
    zh: { name: "图片加水印", line: "文字水印，位置透明度自己调。" },
    en: {
      name: "Watermark",
      line: "Text watermark with position and opacity control.",
    },
  },
  {
    slug: "grid-split",
    tone: "apricot",
    zh: { name: "九宫格切图", line: "一张图切九份，朋友圈拼图用。" },
    en: { name: "Grid Split", line: "Cut one image into a 3x3 grid." },
  },
  {
    slug: "qr",
    tone: "mint",
    zh: { name: "二维码生成与识别", line: "文字变二维码，图片也能扫出来。" },
    en: {
      name: "QR Code",
      line: "Make a QR code, or read one from an image.",
    },
  },
  {
    slug: "color",
    tone: "pink",
    zh: { name: "取色器与颜色转换", line: "图片取色，HEX/RGB/HSL 互转。" },
    en: {
      name: "Color Picker",
      line: "Pick from an image, convert HEX/RGB/HSL.",
    },
  },
  {
    slug: "json",
    tone: "lilac",
    zh: { name: "JSON 格式化与校验", line: "格式化、压缩、报错指到行。" },
    en: {
      name: "JSON Formatter",
      line: "Format, minify, and pinpoint syntax errors.",
    },
  },
  {
    slug: "password",
    tone: "peach",
    zh: { name: "随机密码与 UUID", line: "强密码和 UUID，本地生成。" },
    en: {
      name: "Password & UUID",
      line: "Strong passwords and UUIDs, generated locally.",
    },
  },
  {
    slug: "timestamp",
    tone: "sky",
    zh: { name: "时间戳转换", line: "Unix 时间戳和日期互转。" },
    en: {
      name: "Timestamp",
      line: "Convert between Unix timestamps and dates.",
    },
  },
  {
    slug: "image-convert",
    tone: "mint",
    zh: { name: "图片格式转换", line: "PNG/JPG/WebP 互转，批量也行。" },
    en: {
      name: "Image Convert",
      line: "PNG/JPG/WebP conversion, batch supported.",
    },
  },
  {
    slug: "latency-locate",
    tone: "sky",
    zh: { name: "延迟三角定位", line: "量全球节点延迟，猜你大概在哪。" },
    en: {
      name: "Latency Triangulation",
      line: "Ping the planet, guess where you are.",
    },
  },
  {
    slug: "flash-card",
    tone: "apricot",
    zh: { name: "闪卡", line: "流光扫过卡面，导出 GIF。" },
    en: {
      name: "Flash Card",
      line: "A light sweep across your card, exported as GIF.",
    },
  },
];

export function toolBySlug(slug: string): ToolEntry | undefined {
  return TOOLS.find((tool) => tool.slug === slug);
}

export function toolText(tool: ToolEntry, locale: string) {
  return locale === "en" ? tool.en : tool.zh;
}

const ZH = {
  eyebrow: "Tools",
  headline: "实用工具。点开就用。",
  lede: "17 个小工具，全部在浏览器本地处理，图片不上传。",
  back: "全部工具",
  local: "本地处理，不上传",
  notFound: "这个工具不存在。",
  footNote: "关掉页面，数据就没了。没有账号，没有记录。",
};

const EN = {
  eyebrow: "Tools",
  headline: "Handy tools. Tap and go.",
  lede: "17 small tools, all processed locally in your browser. Nothing is uploaded.",
  back: "All tools",
  local: "Local only, no upload",
  notFound: "This tool does not exist.",
  footNote: "Close the page and the data is gone. No account, no tracking.",
};

export function toolsCopy(locale: string) {
  return locale === "en" ? EN : ZH;
}
