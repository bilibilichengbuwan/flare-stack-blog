/**
 * Copy for the subscription page (/pricing), its result page and the
 * admin page. Chinese first, English mirror; plain product language.
 */
const ZH = {
  title: "订阅",
  intro:
    "免费版一直可用。Plus / Pro 按年订阅，主要放大免费主机的空间与站点数，发布审核走快速通道，还能创建自己的 OAuth 应用。AI 额度目前与免费版相同。",
  freeName: "免费版",
  current: "当前套餐",
  expiresAt: (date: string) => `到期 ${date}`,
  perYear: "/ 年",
  comingSoon: "即将推出",
  quotaH5: "5 小时",
  quotaDay: "一天",
  quotaWeek: "一周",
  tokenUnit: "token",
  quotaPending: "额度待公布",
  yearsLabel: "时长",
  yearUnit: (n: number) => `${n} 年`,
  benefitSites: (n: number) => `${n} 个网站`,
  benefitFiles: (mb: number) => `网站文件合计 ${mb}MB`,
  benefitDb: (mb: number) => `数据库合计 ${mb}MB`,
  benefitFastReview: "发布审核快速通道（云端模型）",
  benefitReview: "发布审核（本地模型）",
  benefitOauth: (n: number | null) =>
    n === null
      ? "OAuth 应用不限个数"
      : n === 0
        ? "不能创建 OAuth 应用"
        : `可创建 ${n} 个 OAuth 应用`,
  aiQuotaTitle: "AI 是免费服务，三档相同",
  aiModelsNote:
    "对话模型：Qwen4-35B-A3B、Nemotron 3 Nano Omni 30B-A3B、Nemotron 3.5 Super VL 120B-A12B、Laguna XS 2.1、Solar Mini 4.5、Intellect-4、Gemini 2.5 Flash、Gemini 2.5 Flash-Lite。生图模型：FLUX.2 Klein 4B、FLUX 3 Image Klein、Qwen-Image、Stable Diffusion 3.5 Large、ERNIE Image、Gemini 2.5 Flash Image。禁止生成的内容、举报与审核机制见",
  aigcLink: "《AIGC 使用规范》",
  aiFreeNote: (h5: string, day: string, week: string) =>
    `AI 对话与生图不收费，免费版、Plus、Pro 共用同一份额度：5 小时 ${h5}、一天 ${day}、一周 ${week} token。付费权益只有托管扩容、云端快速审核和 OAuth 应用数，不含 AI 额度。`,
  total: (usd: string) => `合计 $${usd}`,
  subscribe: "即将开放",
  renew: "即将开放",
  switchPlan: "即将开放",
  loginFirst: "登录后查看套餐",
  paymentClosed: "即将开放",
  note: "付费订阅即将开放，开放后开通记在当前登录账号上、立即生效。",
  loadError: "订阅信息没加载出来，刷新一下试试。",
  myOrders: "我的订单",
  orderPending: "待支付",
  orderPaid: "已支付",
  orderClosed: "已关闭",
  resultTitle: "支付结果",
  resultChecking: "正在确认这笔订单…",
  resultPaid: (plan: string) => `支付成功，${plan} 已开通。`,
  resultPending: "Payment not confirmed yet; wait a few seconds and refresh.",
  resultUnknown: "没找到这笔订单，或者它不属于当前账号。",
  resultLogin: "登录后查看这笔订单的结果。",
  backToPricing: "返回订阅页",
  goAi: "去用 AI",
  expiryTitle: "到期与续费",
  expiryNote:
    "到期后先给 7 天宽限期，期间权益照旧；宽限期过后回到免费版限额，最早建的 2 个网站继续在线，超额网站暂停访问但不删文件，保留 30 天，续费立刻恢复；超额内容不能再新增或更新。OAuth 应用到期禁用、令牌失效但不删除，续费恢复，免费版不能新建。续费从原到期日顺延，Plus 升 Pro 补差价。开通后不支持退款（封禁不退）。",
  regionsTitle: "服务地区",
  regionsIntro: (n: number) =>
    `付费订阅覆盖 173 个国家，以下为可服务的 ${n} 个国家和地区。`,
  regionsSearch: "搜索国家或地区",
  regionsSpecial: "特殊地区：中国大陆（仅免费服务）",
  regionsSpecialNote:
    "中国大陆用户可正常使用免费版的全部功能；Plus / Pro 付费订阅不向中国大陆提供。",
  regionsUnserved: "不受服务的国家/地区",
  regionsUnservedList:
    "阿富汗、布隆迪、白俄罗斯、中非共和国、刚果民主共和国、古巴、几内亚比绍、海地、伊朗、伊拉克、黎巴嫩、利比亚、马里、缅甸、尼加拉瓜、朝鲜、俄罗斯、苏丹、索马里、南苏丹、叙利亚、乌克兰、也门、津巴布韦，以及克里米亚、顿涅茨克、卢甘斯克、南极洲。以上地区不提供付费订阅服务。",
  regionBlocked: "抱歉，您所在的地区暂时不支持订阅",
  regionBlockedNote:
    "检测到您当前位于中国大陆，Plus / Pro 付费订阅暂不向中国大陆提供，免费版可正常使用。如为代理或定位误判，请切换网络后重试。",
  waitlistJoin: "加入等候列表",
  waitlistJoined: "如果开放了您所在的地区会通过邮箱通知您",
  waitlistEmail: "邮箱",
  subscribeNow: "订阅",
  // Admin
  adminTitle: "订阅与订单",
  adminDesc: "Plus / Pro 的价格与各档额度、订单列表、手动开通或扣回时长。",
  adminPaymentOpen: "在线支付未开放：当前只能后台手动开通。",
  adminPaymentClosed:
    "在线支付未开放：当前只能后台手动开通，前台购买按钮为即将开放。",
  adminSettings: "套餐设置",
  adminFreeQuotas: "AI 免费额度（token，三档相同，付费不售额度）",
  adminEnabled: "上架销售",
  adminPrice: "年价（美元）",
  adminQuotas: "额度（token）",
  adminHostingSites: "网站个数",
  adminHostingFileMB: "文件合计 MB",
  adminHostingDbMB: "数据库合计 MB",
  adminOauthApps: "OAuth 应用个数（留空=不限）",
  adminSave: "保存设置",
  adminSaved: "已保存",
  adminSaveHint:
    "未上架或没定价的套餐，前台只显示「即将推出」，不显示价格。托管限额与 OAuth 个数改动对已开通用户同样生效；文件与数据库限额都是所有站点合计。",
  adminOrders: "最近订单",
  adminWaitlist: "订阅等候列表",
  adminWaitlistCount: (n: number) => `共 ${n} 人`,
  adminWaitlistExport: "导出 CSV",
  adminWaitlistEmpty: "还没有人加入。",
  adminNoOrders: "还没有订单。",
  adminGrant: "手动开通 / 扣回",
  adminGrantHint:
    "按邮箱找账号：正数天数开通或续期（叠加在当前到期日之后），负数扣回时长，扣到过期即回免费版。每次操作都记日志。",
  adminEmail: "用户邮箱",
  adminPlan: "套餐",
  adminDays: "天数（可负）",
  adminLookup: "查当前套餐",
  adminApply: "执行",
  adminCurrentPlan: (plan: string, date: string | null) =>
    date ? `当前 ${plan}，到期 ${date}` : `当前 ${plan}`,
};

