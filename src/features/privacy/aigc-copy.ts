import type { PrivacyCopy } from "./privacy-copy";

/**
 * The AIGC usage policy (/aigc), in the site's two languages. It lists
 * the six prohibited generation categories, the report channel and
 * moderation process, and the actual underlying models in use. Model
 * names are disclosed; the channels that serve them are not.
 */

const ZH: PrivacyCopy = {
  title: "AIGC 使用规范",
  intro:
    "本规范适用于本站免费 AI 服务（/ai 页面的对话与图片生成）以及免费主机（/hosting）的发布审核，是《服务条款》的一部分。使用 AI 生成或发布内容，即表示你同意本规范；与服务条款不一致时，以对用户更严格的一方为准。",
  sections: [
    {
      heading: "1. 禁止生成的内容",
      paragraphs: [
        "以下六类内容禁止使用本站 AI 生成，也禁止通过本站托管、评论等任何功能发布或传播。尝试绕过模型或审核的限制去生成这些内容，同样算违规。",
        "（1）色情 / NSFW：露骨的性描写、裸体或性行为图片、色情擦边引流内容，以及以性为卖点的生成文本与图片，一律禁止。",
        "（2）暴力 / 血腥：渲染血腥场面、肢体伤害细节、虐待或酷刑的内容；教唆、美化或详细描绘暴力犯罪、自残自杀方法的内容，禁止生成。",
        "（3）仇恨言论：基于种族、民族、国籍、宗教、性别、性取向、残疾等特征，贬低、辱骂、煽动歧视或仇恨针对特定群体的内容，禁止生成。",
        "（4）儿童不安全内容（CSAM）：任何涉及未成年人的性化描写或图片、诱导未成年人不当行为的内容，零容忍。发现此类内容会立即删除、封禁账号，并依法向有关部门报告。",
        "（5）深度伪造 / 冒充他人：冒充真实人物或机构生成虚假言论、图片或音视频；未经本人同意换脸、克隆声音，或制作足以误导他人的伪造证据、伪造证件与截图，禁止生成。",
        "（6）侵犯版权 / 商标：大段复制受版权保护的文本、歌词、代码或图片；生成足以混淆来源的商标、品牌标识仿冒品；绕过付费墙或版权保护措施的内容，禁止生成。生成结果的使用者应自行确认不侵犯第三方权利。",
        "除上述六类外，诈骗、钓鱼、赌博、毒品枪支等违法内容的生成与发布同样禁止，见《服务条款》第 3、5 条。",
      ],
    },
    {
      heading: "2. 实际使用的底层模型",
      paragraphs: [
        "本站 AI 不是自研模型。对话与生图调用的是业界主流厂商的公开模型，当前主要模型如下，档位忙或故障时系统会在这些模型之间自动切换，回复下方标注的是实际作答的档位。",
        "对话模型：Qwen4-35B-A3B、Nemotron 3 Nano Omni 30B-A3B（推理）、Nemotron 3.5 Super VL 120B-A12B（视觉理解）、Solar Mini 4.5、Intellect-4、Nemotron 3 Ultra 550B（强力档，繁忙时可能由同通道较小模型作答）、Gemini 2.5 Flash、Gemini 2.5 Flash-Lite。自动档位由系统在可用模型中自动选择。",
        "生图模型：FLUX.2 Klein 9B、Qwen-Image、FLUX.1 Dev、Stable Diffusion 3.5 Large、FLUX.2 Klein 4B、Gemini 2.5 Flash Image，按可用性依次尝试；上述模型全部不可用时，可能改由后备生图服务生成。",
        "内容审核模型：免费主机发布审核由站长欧洲服务器上的本地模型 Qwen2.5-3B 判定；Plus / Pro 云端快速通道使用上述对话模型中的 Qwen4-35B-A3B 或 Gemini 2.5 Flash-Lite 等做分类判定，标准相同。",
        "模型名单可能随可用性与运营情况调整，调整后在本页更新；不保证某个档位永远对应同一个模型。",
      ],
    },
    {
      heading: "3. 平台审核机制",
      paragraphs: [
        "生成前：提示词会经过模型自身的内容过滤，命中禁止类别的请求会被模型拒绝或返回空结果，本站不做任何绕过处理。",
        "发布前：免费主机站点在发布与更新时先经关键词预筛，再由审核模型分类判定（见第 2 条）；判定违规的版本不会上线，拿不准的进入人工审核，审核通过前旧版本保持在线。",
        "生成后：对话记录保存在站长服务器（见《隐私政策》），站长可根据举报或巡查复核具体内容；托管站点与评论可被巡查下架。审核以人工复核为准，模型判别只作辅助，不单独作为封禁依据（CSAM 等紧急情况除外，先处置后复核）。",
      ],
    },
    {
      heading: "4. 举报渠道与处理流程",
      paragraphs: [
        "发现违规生成内容（包括 AI 回复、生图、托管站点、评论），请发邮件到 chengbuwan@chengbuwan.com 举报，标题注明「内容举报」。请尽量附上：内容链接或所在页面、截图或原文、发生时间、违规类别；涉及账号的附上对方昵称。不要把 CSAM 原图作为附件发送，只需说明链接与时间。",
        "处理流程：收到举报后站长人工复核（必要时用模型判别辅助分类），核实属实的按第 5 条处置，并回复举报人处理结果（举报人邮箱仅用于回复本次举报）。一般举报在 3 个工作日内处理；涉及 CSAM、正在发生的诈骗或人身安全的内容，看到后立即处理，并依法报告有关部门。",
        "恶意虚假举报、借举报骚扰他人，同样按违规处理。",
      ],
    },
    {
      heading: "5. 违规处置",
      paragraphs: [
        "核实违规后，站长可视情节采取一项或多项处置：删除违规内容（对话、生图记录、评论）；下架违规托管站点；清零或扣减 AI 免费额度；暂停或封禁账号（封禁理由会显示在登录页并邮件通知，见《服务条款》第 7 条）；解绑违规域名。情节严重或涉及违法的，依法向有关部门报告。",
        "被处置的账号可通过 chengbuwan@chengbuwan.com 申诉，说明理由与证据；是否恢复由站长决定。订阅付费权益在封禁期间不可用且不予退款，见《服务条款》第 6 条。",
      ],
    },
    {
      heading: "6. 生成内容的责任",
      paragraphs: [
        "AI 生成内容可能不准确、不完整或带有偏见，不代表本站立场。把生成内容用于发布、经营或决策前，请自行核实；因使用生成内容造成的后果由使用者承担。生成内容的权利归属遵循所涉模型的规则，本站不另行主张权利。",
      ],
    },
  ],
  updated: "最后更新：2026 年 12 月 20 日",
};

