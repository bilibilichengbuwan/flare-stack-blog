/**
 * One-click WordPress install input. The package itself never
 * passes through the publish path (2800 files / ~70MB vs the
 * 200-file plan caps): the origin installs the official zh_CN
 * package directly after checksum verification. Only the site
 * title and the WP admin account come from the user, validated
 * here and again on the origin.
 */
export interface WpInstallInput {
  title: string;
  adminUser: string;
  adminEmail: string;
  adminPassword: string;
}

const ADMIN_USER_RE = /^[A-Za-z0-9_.-]{1,60}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseWpInstall(
  body: Record<string, unknown>,
): WpInstallInput | string {
  const title =
    typeof body.title === "string"
      ? body.title
          // eslint-disable-next-line no-control-regex
          .replace(/[\u0000-\u001f\u007f]/g, " ")
          .trim()
          .slice(0, 80)
      : "";
  const adminUser =
    typeof body.adminUser === "string" ? body.adminUser.trim() : "";
  if (!ADMIN_USER_RE.test(adminUser)) {
    return "WordPress 管理员用户名只能用字母、数字和 _ . -，1-60 个字符。";
  }
  const adminEmail =
    typeof body.adminEmail === "string" ? body.adminEmail.trim() : "";
  if (adminEmail.length > 100 || !EMAIL_RE.test(adminEmail)) {
    return "WordPress 管理员邮箱格式不对。";
  }
  const adminPassword =
    typeof body.adminPassword === "string" ? body.adminPassword : "";
  if (adminPassword.length < 8 || adminPassword.length > 128) {
    return "WordPress 管理员密码至少 8 位。";
  }
  return {
    title: title || "我的博客",
    adminUser,
    adminEmail,
    adminPassword,
  };
}