const EN: typeof ZH = {
  title: "Pricing",
  intro:
    "Free stays available. Plus and Pro are annual plans that mainly expand hosting space and site count, add a fast lane for publish review, and let you create your own OAuth apps. The AI quota is currently the same as Free.",
  freeName: "Free",
  current: "Current plan",
  expiresAt: (date) => `Expires ${date}`,
  perYear: "/ year",
  comingSoon: "Coming soon",
  quotaH5: "5 hours",
  quotaDay: "1 day",
  quotaWeek: "1 week",
  tokenUnit: "tokens",
  quotaPending: "Quota to be announced",
  yearsLabel: "Duration",
  yearUnit: (n) => (n === 1 ? "1 year" : `${n} years`),
  benefitSites: (n) => (n === 1 ? "1 website" : `${n} websites`),
  benefitFiles: (mb) => `${mb}MB site files in total`,
  benefitDb: (mb) => `${mb}MB database in total`,
  benefitFastReview: "Fast-lane publish review (cloud model)",
  benefitReview: "Publish review (local model)",
  benefitOauth: (n) =>
    n === null
      ? "Unlimited OAuth apps"
      : n === 0
        ? "No OAuth app creation"
        : `Create up to ${n} OAuth apps`,
  aiQuotaTitle: "AI is a free service, same on every plan",
  aiModelsNote:
    "Chat models: Qwen4-35B-A3B, Nemotron 3 Nano Omni 30B-A3B, Nemotron 3.5 Super VL 120B-A12B, Laguna XS 2.1, Solar Mini 4.5, Intellect-4, Gemini 2.5 Flash, Gemini 2.5 Flash-Lite. Image models: FLUX.2 Klein 4B, FLUX 3 Image Klein, Qwen-Image, Stable Diffusion 3.5 Large, ERNIE Image, Gemini 2.5 Flash Image. For prohibited content, reporting and moderation, see the",
  aigcLink: "AIGC Usage Policy",
  aiFreeNote: (h5, day, week) =>
    `AI chat and image generation are free, with one shared quota on Free, Plus and Pro alike: ${h5} tokens per 5 hours, ${day} per day, ${week} per week. Paid benefits are only hosting expansion, fast cloud review and OAuth app allowance — no AI quota is sold.`,
  total: (usd) => `Total $${usd}`,
  subscribe: "Coming soon",
  renew: "Coming soon",
  switchPlan: "Coming soon",
  loginFirst: "Log in to view your plan",
  paymentClosed: "Coming soon",
  note: "Paid subscriptions are opening soon; once open, a plan is credited to the signed-in account and takes effect immediately.",
  loadError: "Pricing failed to load. Try refreshing.",
  myOrders: "My orders",
  orderPending: "Pending",
  orderPaid: "Paid",
  orderClosed: "Closed",
  resultTitle: "Payment result",
  resultChecking: "Confirming this order…",
  resultPaid: (plan) => `Paid. ${plan} is now active.`,
  resultPending: "Payment not confirmed yet; wait a few seconds and refresh.",
  resultUnknown: "This order was not found, or it belongs to another account.",
  resultLogin: "Log in to see this order's result.",
  backToPricing: "Back to pricing",
  goAi: "Use AI",
  expiryTitle: "Expiry and renewal",
  expiryNote:
    "After expiry there is a 7-day grace period with benefits unchanged. After that the account returns to Free limits: the two earliest websites stay online, over-limit websites are paused but their files are kept for 30 days and restored on renewal; over-limit content cannot grow. OAuth apps are disabled and their tokens stop working but are not deleted; renewal restores them, and Free cannot create new ones. Renewals extend from the original expiry date; upgrading Plus to Pro charges the difference. Activated subscriptions are not refundable (including bans).",
  regionsTitle: "Service regions",
  regionsIntro: (n) =>
    `Paid subscriptions cover 173 countries; the ${n} countries and regions below can be served.`,
  regionsSearch: "Search countries and regions",
  regionsSpecial: "Special region: mainland China (free service only)",
  regionsSpecialNote:
    "Users in mainland China can use every Free feature; Plus / Pro paid subscriptions are not offered in mainland China.",
  regionsUnserved: "Countries/regions not served",
  regionsUnservedList:
    "Afghanistan, Burundi, Belarus, Central African Republic, DR Congo, Cuba, Guinea-Bissau, Haiti, Iran, Iraq, Lebanon, Libya, Mali, Myanmar, Nicaragua, North Korea, Russia, Sudan, Somalia, South Sudan, Syria, Ukraine, Yemen, Zimbabwe, plus Crimea, Donetsk, Luhansk, and Antarctica. Paid subscriptions are not offered in these regions.",
  regionBlocked: "Sorry, subscriptions are not available in your region yet",
  regionBlockedNote:
    "You appear to be in mainland China, where Plus / Pro paid subscriptions are not offered yet; Free works as usual. If this is a proxy or location mistake, switch networks and retry.",
  waitlistJoin: "Join the waitlist",
  waitlistJoined: "We will email you if subscriptions open in your region",
  waitlistEmail: "Email",
  subscribeNow: "Subscribe",
  adminTitle: "Subscriptions & orders",
  adminDesc:
    "Plus / Pro prices and per-plan quotas, the order list, and manual grant/deduct.",
  adminPaymentOpen:
    "Online payment is not open; plans are granted manually from here.",
  adminPaymentClosed:
    "Online payment is not open; plans are granted manually from here.",
  adminSettings: "Plan settings",
  adminFreeQuotas:
    "Free AI quotas (tokens, same on all plans; no AI quota is sold)",
  adminEnabled: "On sale",
  adminPrice: "Annual price (USD)",
  adminQuotas: "Quotas (tokens)",
  adminHostingSites: "Websites",
  adminHostingFileMB: "Files total MB",
  adminHostingDbMB: "Database total MB",
  adminOauthApps: "OAuth apps (blank = unlimited)",
  adminSave: "Save settings",
  adminSaved: "Saved",
  adminSaveHint:
    "A plan that is off sale or unpriced shows only “Coming soon” with no price. Hosting limits and OAuth allowance changes also apply to existing subscribers; file and database caps are totals across all sites.",
  adminOrders: "Recent orders",
  adminWaitlist: "Subscription waitlist",
  adminWaitlistCount: (n) => `${n} people`,
  adminWaitlistExport: "Export CSV",
  adminWaitlistEmpty: "Nobody has joined yet.",
  adminNoOrders: "No orders yet.",
  adminGrant: "Manual grant / deduct",
  adminGrantHint:
    "Find the account by email: positive days grant or extend (stacking after the current expiry), negative days deduct; deducting past expiry returns the account to Free. Every action is logged.",
  adminEmail: "User email",
  adminPlan: "Plan",
  adminDays: "Days (may be negative)",
  adminLookup: "Look up current plan",
  adminApply: "Apply",
  adminCurrentPlan: (plan, date) =>
    date ? `Currently ${plan}, expires ${date}` : `Currently ${plan}`,
};

export type BillingCopy = typeof ZH;

export function billingCopy(locale: string): BillingCopy {
  return locale === "en" ? EN : ZH;
}
