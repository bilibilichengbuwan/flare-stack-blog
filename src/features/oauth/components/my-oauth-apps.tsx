import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { getLocale } from "@/paraglide/runtime";
import "./my-oauth-apps.css";

interface MyApp {
  clientId: string;
  name: string;
  description: string | null;
  redirectUris: string[];
  scopes: string;
  isPublic: boolean;
  hasSecret: boolean;
  status: "pending" | "approved" | "rejected";
  disabled: boolean;
  planSuspended: boolean;
}

interface AppsData {
  apps: MyApp[];
  plan: "free" | "go" | "plus" | "pro";
  allowance: number | null;
  used: number;
  availableScopes: Array<{ id: string; title: string; desc: string }>;
}

const ZH = {
  title: "我的 OAuth 应用",
  desc: (used: number, allowance: number | null) =>
    allowance === null
      ? `已创建 ${used} 个，当前套餐不限个数。新应用先经管理员审核，通过后才能用于登录。`
      : allowance === 0
        ? "免费版不能创建 OAuth 应用。升级 Plus 可创建 2 个，Pro 不限个数。"
        : `已创建 ${used} / ${allowance} 个。新应用先经管理员审核，通过后才能用于登录。`,
  upgrade: "查看订阅",
  create: "创建应用",
  name: "应用名称",
  clientId: "client_id（小写字母、数字、连字符）",
  redirectUris: "回调地址（一行一个，https 或应用 scheme）",
  scopes: "权限",
  confidential: "机密客户端（需要 client secret）",
  submit: "提交创建",
  cancel: "取消",
  statusPending: "待审核",
  statusApproved: "已通过",
  statusRejected: "未通过",
  disabled: "已禁用",
  planSuspended: "订阅到期已停用",
  planSuspendedHint:
    "订阅到期（宽限期已过）或降级超额，应用已停用，授权和令牌暂时失效。续费或升级后自动恢复，不用重新创建。",
  disable: "禁用",
  enable: "启用",
  remove: "删除",
  removeConfirm: "确定删除这个应用吗？它的全部授权和令牌会立即失效。",
  secretOnce: "client secret 只显示这一次，存好它：",
  loadFailed: "应用列表没加载出来。",
  retry: "重试",
  empty: "还没有创建应用。",
};

const EN: typeof ZH = {
  title: "My OAuth apps",
  desc: (used, allowance) =>
    allowance === null
      ? `${used} created; your plan has no limit. New apps are reviewed by the admin before they can sign users in.`
      : allowance === 0
        ? "Free cannot create OAuth apps. Plus allows 2, Pro is unlimited."
        : `${used} / ${allowance} created. New apps are reviewed by the admin before they can sign users in.`,
  upgrade: "See pricing",
  create: "Create app",
  name: "App name",
  clientId: "client_id (lowercase letters, digits, hyphens)",
  redirectUris: "Redirect URIs (one per line, https or app scheme)",
  scopes: "Scopes",
  confidential: "Confidential client (needs a client secret)",
  submit: "Create",
  cancel: "Cancel",
  statusPending: "Pending review",
  statusApproved: "Approved",
  statusRejected: "Rejected",
  disabled: "Disabled",
  planSuspended: "Suspended (plan expired)",
  planSuspendedHint:
    "Your subscription lapsed (grace period over) or a downgrade left this app over the limit, so it is suspended and its tokens are paused. Renewing or upgrading restores it automatically.",
  disable: "Disable",
  enable: "Enable",
  remove: "Delete",
  removeConfirm:
    "Delete this app? All of its grants and tokens stop working at once.",
  secretOnce: "The client secret is shown only once — store it now:",
  loadFailed: "Failed to load your apps.",
  retry: "Retry",
  empty: "No apps yet.",
};

