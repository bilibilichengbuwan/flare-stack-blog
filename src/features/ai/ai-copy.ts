/** Copy for the /ai page, by locale (same pattern as the privacy page). */
export function aiCopy(locale: string) {
  if (locale === "en") {
    return {
      title: "Free AI",
      intro:
        "Chat and image generation, free to use here. Models run on NVIDIA NIM with Cloudflare Workers AI as fallback; the reply names the model that actually answered.",
      chatTab: "Chat",
      imageTab: "Image",
      chatPlaceholder: "Ask something…",
      send: "Send",
      clear: "Clear",
      thinking: "Thinking…",
      chatEmpty: "Nothing yet. Ask the first question below.",
      imagePlaceholder:
        "Describe the image, e.g. a lighthouse at dusk, watercolor",
      generate: "Generate",
      generating: "Generating…",
      download: "Download",
      imageEmpty: "No image yet. Describe one and generate it.",
      limits:
        "Limits per visitor: chat 6/min, 30/day; images 2/min, 10/day. Nothing is stored on the server.",
      failed: "That failed. Try again in a bit.",
    };
  }
  return {
    title: "免费 AI",
    intro:
      "在线对话和生图，免费使用。模型优先走 NVIDIA NIM，忙不过来时自动切 Cloudflare Workers AI，回复下面会标实际用的模型。",
    chatTab: "对话",
    imageTab: "生图",
    chatPlaceholder: "问点什么…",
    send: "发送",
    clear: "清空",
    thinking: "想一想…",
    chatEmpty: "还没聊。先在下面问第一句。",
    imagePlaceholder: "描述想画的图，比如：黄昏的灯塔，水彩风格",
    generate: "生成",
    generating: "生成中…",
    download: "下载图片",
    imageEmpty: "还没生成。描述一下，点生成。",
    limits:
      "每人限额：对话每分钟 6 条、每天 30 条；生图每分钟 2 张、每天 10 张。对话不存服务器，刷新就没了。",
    failed: "没成功，过会儿再试。",
  };
}
