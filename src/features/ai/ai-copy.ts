/** Copy for the /ai page, by locale (same pattern as the privacy page). */
export function aiCopy(locale: string) {
  if (locale === "en") {
    return {
      title: "Free AI",
      intro:
        "Chat, free for signed-in users. Pick a model; replies show the model that answered. Image generation lives on the Draw page.",
      chatTab: "Chat",
      imageTab: "Image",
      chatPlaceholder: "Send a message…",
      chatGreeting: "Hi! What shall we talk about?",
      pickModel: "Pick a model",
      copyReply: "Copy",
      send: "Send",
      clear: "Clear",
      thinking: "Thinking…",
      thinkingSlow:
        "Still generating — the network or model is slow right now. You can keep waiting, or retry in a bit.",
      processTitle: "Process",
      reasoning: "Reasoning",
      reasoningHint: "tap to view",
      stepThinking: "Thinking",
      stepTool: "Tool call",
      stepToolResult: "Tool result",
      stepPending: "Waiting for your confirmation",
      stepGenerating: "Generating",
      stepFailover: "Switching model and retrying",
      chatEmpty: "Nothing yet. Ask the first question below.",
      imagePlaceholder:
        "Describe the image, e.g. a lighthouse at dusk, watercolor",
      generate: "Generate",
      generating: "Generating…",
      download: "Download",
      imageEmpty: "No image yet. Describe one and generate it.",
      limits:
        "Free quota (rolling windows, counted together): 30,000 tokens / 5 hours, 100,000 / day, 300,000 / week. Chat by actual usage, each image 5,000. cbw-1-0.6b and Yusea-v1-Flash are free for a limited time and charges no quota. Plus / Pro: see Pricing.",
      plazaTab: "Models",
      modelLabel: "Model",
      sizeLabel: "Size",
      pending: "Pending",
      available: "Available",
      history: "History",
      historyNote:
        "Signed-in chats sync to our Europe server (Amsterdam) and can be deleted here anytime; this browser keeps a local cache. Generated file packages expire 5 hours after creation.",
      historyEmpty: "No history yet.",
      newChat: "New chat",
      restore: "Open",
      reuse: "Reuse prompt",
      view: "View",
      remove: "Delete",
      clearAll: "Clear all",
      polish: "Polish prompt",
      polishing: "Polishing…",
      plazaSearch: "Search models…",
      plazaAll: "All",
      plazaChat: "Chat",
      plazaImage: "Image",
      plazaEmpty: "No model matches.",
      plazaUse: "Use this model",
      imagePending: "Image generation is unavailable right now.",
      croppedNote: "Returned square; cropped to the chosen ratio.",
      quotaToday: "Free quota left",
      downloadFiles: "Download files",
      packageDownload: "Download zip",
      packageExpires: "Expires",
      packageExpired: "Package expired (kept 5 hours). Ask for a regenerate.",
      packageIncomplete: "Not packaged (incomplete):",
      incompleteNote:
        "This reply may be incomplete (cut off). Ask it to continue, or regenerate.",
      switchedNote: "Switched to an available model automatically",
      filesNote: "Package expires in 5 hours",
      quotaLeft: "left",
      loginRequired: "Sign in to use chat. The model plaza stays public.",
      loginCta: "Sign in (email code or GitHub)",
      trainWarning: "Prompts may be used for training",
      freeBadge: "Free for a limited time",
      compressedNote:
        "Saved copy is compressed; download the fresh image for full size.",
      termsLink: "Terms of Service",
      aigcLink: "AIGC Usage Policy (underlying models)",
      privacyLink: "Privacy Policy",
    };
  }
  return {
    title: "免费 AI",
    intro:
      "在线对话，登录后免费使用。选一个模型就行，回复下面标实际用的模型，忙不过来会自动切换。画图在「AI 画图」页。",
    chatTab: "对话",
    imageTab: "生图",
    chatPlaceholder: "发消息…",
    chatGreeting: "嗨！今天想聊些什么？",
    pickModel: "选择模型",
    copyReply: "复制",
    send: "发送",
    clear: "清空",
    thinking: "想一想…",
    thinkingSlow:
      "还在生成，网络或模型现在比较慢。可以继续等，也可以稍后重试。",
    processTitle: "过程",
    reasoning: "思考过程",
    reasoningHint: "点开查看",
    stepThinking: "思考中",
    stepTool: "工具调用",
    stepToolResult: "工具结果",
    stepPending: "等待你确认",
    stepGenerating: "生成中",
    stepFailover: "切换模型重试",
    chatEmpty: "还没聊。先在下面问第一句。",
    imagePlaceholder: "描述想画的图，比如：黄昏的灯塔，水彩风格",
    generate: "生成",
    generating: "生成中…",
    download: "下载图片",
    imageEmpty: "还没生成。描述一下，点生成。",
    limits:
      "免费额度（滚动窗口，同时计）：5 小时 30,000、一天 100,000、一周 300,000 token。对话按实际用量扣，生图每张扣 5,000。cbw-1-0.6b 与 Yusea-v1-Flash 限时免费，不扣额度。Plus / Pro 见订阅页。",
    plazaTab: "模型广场",
    modelLabel: "模型",
    sizeLabel: "尺寸",
    pending: "待接入",
    available: "可用",
    history: "历史记录",
    historyNote:
      "登录后对话同步存欧洲服务器（阿姆斯特丹），可在这里删除；本机留一份缓存。生成的文件包 5 小时后自动删除。",
    historyEmpty: "还没有历史。",
    newChat: "新对话",
    restore: "打开",
    reuse: "复用描述",
    view: "查看",
    remove: "删除",
    clearAll: "清空全部",
    polish: "润色描述",
    polishing: "润色中…",
    plazaSearch: "搜索模型…",
    plazaAll: "全部",
    plazaChat: "对话",
    plazaImage: "生图",
    plazaEmpty: "没有匹配的模型。",
    plazaUse: "用这个模型",
    imagePending: "生图暂时用不了。",
    croppedNote: "返回的是方图，已按所选比例裁切。",
    quotaToday: "免费额度剩余",
    downloadFiles: "下载文件",
    packageDownload: "下载 zip",
    packageExpires: "过期时间",
    packageExpired: "文件包已过期（只保留 5 小时），让我重新生成一份。",
    packageIncomplete: "未打包（没生成完整）：",
    incompleteNote: "这条回复可能没生成完整（被截断了），让它继续或重新生成。",
    switchedNote: "已自动切换到可用模型",
    filesNote: "文件包 5 小时后过期",
    quotaLeft: "剩余",
    loginRequired: "登录后才能用对话，模型广场可以先逛。",
    loginCta: "去登录（邮箱验证码或 GitHub）",
    trainWarning: "提示词可能用于训练",
    freeBadge: "限时免费",
    compressedNote: "历史里存的是压缩图，要原图请在生成后直接下载。",
    termsLink: "服务条款",
    aigcLink: "AIGC 使用规范（底层模型）",
    privacyLink: "隐私政策",
  };
}

