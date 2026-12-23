import { serverEnv } from "@/lib/env/server.env";
import { handleAuthRequest } from "@/lib/http/handle-auth-request";

/**
 * Sign-in for old WebView kernels (Android 8.1 / Chrome 60-something) that
 * cannot run the modern bundle or the Turnstile widget: a plain HTML form,
 * no JavaScript, inline old-kernel CSS. The email code flow is the same one
 * `/login` uses, reached through `handleAuthRequest`, so the per-IP and
 * per-email rate limits still apply; the image captcha stands in for
 * Turnstile as the human check on sending a code. Its token is HMAC-signed
 * with the auth secret and expires in ten minutes.
 */

const CAPTCHA_TTL_MS = 10 * 60 * 1000;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Only same-site paths survive; anything else lands on the home page. */
export function safeLegacyRedirect(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  if (value.startsWith("/legacy-login") || value.startsWith("/login")) {
    return "/";
  }
  return value;
}

async function hmac(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload),
  );
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

interface Captcha {
  image: string;
  token: string;
}

// Seven-segment strokes per digit, drawn as jittered polylines so the code
// is an image, not text a script can read off the page.
const SEGMENTS: Record<string, string[]> = {
  "0": ["a", "b", "c", "d", "e", "f"],
  "1": ["b", "c"],
  "2": ["a", "b", "g", "e", "d"],
  "3": ["a", "b", "g", "c", "d"],
  "4": ["f", "g", "b", "c"],
  "5": ["a", "f", "g", "c", "d"],
  "6": ["a", "f", "g", "e", "c", "d"],
  "7": ["a", "b", "c"],
  "8": ["a", "b", "c", "d", "e", "f", "g"],
  "9": ["a", "b", "c", "d", "f", "g"],
};
const SEGMENT_POINTS: Record<string, [number, number, number, number]> = {
  a: [2, 2, 18, 2],
  b: [18, 2, 18, 20],
  c: [18, 20, 18, 38],
  d: [2, 38, 18, 38],
  e: [2, 20, 2, 38],
  f: [2, 2, 2, 20],
  g: [2, 20, 18, 20],
};

function captchaImage(code: string): string {
  const jitter = () => (Math.random() * 4 - 2).toFixed(1);
  let shapes = "";
  for (let i = 0; i < code.length; i++) {
    const digit = code[i] ?? "0";
    const x = 8 + i * 34;
    const rotate = (Math.random() * 16 - 8).toFixed(1);
    let strokes = "";
    for (const seg of SEGMENTS[digit] ?? []) {
      const [x1, y1, x2, y2] = SEGMENT_POINTS[seg] ?? [0, 0, 0, 0];
      strokes += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
    }
    shapes += `<g transform="translate(${x} 6) rotate(${rotate} 10 20)" stroke="#1c1e21" stroke-width="3.4" stroke-linecap="round">${strokes}</g>`;
  }
  for (let i = 0; i < 5; i++) {
    shapes += `<line x1="${jitter()}" y1="${Math.random() * 52}" x2="${140 + Number(jitter())}" y2="${Math.random() * 52}" stroke="#b9b9b2" stroke-width="1.2"/>`;
  }
  return `<svg width="148" height="52" viewBox="0 0 148 52" role="img" aria-label="验证码图片" style="background:#f0f0ec;border:1px solid #c9c9c4;border-radius:8px;vertical-align:middle">${shapes}</svg>`;
}

async function createCaptcha(secret: string): Promise<Captcha> {
  const code = Array.from({ length: 4 }, () =>
    String(Math.floor(Math.random() * 10)),
  ).join("");
  const expires = Date.now() + CAPTCHA_TTL_MS;
  const nonce = Math.random().toString(36).slice(2, 10);
  const signature = await hmac(secret, `${expires}.${nonce}.${code}`);
  return {
    image: captchaImage(code),
    token: `${expires}.${nonce}.${signature}`,
  };
}

