/**
 * Copy for the free SSL page (/ssl), merged from the standalone freessl
 * site. Chinese first, English mirror; plain product language, no hype.
 */
const ZH = {
  title: "免费 SSL 证书",
  intro:
    "给自己的域名申请免费 DV 证书，Let's Encrypt 签发，支持通配符。私钥在你的浏览器里生成，验证域名所有权后几分钟签发，证书和私钥都能下载。用博客账号登录即可，不用再注册别的账号。",
  facts: [
    ["90 天", "证书有效期，到期前可续期"],
    ["通配符", "*.example.com 也能签"],
    ["10 个域名", "一张证书最多带 10 个"],
    ["每天 10 单", "每人每天的申请上限"],
  ] as Array<[string, string]>,
  loginFirst: "登录后申请",
  loginHint: "申请、查看和下载证书都需要登录，复用博客账号。",
  step1: "填写信息",
  step2: "验证域名",
  step3: "签发完成",
  domainsLabel: "域名（一行一个，最多 10 个）",
  domainsHint:
    "如 example.com、www.example.com，通配符写 *.example.com。域名要先解析好，验证时 CA 会来查。",
  domainsPlaceholder: "example.com\nwww.example.com",
  caLabel: "颁发机构",
  caUnavailable: "（暂不可用）",
  methodLabel: "验证方式",
  methodDns: "DNS 验证（推荐，支持通配符）",
  methodHttp: "HTTP 文件验证",
  keyTypeLabel: "密钥类型",
  keyEc: "ECC P-256（推荐）",
  keyRsa: "RSA 2048",
  saveKey:
    "在服务器加密保存私钥，之后换设备也能在「我的证书」里重新下载（不勾选则私钥只保存在本浏览器，丢了只能重新申请）",
  submit: "提交申请",
  submitting: "正在生成密钥并下单…",
  formErrorDomains: "请至少填写一个域名。",
  formErrorWildcard: "通配符域名只能用 DNS 验证。",
  verifyTitle: "按下面做，验证域名是你的",
  verifyDnsHint:
    "到域名 DNS 服务商处添加 TXT 记录，生效后点「我已添加，开始验证」。记录名和值原样复制，不要改。",
  verifyHttpHint:
    "在域名对应的网站根目录下放验证文件，内容原样复制，确认能通过网址打开后点「我已放置，开始验证」。",
  txtName: "记录名（主机记录）",
  txtValue: "记录值",
  fileUrl: "文件网址",
  fileContent: "文件内容",
  copy: "复制",
  copied: "已复制",
  checkNow: "开始验证",
  checking: "验证中，CA 正在查…",
  autoCheckHint: "页面开着会自动轮询，签发成功会直接跳到下一步。",
  challengeStatus: (status: string) =>
    ({
      pending: "待验证",
      processing: "验证中",
      valid: "已通过",
      invalid: "未通过",
    })[status] ?? status,
  backToForm: "重新填写",
  doneTitle: "证书签发成功",
  metaDomains: "域名",
  metaCa: "颁发机构",
  metaKeyType: "密钥类型",
  metaIssued: "签发时间",
  metaExpires: "到期时间",
  daysLeft: (days: number) => `剩余约 ${days} 天`,
  expired: "已到期",
  downloadCert: "下载证书 fullchain.pem",
  downloadKey: "下载私钥 private.pem",
  downloadZip: "打包下载 ZIP",
  keyNotSaved: "私钥未保存在服务器，本浏览器里也没有，无法下载。",
  newOrder: "再申请一张",
  deployTitle: "部署到服务器",
  deployNginx:
    "把两个文件传到服务器，改好 Nginx 配置后执行 nginx -s reload 生效。",
  deployApache: "改好 Apache 配置后重启 Apache 生效。",
  deployCaddy: "在 Caddyfile 的站点块里加这一行，执行 caddy reload 生效。",
  deployBt:
    "宝塔面板 → 网站 → 设置 → SSL → 其他证书：fullchain.pem 的内容粘贴到「证书」框，private.pem 的内容粘贴到「密钥」框，保存即可。",
  myCerts: "我的证书",
  myEmpty: "还没有申请过证书，填上面的表单申请第一张。",
  statusPending: "待验证",
  statusProcessing: "签发中",
  statusIssued: "已签发",
  statusInvalid: "验证失败",
  statusGone: "已清理",
  createdAt: "申请于",
  expiresAt: "到期",
  resume: "继续验证",
  renew: "续期",
  renewHint: "续期就是按原配置重新申请一张，域名要再验证一次。",
  remove: "删除",
  removeConfirm: "确定删除这条记录吗？证书文件会一起删掉，不能恢复。",
  confirmRemove: "确认删除",
  cancel: "取消",
  loadError: "加载失败，刷新页面再试。",
  claimTitle: "发现你旧设备上的证书",
  claimHint:
    "这些证书是以前在 freessl 独立站用这台浏览器申请的。确认后会移到你的博客账号下，之后在这里下载和续期。",
  claimConfirm: "认领到我的账号",
  claimClaiming: "认领中…",
  claimDone: (n: number) => `已认领 ${n} 张证书，在「我的证书」里查看。`,
  claimLoginHint: "发现你旧设备上的证书，登录博客账号后就能认领到自己名下。",
  faqTitle: "常见问题",
  faq: [
    [
      "证书有效期多久？怎么续期？",
      "Let's Encrypt 免费证书是 90 天（计划 2027 年起缩短）。到期前在「我的证书」里点续期，重新验证域名即可签发新证书，建议提前两周续。以前签的 ZeroSSL 证书可继续查看和下载，续期时改走 Let's Encrypt。",
    ],
    [
      "我能拿到什么文件？",
      "fullchain.pem（证书链）和 private.pem（私钥），也可以打包成 ZIP。私钥在浏览器本地生成，勾选保存时服务器只存加密后的副本。",
    ],
    [
      "DNS 验证和 HTTP 验证怎么选？",
      "通配符域名只能用 DNS 验证。普通域名两种都可以：DNS 验证加一条 TXT 记录，HTTP 验证在网站根目录放一个文件。域名还没解析到服务器时用 DNS 验证。",
    ],
    [
      "以前在 freessl 独立站申请的证书呢？",
      "老站已经关了，以前的证书都迁到了这里，登录原账号在「我的证书」里照常下载和续期。",
    ],
  ] as Array<[string, string]>,
};