/** Own OAuth apps on the account page (subscription benefit). */
export function MyOAuthApps() {
  const copy = getLocale() === "en" ? EN : ZH;
  const [data, setData] = useState<AppsData | null>(null);
  const [failed, setFailed] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [secret, setSecret] = useState("");
  const [confirmDelete, setConfirmDelete] = useState("");

  const [name, setName] = useState("");
  const [clientId, setClientId] = useState("");
  const [redirectUris, setRedirectUris] = useState("");
  const [scopes, setScopes] = useState<string[]>([]);
  const [confidential, setConfidential] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const response = await fetch("/api/oauth/apps", {
        headers: { accept: "application/json" },
      });
      if (!response.ok) throw new Error(`http ${response.status}`);
      setData((await response.json()) as AppsData);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(init: RequestInit, path = "/api/oauth/apps") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(path, {
        headers: { "content-type": "application/json" },
        ...init,
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        clientSecret?: string;
      };
      if (!response.ok) {
        setError(body.error ?? copy.loadFailed);
        return false;
      }
      if (body.clientSecret) setSecret(body.clientSecret);
      await load();
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    const ok = await act({
      method: "POST",
      body: JSON.stringify({
        name: name.trim(),
        clientId: clientId.trim(),
        redirectUris: redirectUris
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
        scopes,
        isPublic: !confidential,
      }),
    });
    if (ok) {
      setShowForm(false);
      setName("");
      setClientId("");
      setRedirectUris("");
      setScopes([]);
      setConfidential(false);
    }
  }

  const canCreate =
    data !== null && (data.allowance === null || data.used < data.allowance);
  const statusLabel = (app: MyApp) =>
    app.planSuspended
      ? copy.planSuspended
      : app.disabled
        ? copy.disabled
        : app.status === "approved"
          ? copy.statusApproved
          : app.status === "pending"
            ? copy.statusPending
            : copy.statusRejected;

  return (
    <section className="account-setting">
      <div className="account-setting-row account-devices-head">
        <div>
          <h2>{copy.title}</h2>
          <p>{data ? copy.desc(data.used, data.allowance) : "…"}</p>
        </div>
        {data &&
        (data.allowance === 0 || data.apps.some((a) => a.planSuspended)) ? (
          <a href="/pricing">{copy.upgrade}</a>
        ) : canCreate && !showForm ? (
          <Button variant="text" onClick={() => setShowForm(true)}>
            {copy.create}
          </Button>
        ) : null}
      </div>
      <div className="account-devices">
        {failed && (
          <p>
            {copy.loadFailed}{" "}
            <Button variant="text" onClick={() => void load()}>
              {copy.retry}
            </Button>
          </p>
        )}
        {secret ? (
          <p className="my-oauth-secret">
            {copy.secretOnce} <code>{secret}</code>
          </p>
        ) : null}
        {error ? <p className="my-oauth-error">{error}</p> : null}
        {showForm && data ? (
          <div className="my-oauth-form">
            <label>
              {copy.name}
              <Input
                value={name}
                maxLength={60}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label>
              {copy.clientId}
              <Input
                value={clientId}
                maxLength={64}
                onChange={(event) => setClientId(event.target.value)}
                placeholder="my-app"
              />
            </label>
            <label>
              {copy.redirectUris}
              <Textarea
                value={redirectUris}
                rows={3}
                onChange={(event) => setRedirectUris(event.target.value)}
                placeholder="https://example.com/oauth/callback"
              />
            </label>
            <fieldset>
              <legend>{copy.scopes}</legend>
              {data.availableScopes.map((scope) => (
                <label key={scope.id} className="my-oauth-scope">
                  <Input
                    type="checkbox"
                    checked={scopes.includes(scope.id)}
                    onChange={(event) =>
                      setScopes(
                        event.target.checked
                          ? [...scopes, scope.id]
                          : scopes.filter((id) => id !== scope.id),
                      )
                    }
                  />
                  {scope.title}（{scope.id}）— {scope.desc}
                </label>
              ))}
            </fieldset>
            <label className="my-oauth-scope">
              <Input
                type="checkbox"
                checked={confidential}
                onChange={(event) => setConfidential(event.target.checked)}
              />
              {copy.confidential}
            </label>
            <div className="my-oauth-actions">
              <Button onClick={() => void create()} disabled={busy}>
                {copy.submit}
              </Button>
              <Button
                variant="plain"
                onClick={() => setShowForm(false)}
                disabled={busy}
              >
                {copy.cancel}
              </Button>
            </div>
          </div>
        ) : null}
        {data && data.apps.length === 0 && !showForm ? (
          <p>{copy.empty}</p>
        ) : null}
        {data?.apps.map((app) => (
          <div className="account-device-row" key={app.clientId}>
            <div>
              <div className="account-device-name">
                {app.name} · {statusLabel(app)}
              </div>
              <p>
                {app.clientId} · {app.scopes} · {app.redirectUris.join("、")}
              </p>
              {app.planSuspended ? <p>{copy.planSuspendedHint}</p> : null}
            </div>
            <span className="my-oauth-actions">
              <Button
                variant="plain"
                disabled={busy}
                onClick={() =>
                  void act({
                    method: "PATCH",
                    body: JSON.stringify({
                      clientId: app.clientId,
                      disabled: !app.disabled,
                    }),
                  })
                }
              >
                {app.disabled ? copy.enable : copy.disable}
              </Button>
              {confirmDelete === app.clientId ? (
                <Button
                  variant="plain"
                  tone="danger"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      { method: "DELETE", body: JSON.stringify({}) },
                      `/api/oauth/apps?clientId=${encodeURIComponent(app.clientId)}`,
                    ).then(() => setConfirmDelete(""))
                  }
                >
                  {copy.removeConfirm}
                </Button>
              ) : (
                <Button
                  variant="plain"
                  tone="danger"
                  disabled={busy}
                  onClick={() => setConfirmDelete(app.clientId)}
                >
                  {copy.remove}
                </Button>
              )}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
