import type { PrivacyCopy } from "./privacy-copy";

/**
 * The terms of service, in the site's two languages. They describe the
 * free AI page (/ai) and accounts as they actually run: sign-in required,
 * rolling token quotas, no availability promise, bans with a stated
 * reason. The page picks the copy for the reader's locale.
 */

const ZH: PrivacyCopy = {
  title: "服务条款",
  intro:
    "本条款适用于 www.chengbuwan.com（以下简称「本站」）的账号、免费 AI 服务（/ai 页面）与免费主机服务（/hosting 页面，站点地址为自选前缀.host.chengbuwan.xyz）。注册、登录或使用本站服务，即表示你同意本条款与《隐私政策》。",
  sections: [
    {
      heading: "1. 服务内容",
      paragraphs: [
        "本站是 chengbuwan 的个人博客。免费 AI 服务提供在线对话与图片生成，登录后使用（邮箱验证码或 GitHub 登录）；模型广场可公开浏览。AI 回复由业界主流厂商的公开模型生成，实际使用的底层模型名单见《AIGC 使用规范》第 2 条，本站只做转发与额度管理，不保证回复的准确性、完整性或适用性，重要事项请自行核实。",
      ],
    },
    {
      heading: "2. 免费额度",
      paragraphs: [
        "免费版额度为滚动窗口、同时计算：5 小时 30,000 token、一天 100,000 token、一周 300,000 token。对话按实际用量扣除，生成一张图片扣 5,000 token。任一窗口额度用完后需等窗口恢复才能继续使用。额度规则可能随运营情况调整，调整会在本页或 AI 页面注明。",
        "AI 是免费服务：Go / Plus / Pro 付费订阅不包含 AI 额度，各档共用同一份免费额度。",
      ],
    },
    {
      heading: "3. 禁止行为",
      paragraphs: [
        "使用本站服务时不得：批量注册账号或以任何方式绕过额度与频率限制；用脚本、爬虫等方式滥用接口；生成或传播违法内容，包括但不限于侵权、诈骗、骚扰、未成年人相关不当内容；冒充他人；攻击、干扰本站或第三方服务的正常运行；将免费额度转售或对外提供代调用服务。",
      ],
    },
    {
      heading: "4. AIGC 使用规范",
      paragraphs: [
        "AI 对话与生图另受《AIGC 使用规范》约束，它是本条款的一部分。禁止生成的六类内容逐一列明如下：（1）色情 / NSFW；（2）暴力 / 血腥；（3）仇恨言论；（4）儿童不安全内容（CSAM）；（5）深度伪造 / 冒充他人；（6）侵犯版权 / 商标。每类的具体范围、举报渠道（chengbuwan@chengbuwan.com）、审核机制与违规处置（删除内容、清零额度、暂停或封禁账号、托管下架）见《AIGC 使用规范》。",
        "实际使用的底层模型在《AIGC 使用规范》第 2 条如实列出：对话模型包括 Qwen4-35B-A3B、Nemotron 3 Nano Omni 30B-A3B、Nemotron 3.5 Super VL 120B-A12B、Solar Mini 4.5、Intellect-4、Gemini 2.5 Flash、Gemini 2.5 Flash-Lite；生图模型包括 FLUX.2 Klein 9B、Qwen-Image、FLUX.1 Dev、Stable Diffusion 3.5 Large、FLUX.2 Klein 4B、Gemini 2.5 Flash Image。名单可能随可用性调整，更新在该页注明。",
      ],
    },
    {
      heading: "5. 免费主机",
      paragraphs: [
        "免费主机向登录用户提供：每人最多 2 个站点，地址三选一：自选前缀.host.chengbuwan.xyz、chengbuwan.de5.net/前缀 或 自选前缀.chengbuwan.dpdns.org，选哪个开通哪个；网站文件合计 5MB、MySQL 数据库 5MB；支持 PHP 与绑定自己的域名（按面板提示添加 TXT 记录验证所有权，再 CNAME 到面板给出的 CDN 地址，免费 HTTPS 证书自动签发）。站点文件与数据库保存在欧洲（阿姆斯特丹）服务器，经 Cloudflare CDN 对外访问。数据库只允许站点 PHP 本机连接，不开放远程连接；超限后数据库变为只读，文件超限的发布会被拒绝。",
        "站点内容由发布者负责。严禁发布一切涉黄内容、赌博内容，以及诈骗、钓鱼、侵权、违禁品、黑产等任何违法内容；严禁利用 PHP 发送垃圾邮件、攻击或扫描他人系统、绕过隔离与限额。发布与更新会先经自动审核（关键词预筛 + 模型分类；免费版由欧洲服务器上的本地模型判定，Plus / Pro 走云端模型快速通道，判定标准相同），审核不通过的版本不会上线，不确定时进入人工审核。违规站点会被下线，账号会被封禁，站长无需事先通知。",
        "免费主机按「现状」提供，不承诺可用性与数据持久性；服务器故障或重置可能导致站点文件与数据库丢失，请自行备份。删除站点后文件从服务器移除；绑定域名时你应确保对该域名有合法使用权，域名争议或违规使用时站长可随时解绑。",
        "免费 SSL 证书（/ssl）向登录用户提供：为你有合法使用权的域名申请 Let's Encrypt 的 DV 证书（已有 ZeroSSL 证书可继续查看和下载，续期改走 Let's Encrypt），每人每天最多 10 单。私钥在你的浏览器里生成；勾选保存时服务器只存加密后的副本，供你之后重新下载。证书有效期 90 天，到期前需自行续期；本站不保证签发成功（域名验证、CA 限额等原因都可能失败），也不对证书使用后果负责。",
      ],
    },
    {
      heading: "6. Go / Plus / Pro 订阅",
      paragraphs: [
        "Go（$0.01/年）、Plus（$1.49/年）与 Pro（$2.24/年）为按年订阅，开通记在付款时登录的账号上、立即生效，续费在当前到期日之后叠加。Go 的权益只有一个：可创建 1 个 OAuth 应用，托管额度与免费版相同（2 个站点、网站文件合计 5MB、数据库合计 5MB，发布审核走本地模型）。Plus / Pro 权益为三项：托管扩容（5 个站点、网站文件合计 20MB、数据库合计 10MB）、发布审核云端快速通道、OAuth 应用创建个数（Plus 2 个、Pro 不限）。新 OAuth 应用须经管理员审核通过后才能用于登录。订阅不包含 AI 额度，AI 为免费服务、各档相同。",
        "服务地区：付费订阅覆盖 173 个国家，可服务地区见订阅页列出的国家和地区；特殊地区中国大陆仅提供免费服务，Go / Plus / Pro 付费订阅不向中国大陆提供；不受服务的国家/地区为阿富汗、布隆迪、白俄罗斯、中非共和国、刚果民主共和国、古巴、几内亚比绍、海地、伊朗、伊拉克、黎巴嫩、利比亚、马里、缅甸、尼加拉瓜、朝鲜、俄罗斯、苏丹、索马里、南苏丹、叙利亚、乌克兰、也门、津巴布韦，以及克里米亚、顿涅茨克、卢甘斯克、南极洲。订阅到期后先给 7 天宽限期，期间权益照旧；宽限期过后账号回到免费版限额，最早建的 2 个网站继续在线，超额网站暂停访问但不删文件、保留 30 天，续费立刻恢复，超额内容不能再新增或更新，数据库超限时变为只读。OAuth 应用到期禁用、令牌失效但不删除，续费恢复。价格与权益以订阅页当时公布为准，调整不影响已开通期间。账号被封禁期间付费权益不可用且不予退款补偿；订阅开通后不支持退款。",
      ],
    },
    {
      heading: "7. 账号封禁",
      paragraphs: [
        "违反本条款的账号，站长可以封禁。封禁后该账号无法登录本站，登录时会提示「您的账号已被封禁」并显示封禁理由；如账号有可用邮箱，封禁通知与理由也会通过邮件发送。被封禁期间 AI 服务与额度不可用，额度不予补偿。对封禁有异议的，可通过下方联系邮箱申诉，是否解封由站长决定。",
      ],
    },
    {
      heading: "8. 可用性与责任",
      paragraphs: [
        "本站服务按「现状」提供，不承诺可用性、响应速度或持续运营。第三方 AI 服务商故障、额度耗尽、维护或不可抗力都可能导致服务中断或功能调整，本站不对由此造成的损失负责。你对自己输入的内容与使用生成结果的行为负责。",
      ],
    },
    {
      heading: "9. 内容与权利",
      paragraphs: [
        "你输入的内容权利归你所有；为提供服务，你授权本站将输入转发给第三方 AI 服务商处理，并按《隐私政策》所述保存对话记录。生成内容的权利归属遵循所涉第三方服务商的规则，本站不另行主张权利。",
      ],
    },
    {
      heading: "10. 条款更新与联系",
      paragraphs: [
        "本条款如有变更，会在本页更新并注明日期；变更后继续使用本站服务，即表示接受新条款。联系邮箱：chengbuwan@chengbuwan.com。",
      ],
    },
  ],
  updated: "最后更新：2026 年 12 月 20 日",
};

