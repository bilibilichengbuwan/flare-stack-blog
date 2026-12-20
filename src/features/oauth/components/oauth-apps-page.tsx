import { useCallback, useEffect, useState } from "react";
import { AdminPage } from "@/components/admin/admin-page";
import { Button } from "@/components/ui/button";
import { getLocale } from "@/paraglide/runtime";

interface OAuthApp {
  clientId: string;
  name: string;
  iconUrl: string | null;
  description: string | null;
  redirectUris: Array<string>;
  scopes: string;
  isPublic: boolean;
  hasSecret: boolean;
  ownerUserId: string | null;
  status: "pending" | "approved" | "rejected";
  disabled: boolean;
  planSuspended: boolean;
  grantUsers: number;
}

interface ScopeDef {
  id: string;
  title: string;
  desc: string;
}

const COPY = {
  zh: {
    title: "OAuth 应用",
    description:
      "用博客账号登录的应用。禁用后立即拒绝授权与刷新；删除会撤销该应用全部令牌。普通用户创建暂未开放，表结构已预留 owner 与审核状态。",
    create: "新建应用",
    edit: "编辑",
    save: "保存",
    cancel: "取消",
    disable: "禁用",
    enable: "启用",
    remove: "删除",
    rotate: "重置 Secret",
    users: (n: number) => `${n} 位授权用户`,
    publicClient: "公开客户端（PKCE）",
    confidential: "机密客户端（PKCE + Secret）",
    disabled: "已禁用",
    planSuspended: "订阅到期已停用（续费自动恢复）",
    pending: "待审核",
    rejected: "已拒绝",
    approved: "已通过",
    secretOnce: "Client Secret 只显示这一次，马上保存：",
    loadFailed: "读取失败，请重试。",
    retry: "重试",
    confirmDelete: (name: string) =>
      `删除应用「${name}」？它的全部授权和令牌会被撤销。`,
    fields: {
      clientId: "client_id（小写字母、数字、连字符，创建后不可改）",
      name: "应用名称",
      iconUrl: "图标 https 链接（可空）",
      description: "简介（可空）",
      redirectUris: "回调地址（每行一个，精确匹配）",
      scopes: "权限",
      isPublic: "公开客户端（仅 PKCE，无 Secret）",
      status: "审核状态",
    },
  },
  en: {
    title: "OAuth apps",
    description:
      "Apps that sign in with the blog account. Disabling refuses authorization and refresh at once; deleting revokes every token. User-created apps are not open yet; owner and review status are reserved in the schema.",
    create: "New app",
    edit: "Edit",
    save: "Save",
    cancel: "Cancel",
    disable: "Disable",
    enable: "Enable",
    remove: "Delete",
    rotate: "Rotate secret",
    users: (n: number) => `${n} authorized users`,
    publicClient: "Public client (PKCE)",
    confidential: "Confidential client (PKCE + secret)",
    disabled: "Disabled",
    planSuspended: "Suspended: owner plan expired (auto-restores on renewal)",
    pending: "Pending review",
    rejected: "Rejected",
    approved: "Approved",
    secretOnce: "Client secret, shown once only — save it now:",
    loadFailed: "Could not load. Please retry.",
    retry: "Retry",
    confirmDelete: (name: string) =>
      `Delete app "${name}"? All its grants and tokens will be revoked.`,
    fields: {
      clientId: "client_id (lowercase, digits, hyphens; immutable)",
      name: "App name",
      iconUrl: "Icon https URL (optional)",
      description: "Description (optional)",
      redirectUris: "Redirect URIs (one per line, exact match)",
      scopes: "Scopes",
      isPublic: "Public client (PKCE only, no secret)",
      status: "Review status",
    },
  },
};

interface Draft {
  clientId: string;
  name: string;
  iconUrl: string;
  description: string;
  redirectUris: string;
  scopes: Array<string>;
  isPublic: boolean;
  status: string;
}