async function verifyCaptcha(
  secret: string,
  token: string,
  answer: string,
): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [expires, nonce, signature] = parts;
  if (!expires || !nonce || !signature) return false;
  if (Number(expires) < Date.now()) return false;
  const code = answer.trim();
  if (!/^\d{4}$/.test(code)) return false;
  const expected = await hmac(secret, `${expires}.${nonce}.${code}`);
  return expected === signature;
}

const PAGE_STYLE = [
  "body{margin:0;padding:24px 16px;background:#f7f7f5;color:#1c1e21;font:16px/1.6 -apple-system,'PingFang SC','Microsoft YaHei',sans-serif}",
  "main{max-width:400px;margin:40px auto;background:#fff;border:1px solid #e2e2de;border-radius:12px;padding:28px 24px}",
  "h1{font-size:22px;margin:0 0 8px}p{color:#555;margin:8px 0 16px}",
  "label{display:block;margin:14px 0 6px;font-size:14px;color:#444}",
  "input{width:100%;box-sizing:border-box;font-size:16px;padding:11px 12px;border:1px solid #c9c9c4;border-radius:8px}",
  "button{width:100%;margin-top:18px;font-size:16px;padding:12px;border:0;border-radius:8px;background:#1c1e21;color:#fff}",
  "button.plain{background:#fff;color:#0b5cad;border:1px solid #c9c9c4}",
  ".error{background:#fdecec;color:#8c1d1d;border-radius:8px;padding:10px 12px;margin:0 0 12px}",
  ".note{font-size:13px;color:#777;margin-top:16px}a{color:#0b5cad}",
].join("");