export type SslCopy = typeof ZH;

const EN: SslCopy = {
  title: "Free SSL Certificates",
  intro:
    "Get a free DV certificate for your own domain, issued by Let's Encrypt, wildcards included. The private key is generated in your browser; once you prove domain ownership the certificate is issued within minutes, ready to download with its key. Your blog account is all you need.",
  facts: [
    ["90 days", "Certificate lifetime, renewable"],
    ["Wildcard", "*.example.com works too"],
    ["10 domains", "Per certificate"],
    ["10 / day", "Orders per person per day"],
  ],
  loginFirst: "Sign in to apply",
  loginHint:
    "Applying, viewing and downloading certificates needs a blog account.",
  step1: "Details",
  step2: "Verify domain",
  step3: "Issued",
  domainsLabel: "Domains (one per line, up to 10)",
  domainsHint:
    "For example example.com, www.example.com, or *.example.com for a wildcard. The CA checks the domain during verification.",
  domainsPlaceholder: "example.com\nwww.example.com",
  caLabel: "Certificate authority",
  caUnavailable: " (unavailable)",
  methodLabel: "Verification",
  methodDns: "DNS (recommended, supports wildcards)",
  methodHttp: "HTTP file",
  keyTypeLabel: "Key type",
  keyEc: "ECC P-256 (recommended)",
  keyRsa: "RSA 2048",
  saveKey:
    "Store the private key encrypted on the server so you can download it again from My certificates on any device (otherwise it only lives in this browser; losing it means re-applying)",
  submit: "Apply",
  submitting: "Generating key and placing the order…",
  formErrorDomains: "Enter at least one domain.",
  formErrorWildcard: "Wildcard domains require DNS verification.",
  verifyTitle: "Prove the domain is yours",
  verifyDnsHint:
    "Add the TXT record at your DNS provider, then click Verify. Copy the name and value exactly.",
  verifyHttpHint:
    "Place the verification file in the site's web root with the exact content, make sure the URL opens, then click Verify.",
  txtName: "Record name (host)",
  txtValue: "Record value",
  fileUrl: "File URL",
  fileContent: "File content",
  copy: "Copy",
  copied: "Copied",
  checkNow: "Verify now",
  checking: "Verifying, the CA is checking…",
  autoCheckHint: "This page polls automatically and moves on once issued.",
  challengeStatus: (status: string) =>
    ({
      pending: "Pending",
      processing: "Checking",
      valid: "Passed",
      invalid: "Failed",
    })[status] ?? status,
  backToForm: "Start over",
  doneTitle: "Certificate issued",
  metaDomains: "Domains",
  metaCa: "Authority",
  metaKeyType: "Key type",
  metaIssued: "Issued",
  metaExpires: "Expires",
  daysLeft: (days: number) => `about ${days} days left`,
  expired: "Expired",
  downloadCert: "Download fullchain.pem",
  downloadKey: "Download private.pem",
  downloadZip: "Download ZIP",
  keyNotSaved:
    "The key was not saved on the server and is not in this browser.",
  newOrder: "Apply for another",
  deployTitle: "Deploy it",
  deployNginx:
    "Upload both files, update the Nginx config, then run nginx -s reload.",
  deployApache: "Update the Apache config and restart Apache.",
  deployCaddy:
    "Add this line to the site block in your Caddyfile, then caddy reload.",
  deployBt:
    "BT Panel → Websites → Settings → SSL → Other certificate: paste fullchain.pem into the certificate box and private.pem into the key box, then save.",
  myCerts: "My certificates",
  myEmpty: "No certificates yet. Use the form above for your first one.",
  statusPending: "Pending verification",
  statusProcessing: "Issuing",
  statusIssued: "Issued",
  statusInvalid: "Verification failed",
  statusGone: "Purged",
  createdAt: "Applied",
  expiresAt: "Expires",
  resume: "Continue",
  renew: "Renew",
  renewHint:
    "Renewing re-applies with the same settings; the domain is verified again.",
  remove: "Delete",
  removeConfirm:
    "Delete this record? The certificate files go with it and cannot be restored.",
  confirmRemove: "Delete",
  cancel: "Cancel",
  loadError: "Failed to load. Refresh and try again.",
  claimTitle: "Certificates from your old device",
  claimHint:
    "These were applied for on the old freessl site from this browser. Confirm to move them under your blog account for download and renewal here.",
  claimConfirm: "Claim to my account",
  claimClaiming: "Claiming…",
  claimDone: (n: number) =>
    `Claimed ${n} certificate${n === 1 ? "" : "s"}. Find them under My certificates.`,
  claimLoginHint:
    "Certificates from your old device were found. Sign in to claim them under your account.",
  faqTitle: "FAQ",
  faq: [
    [
      "How long is the certificate valid? How do I renew?",
      "Free Let's Encrypt certificates last 90 days (planned to shorten from 2027). Click Renew under My certificates before expiry; the domain is verified again and a fresh certificate is issued. Two weeks ahead is a good time. Existing ZeroSSL certificates stay viewable and downloadable; renewals switch to Let's Encrypt.",
    ],
    [
      "What files do I get?",
      "fullchain.pem (the certificate chain) and private.pem (the key), or both as a ZIP. The key is generated in your browser; when you opt into saving, the server only stores an encrypted copy.",
    ],
    [
      "DNS or HTTP verification?",
      "Wildcards require DNS. For plain domains either works: DNS adds a TXT record, HTTP places a file in the web root. Use DNS when the domain does not point at a server yet.",
    ],
    [
      "What about certificates from the old freessl site?",
      "The old site is retired and its certificates were migrated here. Sign in with the same account and download or renew them under My certificates.",
    ],
  ],
};

export function sslCopy(locale: string): SslCopy {
  return locale === "en" ? EN : ZH;
}