const EMPTY_DRAFT: Draft = {
  clientId: "",
  name: "",
  iconUrl: "",
  description: "",
  redirectUris: "",
  scopes: ["profile"],
  isPublic: true,
  status: "approved",
};

async function callApi(
  method: string,
  body?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await fetch("/api/admin/oauth-apps", {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!response.ok) {
    throw new Error(
      typeof data.error === "string" ? data.error : `http ${response.status}`,
    );
  }
  return data;
}

/** Admin OAuth application registry: create/edit/disable/delete apps. */
export function OAuthAppsPage() {
  const copy = COPY[getLocale() === "en" ? "en" : "zh"];
  const [apps, setApps] = useState<Array<OAuthApp> | null>(null);
  const [scopeDefs, setScopeDefs] = useState<Array<ScopeDef>>([]);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const data = await callApi("GET");
      setApps((data.apps as Array<OAuthApp>) ?? []);
      setScopeDefs((data.availableScopes as Array<ScopeDef>) ?? []);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (fn: () => Promise<Record<string, unknown>>) => {
    setBusy(true);
    setError(null);
    try {
      const data = await fn();
      if (typeof data.clientSecret === "string") {
        setSecret(data.clientSecret);
      }
      setDraft(null);
      setEditingId(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (!draft) return;
    const payload = {
      clientId: draft.clientId.trim(),
      name: draft.name.trim(),
      iconUrl: draft.iconUrl.trim() || null,
      description: draft.description.trim() || null,
      redirectUris: draft.redirectUris
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean),
      scopes: draft.scopes,
      isPublic: draft.isPublic,
      status: draft.status,
    };
    void act(() => callApi(editingId ? "PATCH" : "POST", payload));
  };

  const startEdit = (app: OAuthApp) => {
    setEditingId(app.clientId);
    setSecret(null);
    setDraft({
      clientId: app.clientId,
      name: app.name,
      iconUrl: app.iconUrl ?? "",
      description: app.description ?? "",
      redirectUris: app.redirectUris.join("\n"),
      scopes: app.scopes.split(" ").filter(Boolean),
      isPublic: app.isPublic,
      status: app.status,
    });
  };

  const inputStyle = {
    width: "100%",
    padding: "8px 10px",
    borderRadius: 8,
    border: "1px solid var(--border, #ddd)",
    background: "transparent",
    color: "inherit",
  } as const;

  return (
    <AdminPage
      title={copy.title}
      count={apps ? apps.length : "—"}
      description={copy.description}
      body="list"
    >
      {secret && (
        <p role="alert" style={{ wordBreak: "break-all" }}>
          {copy.secretOnce} <code>{secret}</code>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {failed && (
        <p>
          {copy.loadFailed}{" "}
          <Button variant="text" onClick={() => void load()}>
            {copy.retry}
          </Button>
        </p>
      )}
      {!draft && (
        <p>
          <Button
            onClick={() => {
              setEditingId(null);
              setSecret(null);
              setDraft({ ...EMPTY_DRAFT });
            }}
          >
            {copy.create}
          </Button>
        </p>
      )}
      {draft && (
        <div
          style={{
            display: "grid",
            gap: 10,
            maxWidth: 560,
            marginBottom: 24,
          }}
        >
          <label>
            {copy.fields.clientId}
            <input
              style={inputStyle}
              value={draft.clientId}
              disabled={Boolean(editingId)}
              onChange={(e) => setDraft({ ...draft, clientId: e.target.value })}
            />
          </label>
          <label>
            {copy.fields.name}
            <input
              style={inputStyle}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label>
            {copy.fields.iconUrl}
            <input
              style={inputStyle}
              value={draft.iconUrl}
              onChange={(e) => setDraft({ ...draft, iconUrl: e.target.value })}
            />
          </label>
          <label>
            {copy.fields.description}
            <input
              style={inputStyle}
              value={draft.description}
              onChange={(e) =>
                setDraft({ ...draft, description: e.target.value })
              }
            />
          </label>
          <label>
            {copy.fields.redirectUris}
            <textarea
              style={inputStyle}
              rows={3}
              value={draft.redirectUris}
              onChange={(e) =>
                setDraft({ ...draft, redirectUris: e.target.value })
              }
            />
          </label>
          <fieldset>
            <legend>{copy.fields.scopes}</legend>
            {scopeDefs.map((scope) => (
              <label key={scope.id} style={{ display: "block" }}>
                <input
                  type="checkbox"
                  checked={draft.scopes.includes(scope.id)}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      scopes: e.target.checked
                        ? [...draft.scopes, scope.id]
                        : draft.scopes.filter((s) => s !== scope.id),
                    })
                  }
                />{" "}
                {scope.id} — {scope.title}
              </label>
            ))}
          </fieldset>
          <label>
            <input
              type="checkbox"
              checked={draft.isPublic}
              onChange={(e) =>
                setDraft({ ...draft, isPublic: e.target.checked })
              }
            />{" "}
            {copy.fields.isPublic}
          </label>
          <label>
            {copy.fields.status}
            <select
              style={inputStyle}
              value={draft.status}
              onChange={(e) => setDraft({ ...draft, status: e.target.value })}
            >
              <option value="approved">{copy.approved}</option>
              <option value="pending">{copy.pending}</option>
              <option value="rejected">{copy.rejected}</option>
            </select>
          </label>
          <div style={{ display: "flex", gap: 10 }}>
            <Button disabled={busy} onClick={save}>
              {copy.save}
            </Button>
            <Button
              variant="plain"
              onClick={() => {
                setDraft(null);
                setEditingId(null);
              }}
            >
              {copy.cancel}
            </Button>
          </div>
        </div>
      )}
      <div style={{ display: "grid", gap: 12 }}>
        {(apps ?? []).map((app) => (
          <div
            key={app.clientId}
            style={{
              display: "flex",
              gap: 12,
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            {app.iconUrl && (
              <img
                src={app.iconUrl}
                alt=""
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 8,
                  objectFit: "cover",
                }}
              />
            )}
            <div style={{ flex: "1 1 260px" }}>
              <div>
                <b>{app.name}</b> <code>{app.clientId}</code>
                {app.disabled && <> · {copy.disabled}</>}
                {app.planSuspended && <> · {copy.planSuspended}</>}
                {app.status !== "approved" && (
                  <>
                    {" "}
                    · {app.status === "pending" ? copy.pending : copy.rejected}
                  </>
                )}
              </div>
              <div>
                {app.isPublic ? copy.publicClient : copy.confidential} ·{" "}
                {app.scopes} · {copy.users(app.grantUsers)}
              </div>
              <div style={{ wordBreak: "break-all" }}>
                {app.redirectUris.join("  ")}
              </div>
            </div>
            <Button
              variant="plain"
              disabled={busy}
              onClick={() => startEdit(app)}
            >
              {copy.edit}
            </Button>
            {!app.isPublic && (
              <Button
                variant="plain"
                disabled={busy}
                onClick={() =>
                  void act(() =>
                    callApi("PATCH", {
                      clientId: app.clientId,
                      rotateSecret: true,
                    }),
                  )
                }
              >
                {copy.rotate}
              </Button>
            )}
            <Button
              variant="plain"
              disabled={busy}
              onClick={() =>
                void act(() =>
                  callApi("PATCH", {
                    clientId: app.clientId,
                    disabled: !app.disabled,
                  }),
                )
              }
            >
              {app.disabled ? copy.enable : copy.disable}
            </Button>
            <Button
              variant="plain"
              tone="danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm(copy.confirmDelete(app.name))) {
                  void act(() => callApi("DELETE", { clientId: app.clientId }));
                }
              }}
            >
              {copy.remove}
            </Button>
          </div>
        ))}
      </div>
    </AdminPage>
  );
}