function page(body: string): Response {
  return new Response(
    `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<meta name="robots" content="noindex"><title>登录</title>` +
      `<style>${PAGE_STYLE}</style></head><body><main>${body}</main></body></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
}

function errorBlock(message: string | null): string {
  return message ? `<p class="error">${escapeHtml(message)}</p>` : "";
}

async function emailStep(options: {
  secret: string;
  redirectTo: string;
  email?: string;
  error?: string | null;
}): Promise<Response> {
  const captcha = await createCaptcha(options.secret);
  return page(
    `<h1>登录</h1><p>旧版浏览器专用登录页。输入邮箱，我们发一个 6 位验证码给你。</p>` +
      errorBlock(options.error ?? null) +
      `<form method="post" action="/legacy-login">` +
      `<input type="hidden" name="step" value="send">` +
      `<input type="hidden" name="redirectTo" value="${escapeHtml(options.redirectTo)}">` +
      `<input type="hidden" name="captchaToken" value="${escapeHtml(captcha.token)}">` +
      `<label for="email">邮箱</label>` +
      `<input id="email" name="email" type="email" required autocomplete="email" value="${escapeHtml(options.email ?? "")}">` +
      `<label for="captcha">输入图片里的 4 位数字</label>` +
      captcha.image +
      `<input id="captcha" name="captcha" type="number" required inputmode="numeric">` +
      `<button type="submit">发送验证码</button></form>` +
      `<p class="note">继续即代表同意<a href="/terms">服务条款</a>与<a href="/privacy">隐私政策</a>。</p>`,
  );
}

async function codeStep(options: {
  secret: string;
  redirectTo: string;
  email: string;
  error?: string | null;
  notice?: string | null;
}): Promise<Response> {
  const captcha = await createCaptcha(options.secret);
  return page(
    `<h1>输入验证码</h1><p>验证码已发到 ${escapeHtml(options.email)}，10 分钟内有效。</p>` +
      errorBlock(options.error ?? null) +
      (options.notice ? `<p>${escapeHtml(options.notice)}</p>` : "") +
      `<form method="post" action="/legacy-login">` +
      `<input type="hidden" name="step" value="verify">` +
      `<input type="hidden" name="redirectTo" value="${escapeHtml(options.redirectTo)}">` +
      `<input type="hidden" name="email" value="${escapeHtml(options.email)}">` +
      `<label for="code">6 位验证码</label>` +
      `<input id="code" name="code" type="text" required inputmode="numeric" autocomplete="one-time-code" maxlength="6">` +
      `<button type="submit">登录</button></form>` +
      `<form method="post" action="/legacy-login">` +
      `<input type="hidden" name="step" value="send">` +
      `<input type="hidden" name="redirectTo" value="${escapeHtml(options.redirectTo)}">` +
      `<input type="hidden" name="email" value="${escapeHtml(options.email)}">` +
      `<input type="hidden" name="captchaToken" value="${escapeHtml(captcha.token)}">` +
      `<label for="captcha2">没收到？输入图片里的 4 位数字</label>` +
      captcha.image +
      `<input id="captcha2" name="captcha" type="number" inputmode="numeric">` +
      `<button class="plain" type="submit">重新发送</button></form>` +
      `<p class="note"><a href="/legacy-login">换个邮箱</a></p>`,
  );
}

/** Forwards one step to the real auth endpoint, keeping the visitor's IP. */
async function callAuth(
  request: Request,
  env: Env,
  path: string,
  body: Record<string, string>,
  legacyCaptchaVerified: boolean,
): Promise<Response> {
  const url = new URL(path, request.url);
  const headers = new Headers({
    "Content-Type": "application/json",
    Origin: url.origin,
  });
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) headers.set("cf-connecting-ip", ip);
  const cookie = request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  const userAgent = request.headers.get("user-agent");
  if (userAgent) headers.set("user-agent", userAgent);
  return handleAuthRequest(
    new Request(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    env,
    { legacyCaptchaVerified },
  );
}

function sameOriginPost(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

export async function handleLegacyLogin(
  request: Request,
  env: Env,
): Promise<Response> {
  const secret = serverEnv(env).BETTER_AUTH_SECRET;
  const url = new URL(request.url);

  if (request.method === "GET" || request.method === "HEAD") {
    return emailStep({
      secret,
      redirectTo: safeLegacyRedirect(url.searchParams.get("redirectTo")),
    });
  }
  if (request.method !== "POST" || !sameOriginPost(request)) {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const form = await request.formData();
  const field = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  const redirectTo = safeLegacyRedirect(field("redirectTo"));
  const email = field("email").trim();
  const step = field("step");

  if (step === "send") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return emailStep({
        secret,
        redirectTo,
        email,
        error: "邮箱格式不对，再检查一下。",
      });
    }
    const captchaOk = await verifyCaptcha(
      secret,
      field("captchaToken"),
      field("captcha"),
    );
    if (!captchaOk) {
      return emailStep({
        secret,
        redirectTo,
        email,
        error: "图片验证码不对或已过期，重新输入。",
      });
    }
    const res = await callAuth(
      request,
      env,
      "/api/auth/email-otp/send-verification-otp",
      { email, type: "sign-in" },
      true,
    );
    if (!res.ok) {
      return emailStep({
        secret,
        redirectTo,
        email,
        error:
          res.status === 429
            ? "发送太频繁了，等一会儿再试。"
            : "验证码没发出去，稍后再试。",
      });
    }
    return codeStep({ secret, redirectTo, email });
  }

  if (step === "verify") {
    const code = field("code").replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) {
      return codeStep({
        secret,
        redirectTo,
        email,
        error: "验证码是 6 位数字，再检查一下。",
      });
    }
    const res = await callAuth(
      request,
      env,
      "/api/auth/sign-in/email-otp",
      { email, otp: code },
      false,
    );
    if (!res.ok) {
      return codeStep({
        secret,
        redirectTo,
        email,
        error:
          res.status === 429
            ? "尝试太频繁了，等一会儿再试。"
            : "验证码不对或已过期，重新输入或重新发送。",
      });
    }
    const headers = new Headers({ Location: redirectTo });
    for (const cookie of res.headers.getSetCookie()) {
      headers.append("Set-Cookie", cookie);
    }
    return new Response(null, { status: 303, headers });
  }

  return emailStep({ secret, redirectTo });
}