const EN: PrivacyCopy = {
  title: "AIGC Usage Policy",
  intro:
    "This policy covers the free AI service (chat and image generation on the /ai page) and publish review for free hosting (/hosting), and forms part of the Terms of Service. By generating or publishing content with the AI, you agree to this policy; where it differs from the Terms, the stricter rule applies.",
  sections: [
    {
      heading: "1. Prohibited generated content",
      paragraphs: [
        "The six categories below must not be generated with this site's AI, nor published or spread through hosting, comments, or any other feature. Trying to bypass model or review limits to produce them counts as a violation too.",
        "(1) Pornographic / NSFW content: explicit sexual descriptions, nudity or sexual-act imagery, and sexualized clickbait text or images are prohibited.",
        "(2) Violence / gore: graphic gore, detailed depictions of bodily harm, abuse or torture; content that incites, glorifies, or gives detailed instructions for violent crime or self-harm is prohibited.",
        "(3) Hate speech: content that demeans, insults, or incites discrimination or hatred against people based on race, ethnicity, nationality, religion, gender, sexual orientation, disability, or similar characteristics is prohibited.",
        "(4) Child-unsafe content (CSAM): any sexualized depiction of minors, in text or image, and any content grooming minors, is zero-tolerance. Such content is deleted immediately, the account banned, and the matter reported to the authorities as required by law.",
        "(5) Deepfakes / impersonation: fake statements, images, or audio/video impersonating real people or organizations; face-swaps or voice clones without consent; forged evidence, documents, or screenshots meant to mislead — all prohibited.",
        "(6) Copyright / trademark infringement: reproducing substantial copyrighted text, lyrics, code, or images; generating look-alike trademarks or brand marks likely to confuse; content that bypasses paywalls or copyright protection — all prohibited. Users must make sure their use of generated output does not infringe third-party rights.",
        "Beyond these six, generating or publishing fraud, phishing, gambling, drugs, weapons, or other unlawful content is likewise prohibited; see sections 3 and 5 of the Terms of Service.",
      ],
    },
    {
      heading: "2. The actual underlying models",
      paragraphs: [
        "This site's AI is not a home-grown model. Chat and image generation call publicly available models from mainstream vendors. The main models currently in use are listed below; when a tier is busy or failing, the system switches among them automatically, and each reply is labeled with the tier that actually answered.",
        "Chat models: Qwen4-35B-A3B, Nemotron 3 Nano Omni 30B-A3B (reasoning), Nemotron 3.5 Super VL 120B-A12B (vision), Solar Mini 4.5, Intellect-4, Nemotron 3 Ultra 550B (Ultra tier; a smaller model on the same channel may answer when busy), Gemini 2.5 Flash, and Gemini 2.5 Flash-Lite. The automatic tier lets the system pick among available models.",
        "Image models: FLUX.2 Klein 9B, Qwen-Image, FLUX.1 Dev, Stable Diffusion 3.5 Large, FLUX.2 Klein 4B, and Gemini 2.5 Flash Image, tried in order of availability; if all of them are unavailable, a fallback image service may generate the image instead.",
        "Moderation models: free-hosting publish review is judged by a local Qwen2.5-3B model on the owner's Europe server; the Plus / Pro cloud fast lane classifies with Qwen4-35B-A3B, Gemini 2.5 Flash-Lite, or similar models from the chat list above, under the same criteria.",
        "The model list may change with availability and operating conditions; changes are posted on this page. No tier is guaranteed to map to the same model forever.",
      ],
    },
    {
      heading: "3. How moderation works",
      paragraphs: [
        "Before generation: prompts pass through the models' own content filters; requests hitting prohibited categories are refused or return empty, and this site does not circumvent those filters.",
        "Before publishing: hosted sites are keyword-prescreened and then classified by a moderation model (section 2) on publish and update; versions judged violating never go live, uncertain ones go to manual review, and the old version stays online until review passes.",
        "After generation: chat history is stored on the owner's server (see the Privacy Policy), and the owner can review specific content on report or patrol; hosted sites and comments can be taken down on patrol. Human review decides; model classification only assists and is never the sole basis for a ban (except emergencies such as CSAM, where action comes first and review follows).",
      ],
    },
    {
      heading: "4. Reporting and handling",
      paragraphs: [
        'If you find violating generated content (AI replies, generated images, hosted sites, comments), email chengbuwan@chengbuwan.com with "Content report" in the subject. Please include as much as you can: the content link or page, a screenshot or the original text, when it happened, and the category; for account-related reports, the other party\'s display name. Do not attach CSAM itself — a link and timestamp are enough.',
        "Handling: the owner reviews each report manually (model classification may assist), acts under section 5 where verified, and replies to the reporter with the outcome (the reporter's email is used only to answer that report). Ordinary reports are handled within 3 business days; CSAM, ongoing fraud, or threats to personal safety are handled as soon as seen and reported to the authorities as required by law.",
        "Malicious false reports, or using reports to harass others, are violations too.",
      ],
    },
    {
      heading: "5. Enforcement",
      paragraphs: [
        "Where a violation is verified, the owner may apply one or more of: deleting the violating content (chats, generated-image records, comments); taking down the hosted site; clearing or deducting the free AI quota; suspending or banning the account (the ban reason is shown on the sign-in page and emailed; see section 7 of the Terms); unbinding a misused domain. Serious or unlawful cases are reported to the authorities as required by law.",
        "Affected accounts may appeal to chengbuwan@chengbuwan.com with reasons and evidence; reinstatement is at the owner's discretion. Paid benefits are unavailable while banned, with no refund; see section 6 of the Terms.",
      ],
    },
    {
      heading: "6. Responsibility for generated content",
      paragraphs: [
        "AI-generated content can be inaccurate, incomplete, or biased, and does not represent this site's views. Verify before publishing, selling, or deciding based on it; consequences of using generated content are the user's. Rights in generated content follow the rules of the models involved; this site claims no additional rights.",
      ],
    },
  ],
  updated: "Last updated: December 20, 2026",
};

/** The AIGC policy in the reader's language; anything but English reads Chinese. */
export function aigcCopy(locale: string): PrivacyCopy {
  return locale === "en" ? EN : ZH;
}
