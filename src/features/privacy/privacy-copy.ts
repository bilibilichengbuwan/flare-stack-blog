/**
 * The privacy policy's text, in the site's two languages. It describes
 * this site as it runs — self-hosted Umami, email-code and GitHub
 * sign-in, comments, Cloudflare in front — and the page picks the copy
 * for the reader's locale.
 */

export interface PrivacySection {
  heading: string;
  paragraphs: Array<string>;
}

export interface PrivacyCopy {
  title: string;
  intro: string;
  sections: Array<PrivacySection>;
  updated: string;
}

const ZH: PrivacyCopy = {
  title: "隐私政策",
  intro:
    "本页说明 www.chengbuwan.com（以下简称「本站」）收集哪些信息、用来做什么、以及你有哪些权利。本站是 chengbuwan 的个人博客，运行在 Cloudflare Workers 上。",
  sections: [
    {
      heading: "1. 访问统计",
      paragraphs: [
        "本站使用自建的 Umami 统计（部署在站长自己的服务器上），用来了解文章的阅读量和访问来源。Umami 不使用 Cookie 做跨站追踪，不收集可直接识别个人身份的信息；它记录的是页面浏览、来源页面、浏览器与设备类型、以及由 IP 推导的大致地区，原始 IP 不会长期保存。统计数据只存在站长自己的服务器上，不会提供给广告商或第三方数据公司。",
      ],
    },
    {
      heading: "2. 账号与登录",
      paragraphs: [
        "本站提供邮箱验证码登录和 GitHub 登录两种方式。邮箱登录时，本站保存你的邮箱地址用于发送验证码和识别账号；GitHub 登录时，本站只读取 GitHub 授权返回的基本资料（如用户名、头像、邮箱）。登录状态通过本站的会话 Cookie 维持。",
      ],
    },
    {
      heading: "3. 评论与互动",
      paragraphs: [
        "发表评论或参与站内互动时，你提交的内容（评论正文、昵称、头像）会公开显示在对应页面下，并保存在本站数据库中。",
      ],
    },
    {
      heading: "4. 服务器日志",
      paragraphs: [
        "本站经 Cloudflare 提供服务，Cloudflare 的边缘网络会产生常规访问日志（IP 地址、User-Agent、请求时间等），用于安全防护与故障排查，保留期限遵循 Cloudflare 的政策。",
      ],
    },
    {
      heading: "5. 本地存储",
      paragraphs: [
        "本站会在你的浏览器本地保存少量偏好设置（如深浅色模式、主题色相），仅用于让页面按你的习惯显示，不会上传到服务器做画像。",
      ],
    },
    {
      heading: "6. 信息的使用与共享",
      paragraphs: [
        "收集的信息仅用于：网站运行与安全、访问统计、账号登录、评论展示。本站不出售个人信息。涉及的服务商只有：Cloudflare（托管与网络）、邮件发送服务（仅用于发送登录验证码）、GitHub（仅当你选择 GitHub 登录时）。",
      ],
    },
    {
      heading: "7. 你的权利",
      paragraphs: [
        "你可以随时联系站长，要求查询、更正或删除你的账号及相关数据（如评论）。联系邮箱：chengbuwan@chengbuwan.com。",
      ],
    },
    {
      heading: "8. 政策更新",
      paragraphs: [
        "本政策如有变更，会在本页更新并注明日期。继续使用本站即表示你接受更新后的政策。",
      ],
    },
  ],
  updated: "最后更新：2026 年 12 月 12 日",
};

const EN: PrivacyCopy = {
  title: "Privacy Policy",
  intro:
    'This page explains what information www.chengbuwan.com ("this site") collects, what it is used for, and what rights you have. This site is chengbuwan\'s personal blog, running on Cloudflare Workers.',
  sections: [
    {
      heading: "1. Analytics",
      paragraphs: [
        "This site uses a self-hosted Umami instance (running on the site owner's own server) to understand page views and traffic sources. Umami does not use cookies for cross-site tracking and does not collect information that directly identifies you. It records page views, referrers, browser and device types, and approximate region derived from your IP address; raw IP addresses are not stored long-term. Analytics data stays on the owner's server and is never provided to advertisers or data brokers.",
      ],
    },
    {
      heading: "2. Accounts and sign-in",
      paragraphs: [
        "You can sign in with an email verification code or with GitHub. For email sign-in, this site stores your email address to send codes and identify your account. For GitHub sign-in, this site only reads the basic profile GitHub returns with your authorization (such as username, avatar, and email). A session cookie keeps you signed in.",
      ],
    },
    {
      heading: "3. Comments and interactions",
      paragraphs: [
        "When you post a comment or interact on the site, what you submit (comment text, display name, avatar) is shown publicly under the relevant page and stored in this site's database.",
      ],
    },
    {
      heading: "4. Server logs",
      paragraphs: [
        "This site is served through Cloudflare. Cloudflare's edge network generates standard access logs (IP address, User-Agent, request time) for security and troubleshooting, retained according to Cloudflare's policies.",
      ],
    },
    {
      heading: "5. Local storage",
      paragraphs: [
        "This site stores a few preferences in your browser (such as color scheme and theme hue) purely so pages render the way you like. They are not uploaded or used for profiling.",
      ],
    },
    {
      heading: "6. Use and sharing",
      paragraphs: [
        "Collected information is used only for: running and securing the site, analytics, sign-in, and displaying comments. This site does not sell personal information. The only service providers involved are Cloudflare (hosting and network), an email delivery service (only to send sign-in codes), and GitHub (only if you choose GitHub sign-in).",
      ],
    },
    {
      heading: "7. Your rights",
      paragraphs: [
        "You may contact the site owner at any time to access, correct, or delete your account and related data (such as comments). Contact: chengbuwan@chengbuwan.com.",
      ],
    },
    {
      heading: "8. Changes to this policy",
      paragraphs: [
        "If this policy changes, the updated version will be posted on this page with its date. Continued use of this site means you accept the updated policy.",
      ],
    },
  ],
  updated: "Last updated: December 12, 2026",
};

/** The policy in the reader's language; anything but English reads Chinese. */
export function privacyCopy(locale: string): PrivacyCopy {
  return locale === "en" ? EN : ZH;
}
