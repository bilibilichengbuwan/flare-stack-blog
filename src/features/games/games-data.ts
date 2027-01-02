/**
 * Mini-game registry for /games. Adding a game is one entry here plus
 * its single-file HTML under public/play/. The list page, the game
 * page and the sitemap all read from this list.
 *
 * The file lives outside /games/ on purpose: Cloudflare assets serve
 * public/games/<slug>.html at the clean URL /games/<slug>, shadowing
 * the game page route. `file` is that clean URL (no .html), e.g.
 * public/play/niwan.html is played at /play/niwan.
 */
export interface GameEntry {
  slug: string;
  /** Clean URL of the static single-file game under public/play/. */
  file: string;
  /** Card visual: two-stop backdrop + short mark, no image asset needed. */
  art: { from: string; to: string; mark: string };
  zh: { name: string; line: string; controls: string };
  en: { name: string; line: string; controls: string };
}

export const GAMES: Array<GameEntry> = [
  {
    slug: "niwan",
    file: "/play/niwan",
    art: { from: "#2a1b5e", to: "#ff4fa3", mark: "霓湾" },
    zh: {
      name: "霓湾狂飙",
      line: "大地图警匪追逐。抢车跑单，星越高阿sir 追得越凶。",
      controls: "键盘 WASD / 方向键，手机触屏摇杆。",
    },
    en: {
      name: "Neon Bay Rush",
      line: "Big-map police chase. Steal cars, run deliveries; more stars, more cops.",
      controls: "WASD / arrow keys, or the touch joystick on phones.",
    },
  },
  {
    slug: "starlane",
    file: "/play/starlane",
    art: { from: "#07080a", to: "#16303a", mark: "星澜" },
    zh: {
      name: "星澜突击",
      line: "驾驶战机穿过星流，击破一波波无人机，拾取多重、护盾与加速。",
      controls: "WASD / 方向键或鼠标移动，手机拖动飞船，自动瞄准射击。",
    },
    en: {
      name: "Starlane Assault",
      line: "Pilot through the starflow, break waves of drones, grab multishot, shield and boost.",
      controls: "WASD / arrows or mouse; drag the ship on phones. Auto-aim fires for you.",
    },
  },
];

export function gameBySlug(slug: string): GameEntry | undefined {
  return GAMES.find((game) => game.slug === slug);
}

const ZH = {
  eyebrow: "Games",
  headline: "小游戏。点开就玩。",
  lede: "不用下载，不用登录。浏览器里直接开。",
  play: "开始玩",
  back: "全部游戏",
  fullscreen: "全屏",
  openDirect: "单独打开",
  notFound: "这个游戏不存在。",
  footNote: "游戏是单文件 HTML，键盘和触屏都能玩。",
  byAuthor: (author: string) => `作者 ${author}`,
  submitTitle: "发布你的游戏",
  submitLine: "单文件 HTML，最大 2MB。审核通过后出现在这里。",
  submitName: "游戏名",
  submitIntro: "一句话介绍",
  submitFile: "选择 HTML 文件",
  submitBtn: "提交审核",
  submitting: "审核中…",
  loginToSubmit: "登录后发布",
  myGames: "我的游戏",
  statusPending: "审核中",
  statusApproved: "已发布",
  statusRejected: "未通过",
  statusRemoved: "已下架",
  deleteGame: "删除",
  controlsUser: "作者提供的单文件 HTML 游戏。",
};

const EN: typeof ZH = {
  eyebrow: "Games",
  headline: "Mini games. Tap and play.",
  lede: "No download, no login. Runs right in the browser.",
  play: "Play",
  back: "All games",
  fullscreen: "Fullscreen",
  openDirect: "Open directly",
  notFound: "This game does not exist.",
  footNote: "Each game is a single HTML file. Keyboard and touch both work.",
  byAuthor: (author: string) => `by ${author}`,
  submitTitle: "Publish your game",
  submitLine: "One HTML file, up to 2MB. It appears here after review.",
  submitName: "Game name",
  submitIntro: "One-line intro",
  submitFile: "Choose HTML file",
  submitBtn: "Submit for review",
  submitting: "Reviewing…",
  loginToSubmit: "Log in to publish",
  myGames: "My games",
  statusPending: "In review",
  statusApproved: "Published",
  statusRejected: "Rejected",
  statusRemoved: "Removed",
  deleteGame: "Delete",
  controlsUser: "A single-file HTML game from its author.",
};

export function gamesCopy(locale: string) {
  return locale === "en" ? EN : ZH;
}

export function gameText(game: GameEntry, locale: string) {
  return locale === "en" ? game.en : game.zh;
}
