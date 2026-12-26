/**
 * Copy for the chengbuwan-ui page (/chengbuwan-ui): the design skill's own
 * product page, written to its rules — one sentence per screen, short
 * verbs, real numbers, no emoji. Chinese first, English mirror.
 */
const ZH = {
  eyebrow: "Chengbuwan-UI · v1.1.0",
  headline: "好看。不用解释。",
  lede: "一份 UI 设计总纲。给 AI 读的，读完就不做 AI 味页面了。v1.1.0 新增粉彩柔光门户语言，液态玻璃能拖着滑。",
  download: "下载 v1.1.0",
  github: "在 GitHub 查看",
  mockCaption: "面板语言的样机，纯 CSS 画的。完整演示在仓库里。",
  demoLink: "打开完整演示",
  mock: {
    title: "chengbuwan blog · 后台",
    sideLabel: "菜单",
    side: ["概览", "文章", "免费主机", "商店", "设置"],
    stats: [
      ["1,284", "今日访问"],
      ["36", "已发布文章"],
      ["3", "托管站点"],
    ] as Array<[string, string]>,
    rows: [
      ["免费主机", "运行中"],
      ["SSL 证书", "还剩 82 天"],
      ["商店订单", "¥0.20"],
    ] as Array<[string, string]>,
  },
  metrics: [
    ["4", "种设计语言"],
    ["11", "条 AI 味黑名单"],
    ["1", "个点缀色"],
    ["0", "个 emoji"],
  ] as Array<[string, string]>,
  langEyebrow: "Languages",
  langTitle: "四种语言。不许混。",
  langSub: "先定页面类型，再选语言。混搭是常见死法。",
  langs: [
    {
      kind: "产品页",
      name: "Apple 味",
      line: "超大标题，极致留白。灰阶打底，只许一个彩色。",
      specimen: "大标题。够大。",
    },
    {
      kind: "文章页",
      name: "暖纸编辑风",
      line: "暖纸底，衬线标题。编号列表，发丝线分隔。",
      specimen: "标题与正文，各就其位",
    },
    {
      kind: "官网门户",
      name: "粉彩柔光",
      line: "柔光底，漂浮功能卡。克制不等于单调，玻璃能拖着滑。",
      specimen: "chengbuwan.",
    },
    {
      kind: "面板",
      name: "简单上手",
      line: "布局一眼懂，操作路径短。珍珠玻璃，只给控件。",
      specimen: "",
    },
  ],
  panelRows: [
    ["站点", "3 个"],
    ["文件", "20 MB"],
    ["数据库", "10 MB"],
  ] as Array<[string, string]>,
  blacklistEyebrow: "Blacklist",
  blacklistTitle: "出现两项。就重做。",
  blacklistSub: "AI 味黑名单，十一条。关掉动画还高级，才算过关。",
  blacklist: [
    "极光渐变光晕",
    "渐变标题字",
    "胶囊徽章加 chips",
    "六张聚光卡片",
    "流光边框按钮",
    "倾斜的手机框",
    "全页入场动画",
    "玻璃面板堆叠",
    "emoji 当图标",
    "赋能式营销文案",
    "解释腔文案",
  ],
  craftEyebrow: "Craft",
  craftTitle: "工艺。拾物集的数值。",
  craftSub: "从已上线的拾物集站实测抽出来，不是拍脑袋定的。",
  craft: [
    ["微对比色阶", "相邻两档差 1.8%–2.6%，层次不靠边框"],
    ["Hairline", "半透明墨色三档，分隔不用实边框"],
    ["双层柔影", "一层贴地，一层悬浮，负扩散收尾"],
    ["暗色字重", "整体降一档，抵光晕膨胀"],
  ] as Array<[string, string]>,
  installEyebrow: "Install",
  installTitle: "装上。两步。",
  install: [
    {
      name: "Muse",
      line: "解压 zip，放进 custom-skills 目录，之后做 UI 先读它。",
      code: "~/workspace/custom-skills/chengbuwan-ui/",
    },
    {
      name: "其他 AI",
      line: "把 SKILL.md 发给它，或放进它的 skills 目录。",
      code: "SKILL.md",
    },
  ],
  finalTitle: "拿去用。",
  finalSub: "免费。一个 zip，解压即用。MITNC-1.0 协议。",
  footnote:
    "chengbuwan-ui v1.1.0 · MITNC-1.0（MIT + NO CLAUDE）：任何人可按 MIT 条款使用、修改、分发、商用，唯独 Anthropic 及其关联方、Claude 相关产品除外 · 新增门户语言与可滑动液态玻璃 · GitHub Release 下载 · 完整演示 demo.html 在仓库根目录",
};

export type UiSkillCopy = typeof ZH;