/** Copy for the /draw page (image generation, split out of /ai). */
export function drawCopy(locale: string) {
  if (locale === "en") {
    return {
      title: "AI Draw",
      greetingMorning: "Morning — what shall we draw?",
      greetingAfternoon: "Afternoon — what shall we draw?",
      greetingEvening: "Evening — what shall we draw?",
      greetingHint: "Describe a person or a scene, or pick an idea below.",
      placeholder: "Describe anything you want to draw…",
      generate: "Generate",
      generating: "Generating…",
      polish: "Polish prompt",
      polishing: "Polishing…",
      download: "Download",
      modelLabel: "Model",
      sizeLabel: "Size",
      styleLabel: "Style",
      styleNone: "No style",
      ideasLabel: "Ideas",
      shuffle: "Shuffle",
      tabGenerate: "Generate",
      tabMine: "Mine",
      tabGallery: "Gallery",
      mineEmpty: "Nothing here yet. Generate your first image.",
      galleryEmpty: "No images yet.",
      reuse: "Reuse prompt",
      remove: "Delete",
      clearAll: "Clear all",
      view: "View",
      loginRequired:
        "Sign in to draw. Each image costs 5,000 tokens of the free quota.",
      loginCta: "Sign in (email code or GitHub)",
      imagePending: "Image generation is unavailable right now.",
      croppedNote: "Returned square; cropped to the chosen ratio.",
      compressedNote:
        "Saved copy is compressed; download the fresh image for full size.",
      historyNote: "Images are kept in this browser only.",
      quotaToday: "Free quota left",
      limits:
        "Free quota (rolling windows, counted together): 30,000 tokens / 5 hours, 100,000 / day, 300,000 / week. Each image 5,000.",
      termsLink: "Terms of Service",
      aigcLink: "AIGC Usage Policy (underlying models)",
      privacyLink: "Privacy Policy",
      styles: [
        { id: "anime", label: "Anime", suffix: "anime style, clean line art" },
        {
          id: "realistic",
          label: "Realistic",
          suffix: "photorealistic, natural light",
        },
        {
          id: "watercolor",
          label: "Watercolor",
          suffix: "watercolor painting, soft washes",
        },
        {
          id: "pixel",
          label: "Pixel art",
          suffix: "pixel art, retro game sprite",
        },
        {
          id: "landscape",
          label: "Landscape",
          suffix: "landscape, wide composition",
        },
        { id: "cyber", label: "Cyberpunk", suffix: "cyberpunk, neon night" },
        { id: "ink", label: "Ink wash", suffix: "Chinese ink wash painting" },
        {
          id: "poster",
          label: "Poster",
          suffix: "minimal poster design, bold shapes",
        },
      ],
      ideas: [
        {
          tag: "Scene",
          title: "Lighthouse at dusk",

          image: "/images/draw-ideas/lighthouse.webp",
          prompt:
            "A lighthouse on a rocky shore at dusk, waves below, warm light in the windows",
        },
        {
          tag: "Scene",
          title: "Rainy old street",

          image: "/images/draw-ideas/rainy-street.webp",
          prompt:
            "An old street in the rain at night, reflections on wet stone, one umbrella passing",
        },
        {
          tag: "Animal",
          title: "Cat by the window",

          image: "/images/draw-ideas/window-cat.webp",
          prompt:
            "An orange cat sitting by a window watching rain, cozy room, soft light",
        },
        {
          tag: "Landscape",
          title: "Sea of clouds",

          image: "/images/draw-ideas/cloud-sea.webp",
          prompt:
            "Mountain peaks above a sea of clouds at sunrise, pine trees in silhouette",
        },
        {
          tag: "City",
          title: "Neon alley",

          image: "/images/draw-ideas/neon-alley.webp",
          prompt:
            "A narrow neon-lit alley in a future city, steam rising, people with umbrellas",
        },
        {
          tag: "Food",
          title: "Ramen stall",

          image: "/images/draw-ideas/ramen-stall.webp",
          prompt:
            "A small ramen stall at night, steam over the bowls, warm lantern light",
        },
        {
          tag: "Space",
          title: "Small planet",

          image: "/images/draw-ideas/small-planet.webp",
          prompt:
            "A tiny planet with a house and one tree, stars and a ring around it",
        },
        {
          tag: "Season",
          title: "First snow",

          image: "/images/draw-ideas/first-snow.webp",
          prompt:
            "First snow over a quiet village, smoke from chimneys, footprints in the snow",
        },
      ],
    };
  }
  return {
    title: "AI 画图",
    greetingMorning: "早上好，今天想画点什么？",
    greetingAfternoon: "下午好，今天想画点什么？",
    greetingEvening: "晚上好，今天想画点什么？",
    greetingHint: "描述你想画的人物或场景，也可以从下方挑一个灵感。",
    placeholder: "在这说你想画的任何东西…",
    generate: "生成",
    generating: "生成中…",
    polish: "润色描述",
    polishing: "润色中…",
    download: "下载图片",
    modelLabel: "模型",
    sizeLabel: "尺寸",
    styleLabel: "画风",
    styleNone: "不加画风",
    ideasLabel: "灵感",
    shuffle: "换一批",
    tabGenerate: "生成",
    tabMine: "我的",
    tabGallery: "画廊",
    mineEmpty: "还没有图。先生成第一张。",
    galleryEmpty: "画廊还空着。",
    reuse: "复用描述",
    remove: "删除",
    clearAll: "清空全部",
    view: "查看",
    loginRequired: "登录后才能画图，每张扣免费额度 5,000 token。",
    loginCta: "去登录（邮箱验证码或 GitHub）",
    imagePending: "生图暂时用不了。",
    croppedNote: "返回的是方图，已按所选比例裁切。",
    compressedNote: "历史里存的是压缩图，要原图请在生成后直接下载。",
    historyNote: "图片只存在这台设备的浏览器里。",
    quotaToday: "免费额度剩余",
    limits:
      "免费额度（滚动窗口，同时计）：5 小时 30,000、一天 100,000、一周 300,000 token。生图每张扣 5,000。",
    termsLink: "服务条款",
    aigcLink: "AIGC 使用规范（底层模型）",
    privacyLink: "隐私政策",
    styles: [
      { id: "anime", label: "二次元", suffix: "二次元画风，线条干净" },
      { id: "realistic", label: "写实", suffix: "写实摄影，自然光" },
      { id: "watercolor", label: "水彩", suffix: "水彩画，晕染柔和" },
      { id: "pixel", label: "像素", suffix: "像素画，复古游戏风" },
      { id: "landscape", label: "风景", suffix: "风景画，宽幅构图" },
      { id: "cyber", label: "赛博朋克", suffix: "赛博朋克，霓虹夜色" },
      { id: "ink", label: "水墨", suffix: "中国水墨画" },
      { id: "poster", label: "海报", suffix: "极简海报风，色块大胆" },
    ],
    ideas: [
      {
        tag: "场景",
        title: "黄昏灯塔",

        image: "/images/draw-ideas/lighthouse.webp",
        prompt: "黄昏海边的灯塔，礁石和海浪，窗户透出暖光",
      },
      {
        tag: "场景",
        title: "雨夜老街",

        image: "/images/draw-ideas/rainy-street.webp",
        prompt: "雨夜的老街，湿石板反光，一个人撑伞走过",
      },
      {
        tag: "动物",
        title: "窗边的猫",

        image: "/images/draw-ideas/window-cat.webp",
        prompt: "橘猫坐在窗边看雨，屋里暖光，很安静",
      },
      {
        tag: "风景",
        title: "云海日出",

        image: "/images/draw-ideas/cloud-sea.webp",
        prompt: "日出时云海之上的山峰，松树剪影",
      },
      {
        tag: "城市",
        title: "霓虹小巷",

        image: "/images/draw-ideas/neon-alley.webp",
        prompt: "未来城市的霓虹小巷，蒸汽升起，行人撑伞",
      },
      {
        tag: "美食",
        title: "深夜拉面摊",

        image: "/images/draw-ideas/ramen-stall.webp",
        prompt: "深夜拉面摊，碗上冒着热气，灯笼暖光",
      },
      {
        tag: "太空",
        title: "小星球",

        image: "/images/draw-ideas/small-planet.webp",
        prompt: "一颗小星球，上面一栋房子一棵树，周围星星和光环",
      },
      {
        tag: "季节",
        title: "初雪村庄",

        image: "/images/draw-ideas/first-snow.webp",
        prompt: "初雪落在安静的村庄，烟囱冒烟，雪地有脚印",
      },
    ],
  };
}
