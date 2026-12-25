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
      heading: "4. 免费 AI 服务",
      paragraphs: [
        "使用 /ai 页面的对话与生图时，你输入的提示词与对话上下文会转发给第三方 AI 服务商处理并生成回复；服务商如何处理这些数据，遵循其各自的隐私政策，本站不向其提供你的邮箱等账号信息。个别档位的提示词可能被服务商用于模型训练，页面上会就地标注。",
        "登录后，对话记录会同步保存到站长位于欧洲（阿姆斯特丹）的服务器，方便你在不同设备继续对话；你可以在 AI 页面随时删除单条或全部对话，删除后服务器副本一并移除。浏览器本地也保留一份缓存，清空浏览器数据即可删除。AI 生成的文件包保存在同一台欧洲服务器，生成后 5 小时自动删除。",
        "AI 对话与生图实际使用的底层模型名单见《AIGC 使用规范》第 2 条。用户通过举报邮箱提交的举报内容（链接、截图、说明与举报人邮箱）仅用于核查与回复该次举报，处理完毕后不作其他用途；被举报内容的人工复核可能调阅相关对话记录与站点文件。",
        "为执行免费额度，本站按账号记录 token 用量（各滚动窗口的已用量与累计量）与最后活跃时间；站长可在后台查看每个账号的用量与状态，用于运营与处理滥用。账号被封禁时，封禁理由会保存在账号记录中，并通过邮件发送到账号邮箱（如有）。",
      ],
    },
    {
      heading: "5. 免费主机",
      paragraphs: [
        "使用 /hosting 免费主机时，你发布的站点文件与 MySQL 数据库保存在站长位于欧洲（阿姆斯特丹）的服务器上，站点元数据（后缀、状态、访问量、绑定域名）保存在本站数据库。站点经 Cloudflare CDN 对外提供访问，访客访问站点时产生常规边缘日志。",
        "发布与更新站点时，站点文本内容会经自动审核扫描：先做关键词预筛，再由模型分类判定——免费版由同一台欧洲服务器上的本地模型判定，内容不发送给第三方；Plus / Pro 订阅走云端快速通道，站点文本会发送给第三方 AI 服务商的云端模型做分类判定（不附带你的邮箱等账号信息），判定标准与本地相同，云端不可用时回退本地或人工审核。审核判定与理由会记录在后台供复核。审核不通过的版本不会上线。",
        "订阅 Go / Plus / Pro 时，本站保存订单与开通记录（套餐、时长、金额、开通与到期时间）用于开通权益与对账；在线支付开放后，付款在支付服务商处完成，本站不接触你的支付账号与支付密码。付费订阅不向中国大陆提供，中国大陆仅提供免费服务；不受服务的国家/地区见订阅页与服务条款。加入订阅等候列表时，本站保存你填写或账号的邮箱，仅用于在你所在地区开放付费订阅时发送通知，不用于其他营销。",
        "你可以在托管面板随时删除站点，删除后站点文件从欧洲服务器一并移除；数据库连接信息只在你登录后于面板显示。服务器存在故障或重置导致数据丢失的可能，请自行保留站点与数据库的副本。",
        "使用 /ssl 免费证书时，本站数据库保存证书订单的归属与状态（域名、颁发机构、到期时间）；签发由站长的 freessl 服务完成，证书保存在该服务中，私钥只在你勾选保存时以加密形式保存在该服务，且只有你本人登录后能下载。你可以在「我的证书」里随时删除记录，删除后证书文件一并移除。",
      ],
    },
    {
      heading: "6. 广告",
      paragraphs: [
        "本站可能展示 Google AdSense 广告（文章页末尾与首页/列表页页脚各一处手动广告位，不使用弹窗、插页或自动广告）。Google 及其合作伙伴可能使用 Cookie 或类似技术，根据你访问本站及其他网站的记录投放广告；本站不向 Google 提供你的邮箱等账号信息。你可以在 Google 广告设置（adssettings.google.com）关闭个性化广告，也可以在浏览器中禁用第三方 Cookie，广告仍可能以非个性化形式展示。",
      ],
    },
    {
      heading: "7. 服务器日志",
      paragraphs: [
        "本站经 Cloudflare 提供服务，Cloudflare 的边缘网络会产生常规访问日志（IP 地址、User-Agent、请求时间等），用于安全防护与故障排查，保留期限遵循 Cloudflare 的政策。",
      ],
    },
    {
      heading: "8. 本地存储",
      paragraphs: [
        "本站会在你的浏览器本地保存少量偏好设置（如深浅色模式、主题色相），仅用于让页面按你的习惯显示，不会上传到服务器做画像。",
      ],
    },
    {
      heading: "9. 信息的使用与共享",
      paragraphs: [
        "收集的信息仅用于：网站运行与安全、访问统计、账号登录、评论展示、免费 AI 服务与额度管理。本站不出售个人信息。涉及的服务商包括：Cloudflare（托管与网络）、邮件发送服务（登录验证码与账号通知）、GitHub（仅当你选择 GitHub 登录时）、第三方 AI 服务商（仅处理你提交给 AI 的内容）。",
      ],
    },
    {
      heading: "10. 你的权利",
      paragraphs: [
        "你可以在 AI 页面自行删除对话记录；也可以随时联系站长，要求查询、更正或删除你的账号及相关数据（如评论、对话与用量记录）。联系邮箱：chengbuwan@chengbuwan.com。",
      ],
    },
    {
      heading: "11. 政策更新",
      paragraphs: [
        "本政策如有变更，会在本页更新并注明日期。继续使用本站即表示你接受更新后的政策。",
      ],
    },
  ],
  updated: "最后更新：2026 年 12 月 20 日",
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
      heading: "4. Free AI service",
      paragraphs: [
        "When you use chat or image generation on the /ai page, your prompts and conversation context are forwarded to third-party AI providers to generate replies; how those providers handle the data follows their own privacy policies, and this site does not give them your email or other account details. Prompts on some tiers may be used by the provider for model training; the page labels those tiers where you pick them.",
        "When signed in, chat history syncs to the owner's server in Europe (Amsterdam) so you can continue on another device; you can delete single chats or all of them on the AI page at any time, which removes the server copy too. Your browser keeps a local cache, cleared with your browser data. File packages generated by the AI sit on the same Europe server and are deleted automatically 5 hours after creation.",
        "The actual underlying models used for AI chat and image generation are listed in section 2 of the AIGC Usage Policy. Reports sent to the report email (links, screenshots, descriptions, and the reporter's email) are used only to investigate and answer that report, and for nothing else; manual review of reported content may involve reading the relevant chat history or site files.",
        "To enforce the free quota, this site records per-account token usage (each rolling window and the cumulative total) and last activity; the owner can view each account's usage and status in the admin panel for operations and abuse handling. If an account is banned, the ban reason is kept on the account record and emailed to the account address where one exists.",
      ],
    },
    {
      heading: "5. Free hosting",
      paragraphs: [
        "When you use the /hosting free hosting, your site files and MySQL database are stored on the owner's server in Europe (Amsterdam); site metadata (suffix, status, view counts, bound domain) is kept in this site's database. Sites are served through the Cloudflare CDN, and visits generate standard edge logs.",
        "When you publish or update a site, its text content is scanned by automated review: a keyword prescreen, then model classification — on Free, a local model on the same Europe server, with nothing sent to third parties; Plus / Pro subscriptions take a cloud fast lane, where the site text is sent to a third-party AI provider's cloud model for classification (without your email or other account details), under the same criteria, falling back to local or manual review when the cloud is unavailable. Verdicts and reasons are logged in the admin panel. Versions that fail review never go live.",
        "For Go / Plus / Pro subscriptions this site stores order and activation records (plan, duration, amount, activation and expiry) to grant benefits and reconcile payments; once online payment opens, payment itself happens with the payment provider, and this site never sees your payment account or password. Paid subscriptions are not offered in mainland China, which is free-service only; see the pricing page and Terms for countries/regions not served. If you join the subscription waitlist, we store the email you provide or your account email only to notify you if paid subscriptions open in your region, and for no other marketing.",
        "You can delete a site in the hosting panel at any time, which removes its files from the Europe server. Database credentials are shown only to you, signed in, in the panel. Server failure or reset can lose data, so keep your own copy of your site and database.",
        "When you use the /ssl free certificates, this site's database stores order ownership and status (domains, authority, expiry). Issuance runs on the owner's freessl service, which stores the certificate; the private key is stored there encrypted only if you opt in, and only you, signed in, can download it. You can delete a record under My certificates at any time, which removes the certificate files with it.",
      ],
    },
    {
      heading: "6. Advertising",
      paragraphs: [
        "This site may show Google AdSense ads (one manual slot at the end of articles and one in the footer of the home and post-list pages; no pop-ups, vignettes, or Auto ads). Google and its partners may use cookies or similar technologies to serve ads based on your visits to this and other sites; this site does not give Google your email or other account details. You can turn off personalized ads in Google Ads Settings (adssettings.google.com) or block third-party cookies in your browser; ads may still appear in non-personalized form.",
      ],
    },
    {
      heading: "7. Server logs",
      paragraphs: [
        "This site is served through Cloudflare. Cloudflare's edge network generates standard access logs (IP address, User-Agent, request time) for security and troubleshooting, retained according to Cloudflare's policies.",
      ],
    },
    {
      heading: "8. Local storage",
      paragraphs: [
        "This site stores a few preferences in your browser (such as color scheme and theme hue) purely so pages render the way you like. They are not uploaded or used for profiling.",
      ],
    },
    {
      heading: "9. Use and sharing",
      paragraphs: [
        "Collected information is used only for: running and securing the site, analytics, sign-in, displaying comments, and running the free AI service and its quotas. This site does not sell personal information. Service providers involved are Cloudflare (hosting and network), an email delivery service (sign-in codes and account notices), GitHub (only if you choose GitHub sign-in), and third-party AI providers (only processing what you submit to the AI).",
      ],
    },
    {
      heading: "10. Your rights",
      paragraphs: [
        "You can delete your chat history yourself on the AI page, and you may contact the site owner at any time to access, correct, or delete your account and related data (such as comments, chats, and usage records). Contact: chengbuwan@chengbuwan.com.",
      ],
    },
    {
      heading: "11. Changes to this policy",
      paragraphs: [
        "If this policy changes, the updated version will be posted on this page with its date. Continued use of this site means you accept the updated policy.",
      ],
    },
  ],
  updated: "Last updated: December 20, 2026",
};

/** The policy in the reader's language; anything but English reads Chinese. */
export function privacyCopy(locale: string): PrivacyCopy {
  return locale === "en" ? EN : ZH;
}
