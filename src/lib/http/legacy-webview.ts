/**
 * Old Android WebViews (Android 8.1 ships a Chrome 60-something kernel when
 * the WebView never updated) cannot read the modern stylesheet: Tailwind v4
 * output uses `@layer` (Chrome 99+) and oklch/color-mix (111+), so whole
 * layers are dropped and pages render unstyled; the modern JS bundle does
 * not run either. For those kernels the server injects a small plain-CSS
 * fallback (no layers, no custom properties, no flex gap) so public pages
 * stay readable, and sign-in goes to `/legacy-login`, a no-JS form page.
 * Modern browsers never see any of this.
 */
export function isLegacyWebView(userAgent: string | null): boolean {
  if (!userAgent) return false;
  const chrome = /(?:Chrome|Chromium|CriOS)\/(\d+)/.exec(userAgent);
  if (chrome) return Number(chrome[1]) < 99;
  const firefox = /Firefox\/(\d+)/.exec(userAgent);
  if (firefox) return Number(firefox[1]) < 97;
  return false;
}

// Plain CSS only: everything here parses in a Chrome 60 kernel. It does not
// try to reproduce the theme, only to keep text readable and links tappable
// when the real stylesheet was dropped wholesale.
const LEGACY_STYLE = [
  "body{margin:0;padding:0;background:#f7f7f5;color:#1c1e21;font:16px/1.7 -apple-system,'PingFang SC','Microsoft YaHei',sans-serif}",
  "main,article,section,header,footer,nav{display:block;max-width:760px;margin:0 auto;padding:12px 16px}",
  "img,video{max-width:100%;height:auto}",
  "a{color:#0b5cad;text-decoration:none}",
  "h1{font-size:26px;line-height:1.35}h2{font-size:21px;line-height:1.4}h3{font-size:18px}",
  "p{margin:10px 0}ul,ol{padding-left:22px}li{margin:6px 0}",
  "pre{overflow-x:auto;background:#ececea;padding:10px;font-size:13px}",
  "code{font-size:14px}table{display:block;overflow-x:auto;border-collapse:collapse}",
  "td,th{border:1px solid #ccc;padding:6px 8px}",
  "input,button,select,textarea{font-size:16px;padding:9px 12px}",
  "canvas{display:none}",
].join("");

/**
 * Adds the fallback style to an HTML page and points sign-in links at the
 * no-JS page. Only called for legacy kernels, whose responses bypass the
 * edge cache, so modern visitors never receive this copy.
 */
export function applyLegacyWebViewHtml(html: string): string {
  const styled = html.includes("</head>")
    ? html.replace("</head>", `<style>${LEGACY_STYLE}</style></head>`)
    : html;
  return styled
    .replace(/href="\/login(?=["?#])/g, 'href="/legacy-login')
    .replace(/href='\/login(?=['?#])/g, "href='/legacy-login");
}