const EN: UiSkillCopy = {
  eyebrow: "Chengbuwan-UI · v1.1.0",
  headline: "Looks right. No explaining.",
  lede: "One UI design rulebook, written for AI. Read it, and the AI-flavoured page stops happening. v1.1.0 adds the pastel-glow portal language and draggable liquid glass.",
  download: "Download v1.1.0",
  github: "View on GitHub",
  mockCaption:
    "The panel language, drawn in pure CSS. The full demo lives in the repo.",
  demoLink: "Open the full demo",
  mock: {
    title: "chengbuwan blog · Admin",
    sideLabel: "Menu",
    side: ["Overview", "Posts", "Free Hosting", "Shop", "Settings"],
    stats: [
      ["1,284", "Visits today"],
      ["36", "Published posts"],
      ["3", "Hosted sites"],
    ],
    rows: [
      ["Free Hosting", "Running"],
      ["SSL certificate", "82 days left"],
      ["Shop order", "¥0.20"],
    ],
  },
  metrics: [
    ["4", "design languages"],
    ["11", "blacklist items"],
    ["1", "accent colour"],
    ["0", "emoji"],
  ],
  langEyebrow: "Languages",
  langTitle: "Four languages. Never mixed.",
  langSub: "Page type first, language second. Mixing them is how pages die.",
  langs: [
    {
      kind: "Product pages",
      name: "Apple flavour",
      line: "Oversized headlines, hard whitespace. Greyscale, one colour allowed.",
      specimen: "Big headline. Big enough.",
    },
    {
      kind: "Articles",
      name: "Warm-paper editorial",
      line: "Warm paper, serif headlines. Numbered lists, hairline rules.",
      specimen: "Headline and body, each in place",
    },
    {
      kind: "Portal home",
      name: "Pastel glow",
      line: "Glow backdrop, floating feature cards. Restraint is not monotony; the glass slides.",
      specimen: "chengbuwan.",
    },
    {
      kind: "Panels",
      name: "Simple at a glance",
      line: "Layout understood in one look, short paths. Pearl glass, controls only.",
      specimen: "",
    },
  ],
  panelRows: [
    ["Sites", "3"],
    ["Files", "20 MB"],
    ["Database", "10 MB"],
  ],
  blacklistEyebrow: "Blacklist",
  blacklistTitle: "Two hits. Start over.",
  blacklistSub:
    "Eleven AI-flavour tells. Turn the animation off; if it still looks good, it passes.",
  blacklist: [
    "Aurora gradient glow",
    "Gradient headline text",
    "Pill badges and chips",
    "Six spotlight cards",
    "Flowing-light button borders",
    "Tilted phone frames",
    "Whole-page entrance animation",
    "Stacked glass panels",
    "Emoji as icons",
    "Empower-style marketing copy",
    "Explaining-itself copy",
  ],
  craftEyebrow: "Craft",
  craftTitle: "Craft. Measured on Shiwu.",
  craftSub: "Numbers lifted from the live Shiwu storefront, not invented.",
  craft: [
    [
      "Micro-contrast steps",
      "Adjacent surfaces differ 1.8%–2.6%; depth without borders",
    ],
    ["Hairlines", "Translucent ink in three steps, never a solid rule"],
    ["Double soft shadows", "One grounded, one floating, negative spread"],
    ["Dark-mode weight", "One step lighter, to offset the glow"],
  ],
  installEyebrow: "Install",
  installTitle: "Install. Two steps.",
  install: [
    {
      name: "Muse",
      line: "Unzip into the custom-skills folder. UI work reads it first.",
      code: "~/workspace/custom-skills/chengbuwan-ui/",
    },
    {
      name: "Any other AI",
      line: "Send it SKILL.md, or drop the folder in its skills directory.",
      code: "SKILL.md",
    },
  ],
  finalTitle: "Take it.",
  finalSub: "Free. One zip, unzip and use. MITNC-1.0 licensed.",
  footnote:
    "chengbuwan-ui v1.1.0 · MITNC-1.0 (MIT + NO CLAUDE): anyone may use, modify, distribute and sell under MIT terms, except Anthropic, its affiliates and Claude products · Portal language and sliding liquid glass added · GitHub Release · Full demo in demo.html at the repo root",
};

export function uiSkillCopy(locale: string): UiSkillCopy {
  return locale === "en" ? EN : ZH;
}

export const UI_SKILL_REPO_URL =
  "https://github.com/chengbuwan-ai/chengbuwan-ui";
export const UI_SKILL_ZIP_URL =
  "https://github.com/chengbuwan-ai/chengbuwan-ui/raw/main/chengbuwan-ui.zip";
export const UI_SKILL_DEMO_URL = `${UI_SKILL_REPO_URL}/blob/main/demo.html`;