const EN: PrivacyCopy = {
  title: "Terms of Service",
  intro:
    'These terms cover accounts, the free AI service (the /ai page) and the free hosting service (the /hosting page, sites at your-prefix.host.chengbuwan.xyz) on www.chengbuwan.com ("this site"). By registering, signing in, or using the service, you agree to these terms and the Privacy Policy.',
  sections: [
    {
      heading: "1. The service",
      paragraphs: [
        "This site is chengbuwan's personal blog. The free AI service offers chat and image generation for signed-in users (email code or GitHub sign-in); the model plaza is public. Replies are generated by publicly available models from mainstream vendors — the actual underlying models are listed in section 2 of the AIGC Usage Policy — and this site only relays requests and manages quotas, and does not guarantee the accuracy, completeness, or fitness of any reply. Verify important matters yourself.",
      ],
    },
    {
      heading: "2. Free quota",
      paragraphs: [
        "The free tier uses rolling windows counted together: 30,000 tokens per 5 hours, 100,000 per day, and 300,000 per week. Chat is charged by actual usage; each generated image costs 5,000 tokens. When any window runs out, you wait for it to recover. Quota rules may change with operating conditions; changes will be noted here or on the AI page.",
        "AI is a free service: Go / Plus / Pro subscriptions include no AI quota, and every plan shares the same free quota.",
      ],
    },
    {
      heading: "3. Prohibited use",
      paragraphs: [
        "You must not: register accounts in bulk or bypass quotas and rate limits in any way; abuse the API with scripts or crawlers; generate or spread unlawful content, including infringement, fraud, harassment, or inappropriate content involving minors; impersonate others; attack or disrupt this site or third-party services; or resell the free quota or offer proxy access to it.",
      ],
    },
    {
      heading: "4. AIGC usage policy",
      paragraphs: [
        "AI chat and image generation are also governed by the AIGC Usage Policy, which forms part of these terms. The six prohibited generation categories are: (1) pornographic / NSFW content; (2) violence / gore; (3) hate speech; (4) child-unsafe content (CSAM); (5) deepfakes / impersonation; (6) copyright / trademark infringement. The scope of each category, the report channel (chengbuwan@chengbuwan.com), the moderation process, and enforcement (content deletion, quota clearing, account suspension or ban, hosting takedown) are set out in the AIGC Usage Policy.",
        "The actual underlying models are listed in section 2 of the AIGC Usage Policy: chat models include Qwen4-35B-A3B, Nemotron 3 Nano Omni 30B-A3B, Nemotron 3.5 Super VL 120B-A12B, Solar Mini 4.5, Intellect-4, Gemini 2.5 Flash, and Gemini 2.5 Flash-Lite; image models include FLUX.2 Klein 9B, Qwen-Image, FLUX.1 Dev, Stable Diffusion 3.5 Large, FLUX.2 Klein 4B, and Gemini 2.5 Flash Image. The list may change with availability; updates are noted on that page.",
      ],
    },
    {
      heading: "5. Free hosting",
      paragraphs: [
        "Free hosting for signed-in users: up to 2 sites per account at your choice of your-prefix.host.chengbuwan.xyz, chengbuwan.de5.net/prefix or your-prefix.chengbuwan.dpdns.org (only the chosen address is enabled); 5MB of site files in total and a 5MB MySQL database; PHP supported, custom domains supported (add the TXT record shown in the panel to verify ownership, then CNAME to the CDN address shown in the panel; a free HTTPS certificate is issued automatically). Site files and databases live on a server in Europe (Amsterdam) and are served through the Cloudflare CDN. The database accepts local connections from your site's PHP only, never remote ones; over quota it becomes read-only, and over-quota publishes are refused.",
        "Publishers are responsible for their site content. All pornographic content, gambling content, and any illegal content — fraud, phishing, infringement, contraband, black-market services and the like — is strictly prohibited, as is using PHP to send spam, attack or scan other systems, or bypass isolation and quotas. Publishes and updates pass automated review first (keyword prescreen plus model classification; Free is judged by a local model on the Europe server, Plus / Pro take a cloud-model fast lane under the same criteria); versions that fail never go live, and uncertain ones go to manual review. Violating sites are taken down and accounts banned, without prior notice.",
        "Free hosting is provided as is, with no promise of availability or data persistence; server failure or reset can lose site files and databases, so keep your own backups. Deleting a site removes its files from the server. When binding a domain you must have the right to use it; the owner may unbind it at any time over disputes or misuse.",
        "Free SSL certificates (/ssl) are available to signed-in users: DV certificates from Let's Encrypt for domains you have the right to use, up to 10 orders per person per day. The private key is generated in your browser; if you opt into saving, the server stores only an encrypted copy for later download. Certificates last 90 days and must be renewed by you before expiry; issuance is not guaranteed (domain verification or CA limits can fail), and use of a certificate is at your own risk.",
      ],
    },
    {
      heading: "6. Go / Plus / Pro subscriptions",
      paragraphs: [
        "Go ($0.01/year), Plus ($1.49/year) and Pro ($2.24/year) are annual subscriptions; a plan is credited to the account signed in at payment and takes effect immediately, and renewals stack after the current expiry. Go has exactly one benefit: create 1 OAuth app, with hosting limits the same as Free (2 sites, 5MB site files in total, 5MB database in total, local-model publish review). Plus / Pro benefits are three: hosting expansion (5 sites, 20MB site files in total, 10MB database in total), the cloud fast lane for publish review, and OAuth app creation allowance (Plus 2, Pro unlimited). New OAuth apps need admin approval before they can sign users in. Subscriptions include no AI quota; AI is a free service, the same on all plans.",
        "Service regions: paid subscriptions cover 173 countries; servable regions are listed on the pricing page. Special region: mainland China is free-service only, and Go / Plus / Pro paid subscriptions are not offered there. Countries/regions not served: Afghanistan, Burundi, Belarus, Central African Republic, DR Congo, Cuba, Guinea-Bissau, Haiti, Iran, Iraq, Lebanon, Libya, Mali, Myanmar, Nicaragua, North Korea, Russia, Sudan, Somalia, South Sudan, Syria, Ukraine, Yemen, Zimbabwe, plus Crimea, Donetsk, Luhansk, and Antarctica. After expiry there is a 7-day grace period with benefits unchanged; after that the account returns to Free limits, the two earliest websites stay online, over-limit websites are paused but their files are kept for 30 days and restored on renewal, over-limit content cannot grow, and an over-quota database becomes read-only. OAuth apps are disabled and their tokens stop working but are not deleted; renewal restores them. Prices and benefits are as published on the pricing page at the time; changes do not affect a period already paid for. Paid benefits are unavailable while an account is banned, with no refund or compensation; activated subscriptions are not refundable.",
      ],
    },
    {
      heading: "7. Account bans",
      paragraphs: [
        'Accounts that violate these terms may be banned by the site owner. A banned account cannot sign in; the sign-in page will say "Your account has been banned" and show the reason. If the account has a usable email address, the ban notice and reason are also sent by email. AI service and quota are unavailable while banned, with no compensation. To appeal, contact the email below; unbanning is at the owner\'s discretion.',
      ],
    },
    {
      heading: "8. Availability and liability",
      paragraphs: [
        'The service is provided "as is", with no promise of availability, speed, or continued operation. Third-party provider outages, exhausted quotas, maintenance, or force majeure may interrupt the service or change features, and this site is not liable for resulting losses. You are responsible for what you input and for how you use generated output.',
      ],
    },
    {
      heading: "9. Content and rights",
      paragraphs: [
        "You keep the rights to what you input. To provide the service, you authorize this site to forward your input to third-party AI providers for processing and to store chat history as described in the Privacy Policy. Rights in generated content follow the rules of the providers involved; this site claims no additional rights.",
      ],
    },
    {
      heading: "10. Changes and contact",
      paragraphs: [
        "If these terms change, the updated version will be posted here with its date; continued use after a change means you accept the new terms. Contact: chengbuwan@chengbuwan.com.",
      ],
    },
  ],
  updated: "Last updated: December 20, 2026",
};

/** The terms in the reader's language; anything but English reads Chinese. */
export function termsCopy(locale: string): PrivacyCopy {
  return locale === "en" ? EN : ZH;
}
