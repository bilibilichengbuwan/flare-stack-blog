import { ORPCError } from "@orpc/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Camera,
  KeyRound,
  LogOut,
  Mail,
  MonitorSmartphone,
  Trash2,
  UserRound,
} from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { GithubIcon, GoogleIcon } from "@/components/common/brand-icon";
import { Button, buttonClass } from "@/components/ui/button";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { StatusText } from "@/components/ui/status-text";
import { Switch } from "@/components/ui/switch";
import { refreshSession, resetAuthBoundQueries } from "@/features/auth/queries";
import { AuthorizedDevices } from "@/features/oauth/components/authorized-devices";
import { AiApiKeys } from "@/features/ai/components/ai-api-keys";
import { MyOAuthApps } from "@/features/oauth/components/my-oauth-apps";
import { ThemedPageHeading } from "@/features/theme/components/themed-page-heading";
import { getAuthClient } from "@/lib/auth/auth-client";
import { orpc, orpcClient } from "@/lib/orpc";
import { toast } from "@/lib/toast";
import { m } from "@/paraglide/messages";
import type { useNotificationToggle } from "../hooks/use-notification-toggle";
import type { useProfileForm } from "../hooks/use-profile-form";
import { PasswordSettings } from "./password-settings";
import "./profile-page.css";

// Only an Admin can pick an avatar from the media library, so readers never
// load the picker.
const MediaPicker = lazy(() =>
  import("@/features/media/components/media-library/components").then(
    (mod) => ({ default: mod.MediaPicker }),
  ),
);

interface ProfilePageProps {
  user: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
    role?: string | null;
  };
  profileForm: ReturnType<typeof useProfileForm>;
  notification: ReturnType<typeof useNotificationToggle>;
  logout: () => Promise<void>;
}

type AccountTab = "profile" | "security" | "linked" | "sessions" | "aiapi";

function errorCode(error: unknown): string | null {
  return error instanceof ORPCError ? error.code : null;
}

function formatDate(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString(undefined, {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
}

/** "Chrome · Windows" from a user agent, best effort. */
function deviceName(userAgent: string | null | undefined) {
  const ua = userAgent ?? "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /CriOS|Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return [browser, os].filter(Boolean).join(" · ") || ua.slice(0, 40) || "—";
}

export function ProfilePage({
  user,
  profileForm,
  notification,
  logout,
}: ProfilePageProps) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<AccountTab>("profile");
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [pickingAvatar, setPickingAvatar] = useState(false);
  const pickAvatarRef = useRef<HTMLButtonElement>(null);
  const [editingName, setEditingName] = useState(false);
  const image = profileForm.image;
  const hasCustomAvatar = /^https?:\/\//i.test(image);

  const tabs: { value: AccountTab; label: string }[] = [
    { value: "profile", label: m.account_tab_profile() },
    { value: "security", label: m.account_tab_security() },
    { value: "linked", label: m.account_tab_linked() },
    { value: "sessions", label: m.account_tab_sessions() },
    { value: "aiapi", label: "AI API" },
  ];

  return (
    <section className="account-page fuwari-card-base fuwari-card-standalone">
      <ThemedPageHeading
        title={m.account_title()}
        back={{ to: "/", label: m.account_back() }}
        description={m.account_intro()}
      />
      <div
        className="account-tabs"
        role="tablist"
        aria-label={m.account_title()}
      >
        {tabs.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={tab === item.value}
            className="account-tab"
            data-active={tab === item.value || undefined}
            onClick={() => setTab(item.value)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "profile" && (
        <>
          <div className="account-identity">
            <div className="account-avatar-wrap">
              <div className="account-avatar">
                {hasCustomAvatar && image !== failedImage ? (
                  <img
                    src={image}
                    alt=""
                    onError={() => setFailedImage(image)}
                  />
                ) : (
                  <span aria-hidden>
                    {(user.name.trim()[0] ?? "C").toUpperCase()}
                  </span>
                )}
              </div>
              {user.role === "admin" && (
                <button
                  ref={pickAvatarRef}
                  type="button"
                  className="account-avatar-camera"
                  aria-label={m.account_avatar_pick_media()}
                  onClick={() => setPickingAvatar(true)}
                >
                  <Camera size={14} strokeWidth={1.8} />
                </button>
              )}
            </div>
            <div className="account-identity-text">
              <p className="account-identity-name">{user.name}</p>
              <p className="account-identity-email">{user.email}</p>
            </div>
            <span className="account-uid" aria-label={`UID ${user.id}`}>
              UID {user.id.slice(0, 12)}
            </span>
          </div>

          <h2 className="account-group-title">{m.account_basic_info()}</h2>
          <form onSubmit={profileForm.handleSubmit} noValidate>
            <div className="account-row">
              <span className="account-row-icon">
                <UserRound size={18} strokeWidth={1.7} />
              </span>
              <div className="account-row-main">
                <p className="account-row-label">{m.account_username()}</p>
                {editingName ? (
                  <>
                    <FormField
                      label={m.profile_name()}
                      error={profileForm.errors.name?.message}
                      required
                    >
                      <Input
                        {...profileForm.register("name")}
                        autoComplete="nickname"
                        maxLength={20}
                        autoFocus
                      />
                    </FormField>
                    <FormField
                      label={m.profile_avatar_url()}
                      error={profileForm.errors.image?.message}
                    >
                      <Input
                        {...profileForm.register("image")}
                        type="url"
                        placeholder="https://example.com/avatar.png"
                      />
                    </FormField>
                  </>
                ) : (
                  <p className="account-row-value">{user.name}</p>
                )}
              </div>
              {editingName ? (
                <div className="account-row-actions">
                  <Button
                    type="button"
                    variant="text"
                    onClick={() => setEditingName(false)}
                  >
                    {m.account_cancel()}
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={!profileForm.isDirty}
                    loading={profileForm.isSubmitting}
                  >
                    {m.account_save()}
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="regular"
                  onClick={() => setEditingName(true)}
                >
                  {m.account_edit()}
                </Button>
              )}
            </div>
            {profileForm.feedback &&
              (profileForm.feedback.error || !profileForm.isDirty) && (
                <div className="account-row-feedback">
                  <StatusText error={profileForm.feedback.error}>
                    {profileForm.feedback.message}
                  </StatusText>
                </div>
              )}
          </form>

          <EmailChangeRow email={user.email} />

          <h2 className="account-group-title">{m.account_ops()}</h2>
          <div className="account-row">
            <span className="account-row-icon">
              <Camera size={18} strokeWidth={1.7} />
            </span>
            <div className="account-row-main">
              <p className="account-row-label">{m.account_avatar_custom()}</p>
              <p className="account-row-value">
                {hasCustomAvatar
                  ? m.account_avatar_remove_desc()
                  : m.account_avatar_none()}
              </p>
            </div>
            <Button
              type="button"
              variant="regular"
              disabled={!hasCustomAvatar || profileForm.isSubmitting}
              onClick={async () => {
                profileForm.setImage("");
                const { error } = await getAuthClient().updateUser({
                  image: "",
                });
                if (!error) void refreshSession(queryClient);
              }}
            >
              {m.account_avatar_remove()}
            </Button>
          </div>

          <DeleteAccountRow email={user.email} />

          <section className="account-setting">
            <div className="account-setting-row">
              <div>
                <h2>{m.profile_email_notify()}</h2>
                <p>
                  {notification.isError
                    ? m.profile_notify_status_failed()
                    : notification.isLoading
                      ? m.profile_notify_status_loading()
                      : !notification.available
                        ? m.profile_notify_unavailable()
                        : m.profile_email_notify_desc_fuwari()}
                </p>
              </div>
              {notification.isError ? (
                <Button variant="text" onClick={notification.reload}>
                  {m.account_retry()}
                </Button>
              ) : (
                <Switch
                  checked={notification.enabled === true}
                  onCheckedChange={notification.toggle}
                  aria-label={m.profile_email_notify()}
                  loading={notification.isLoading || notification.isPending}
                  disabled={
                    !notification.available ||
                    notification.isLoading ||
                    notification.isPending ||
                    notification.enabled === undefined
                  }
                />
              )}
            </div>
          </section>
          <section className="account-setting">
            <div className="account-setting-row">
              <div>
                <h2>{m.profile_pricing()}</h2>
                <p>{m.profile_pricing_desc()}</p>
              </div>
              <a className={buttonClass({ variant: "text" })} href="/pricing">
                {m.profile_pricing_open()}
              </a>
            </div>
          </section>
          <section className="account-setting">
            <div className="account-setting-row">
              <div>
                <h2>{m.profile_ssl()}</h2>
                <p>{m.profile_ssl_desc()}</p>
              </div>
              <a className={buttonClass({ variant: "text" })} href="/ssl">
                {m.profile_ssl_open()}
              </a>
            </div>
          </section>

          <footer className="account-footer">
            <Button
              variant="plain"
              tone="danger"
              disabled={loggingOut}
              icon={<LogOut size={16} />}
              onClick={async () => {
                setLoggingOut(true);
                try {
                  await logout();
                } finally {
                  setLoggingOut(false);
                }
              }}
            >
              {m.profile_logout_fuwari()}
            </Button>
          </footer>
        </>
      )}

      {tab === "security" && (
        <>
          <h2 className="account-group-title">{m.account_security_title()}</h2>
          <PasswordSettings />
        </>
      )}

      {tab === "linked" && (
        <>
          <LinkedAccounts />
          <MyOAuthApps />
        </>
      )}

      {tab === "aiapi" && (
        <>
          <h2 className="account-group-title">AI API</h2>
          <AiApiKeys />
        </>
      )}

      {tab === "sessions" && (
        <>
          <SessionsList />
          <AuthorizedDevices />
        </>
      )}

      {pickingAvatar && (
        <Suspense fallback={null}>
          <MediaPicker
            open
            title={m.account_avatar_pick_media()}
            onClose={() => setPickingAvatar(false)}
            onSelect={(asset) => {
              profileForm.setImage(
                new URL(asset.url, window.location.origin).toString(),
              );
              setPickingAvatar(false);
              setEditingName(true);
            }}
            returnFocus={() => pickAvatarRef.current}
          />
        </Suspense>
      )}
    </section>
  );
}

function EmailChangeRow({ email }: { email: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const messageFor = (err: unknown) => {
    switch (errorCode(err)) {
      case "EMAIL_TAKEN":
        return m.account_email_change_taken();
      case "EMAIL_UNCHANGED":
        return m.account_email_change_same();
      case "BAD_CODE":
        return m.account_email_change_bad_code();
      default:
        return m.account_email_change_failed();
    }
  };

  const request = useMutation({
    mutationFn: () =>
      orpcClient.auth.requestEmailChange({ newEmail: newEmail.trim() }),
    onSuccess: () => {
      setSent(true);
      setError(null);
      toast.success(m.account_email_change_sent());
    },
    onError: (err) => setError(messageFor(err)),
  });
  const confirm = useMutation({
    mutationFn: () => orpcClient.auth.confirmEmailChange({ code }),
    onSuccess: () => {
      setOpen(false);
      setSent(false);
      setNewEmail("");
      setCode("");
      setError(null);
      toast.success(m.account_email_change_done());
      void refreshSession(queryClient);
    },
    onError: (err) => setError(messageFor(err)),
  });

  return (
    <div className="account-row">
      <span className="account-row-icon">
        <Mail size={18} strokeWidth={1.7} />
      </span>
      <div className="account-row-main">
        <p className="account-row-label">{m.account_email()}</p>
        <p className="account-row-value">{email}</p>
        {open && (
          <div className="account-inline-form">
            <p className="account-row-label">
              {m.account_email_change_title()}
            </p>
            <FormField label={m.account_email_change_new()} required>
              <Input
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
                disabled={sent}
              />
            </FormField>
            {sent && (
              <FormField label={m.account_email_change_code()} required>
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                />
              </FormField>
            )}
            {error && <StatusText error>{error}</StatusText>}
            <div className="account-row-actions">
              <Button
                type="button"
                variant="text"
                onClick={() => {
                  setOpen(false);
                  setSent(false);
                  setError(null);
                }}
              >
                {m.account_cancel()}
              </Button>
              {sent ? (
                <Button
                  type="button"
                  variant="primary"
                  loading={confirm.isPending}
                  disabled={code.trim().length < 6}
                  onClick={() => confirm.mutate()}
                >
                  {m.account_email_change_submit()}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="primary"
                  loading={request.isPending}
                  disabled={!newEmail.includes("@")}
                  onClick={() => request.mutate()}
                >
                  {m.account_email_change_send()}
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
      {!open && (
        <Button type="button" variant="regular" onClick={() => setOpen(true)}>
          {m.account_change()}
        </Button>
      )}
    </div>
  );
}

function DeleteAccountRow({ email }: { email: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);

  const remove = useMutation({
    mutationFn: () => orpcClient.auth.deleteAccount(),
    onSuccess: () => {
      resetAuthBoundQueries(queryClient, "signed-out");
      window.location.assign("/");
    },
    onError: (err) => {
      switch (errorCode(err)) {
        case "HAS_HOSTING_SITES":
          setError(m.account_delete_blocked_hosting());
          break;
        case "PLAN_ACTIVE":
          setError(m.account_delete_blocked_plan());
          break;
        case "ADMIN_ACCOUNT":
          setError(m.account_delete_blocked_admin());
          break;
        default:
          setError(m.account_delete_failed());
      }
    },
  });

  return (
    <div className="account-row">
      <span className="account-row-icon account-row-icon-danger">
        <Trash2 size={18} strokeWidth={1.7} />
      </span>
      <div className="account-row-main">
        <p className="account-row-label">{m.account_delete()}</p>
        <p className="account-row-value">{m.account_delete_desc()}</p>
        {open && (
          <div className="account-inline-form">
            <p className="account-row-label">
              {m.account_delete_confirm_title()}
            </p>
            <p className="account-row-value">
              {m.account_delete_confirm_desc()}
            </p>
            <FormField label={m.account_email()} required>
              <Input
                type="email"
                autoCapitalize="none"
                spellCheck={false}
                placeholder={email}
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
              />
            </FormField>
            {error && <StatusText error>{error}</StatusText>}
            <div className="account-row-actions">
              <Button
                type="button"
                variant="text"
                onClick={() => {
                  setOpen(false);
                  setTyped("");
                  setError(null);
                }}
              >
                {m.account_cancel()}
              </Button>
              <Button
                type="button"
                variant="danger"
                loading={remove.isPending}
                disabled={typed.trim().toLowerCase() !== email.toLowerCase()}
                onClick={() => remove.mutate()}
              >
                {m.account_delete_confirm_submit()}
              </Button>
            </div>
          </div>
        )}
      </div>
      {!open && (
        <Button
          type="button"
          variant="regular"
          className="account-btn-danger"
          onClick={() => setOpen(true)}
        >
          {m.account_delete()}
        </Button>
      )}
    </div>
  );
}

const PROVIDERS = [
  { id: "github", name: "GitHub", Icon: GithubIcon },
  { id: "google", name: "Google", Icon: GoogleIcon },
] as const;

function LinkedAccounts() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const google = useQuery({
    ...orpc.auth.googleConfigured.queryOptions(),
    staleTime: 5 * 60_000,
  });
  const accounts = useQuery({
    queryKey: ["auth", "linked-accounts"],
    queryFn: async () => {
      const { data, error: err } = await getAuthClient().listAccounts();
      if (err) throw new Error(err.message ?? "listAccounts failed");
      return data ?? [];
    },
  });
  const password = useQuery({
    ...orpc.auth.passwordStatus.queryOptions(),
    staleTime: 60_000,
  });

  const linked = new Map(
    (accounts.data ?? []).map((account) => [account.providerId, account]),
  );
  const visible = PROVIDERS.filter(
    (provider) =>
      provider.id !== "google" || google.data?.googleConfigured === true,
  );
  const boundCount = visible.filter((provider) =>
    linked.has(provider.id),
  ).length;
  // Sign-in methods left if this one goes: password, email code (the
  // account email always works), and the other linked providers.
  const canUnlink = (providerId: string) =>
    password.data?.hasPassword === true ||
    [...linked.keys()].some((id) => id !== providerId && id !== "credential");

  const onOfficialDomain =
    typeof window !== "undefined" &&
    (window.location.hostname === "www.chengbuwan.com" ||
      window.location.hostname === "chengbuwan.com" ||
      window.location.hostname === "localhost");

  const link = async (provider: "github" | "google") => {
    setBusy(provider);
    setError(null);
    const { error: err } = await getAuthClient().linkSocial({
      provider,
      callbackURL: `${window.location.origin}/profile`,
    });
    if (err) {
      setBusy(null);
      setError(m.account_linked_failed());
    }
  };

  const unlink = async (providerId: string) => {
    if (!canUnlink(providerId)) {
      setError(m.account_unlink_last());
      return;
    }
    setBusy(providerId);
    setError(null);
    const accountId = linked.get(providerId)?.accountId;
    if (!accountId) {
      setBusy(null);
      setError(m.account_linked_failed());
      return;
    }
    const { error: err } = await getAuthClient().unlinkAccount({
      accountId,
    });
    setBusy(null);
    if (err) {
      setError(m.account_linked_failed());
      return;
    }
    void queryClient.invalidateQueries({
      queryKey: ["auth", "linked-accounts"],
    });
  };

  return (
    <>
      <div className="account-group-head">
        <h2 className="account-group-title">{m.account_linked_title()}</h2>
        <span className="account-group-count">
          {m.account_linked_count({ count: boundCount })}
        </span>
      </div>
      {!onOfficialDomain && (
        <p className="account-domain-note">{m.account_linked_domain_note()}</p>
      )}
      {accounts.isError && (
        <div className="account-row">
          <p className="account-row-value">{m.account_linked_failed()}</p>
          <Button variant="text" onClick={() => void accounts.refetch()}>
            {m.account_retry()}
          </Button>
        </div>
      )}
      {visible.map(({ id, name, Icon }) => {
        const account = linked.get(id);
        return (
          <div className="account-row" key={id}>
            <span className="account-row-icon">
              <Icon size={18} />
            </span>
            <div className="account-row-main">
              <p className="account-row-label">{name}</p>
              <p className="account-row-value">
                {accounts.isLoading
                  ? "…"
                  : account
                    ? m.account_linked_bound()
                    : m.account_linked_unbound()}
              </p>
            </div>
            {account ? (
              <Button
                type="button"
                variant="regular"
                className="account-btn-danger"
                loading={busy === id}
                disabled={busy !== null}
                onClick={() => void unlink(id)}
              >
                {m.account_unlink()}
              </Button>
            ) : (
              <Button
                type="button"
                variant="regular"
                loading={busy === id}
                disabled={busy !== null || accounts.isLoading}
                onClick={() => void link(id)}
              >
                {m.account_link()}
              </Button>
            )}
          </div>
        );
      })}
      {error && (
        <div className="account-row-feedback">
          <StatusText error>{error}</StatusText>
        </div>
      )}
    </>
  );
}

function SessionsList() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const sessions = useQuery({
    queryKey: ["auth", "sessions"],
    queryFn: async () => {
      const client = getAuthClient();
      const [list, current] = await Promise.all([
        client.listSessions(),
        client.getSession(),
      ]);
      if (list.error) throw new Error(list.error.message ?? "listSessions");
      return {
        sessions: list.data ?? [],
        currentToken: current.data?.session.token ?? null,
      };
    },
  });

  const revoke = async (token: string) => {
    setBusy(token);
    await getAuthClient().revokeSession({ token });
    setBusy(null);
    void queryClient.invalidateQueries({ queryKey: ["auth", "sessions"] });
  };
  const revokeOthers = async () => {
    setBusy("others");
    const { error } = await getAuthClient().revokeOtherSessions();
    setBusy(null);
    if (!error) toast.success(m.account_sessions_revoked_others());
    void queryClient.invalidateQueries({ queryKey: ["auth", "sessions"] });
  };

  const rows = [...(sessions.data?.sessions ?? [])].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  );
  const hasOthers = rows.some(
    (row) => row.token !== sessions.data?.currentToken,
  );

  return (
    <>
      <div className="account-group-head">
        <h2 className="account-group-title">{m.account_sessions_title()}</h2>
        <Button
          type="button"
          variant="regular"
          loading={busy === "others"}
          disabled={!hasOthers || busy !== null}
          onClick={() => void revokeOthers()}
        >
          {m.account_sessions_revoke_others()}
        </Button>
      </div>
      {sessions.isLoading && (
        <p className="account-row-value account-sessions-note">
          {m.account_sessions_loading()}
        </p>
      )}
      {sessions.isError && (
        <div className="account-row">
          <p className="account-row-value">{m.account_sessions_failed()}</p>
          <Button variant="text" onClick={() => void sessions.refetch()}>
            {m.account_retry()}
          </Button>
        </div>
      )}
      {rows.map((row) => {
        const current = row.token === sessions.data?.currentToken;
        return (
          <div className="account-row" key={row.id}>
            <span className="account-row-icon">
              <MonitorSmartphone size={18} strokeWidth={1.7} />
            </span>
            <div className="account-row-main">
              <p className="account-row-label">
                {deviceName(row.userAgent)}
                {current && (
                  <span className="account-current-badge">
                    {m.account_sessions_current()}
                  </span>
                )}
              </p>
              <p className="account-row-value">
                {[
                  row.ipAddress,
                  m.account_sessions_last_active({
                    date: formatDate(row.updatedAt),
                  }),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            {!current && (
              <Button
                type="button"
                variant="regular"
                className="account-btn-danger"
                loading={busy === row.token}
                disabled={busy !== null}
                onClick={() => void revoke(row.token)}
              >
                {m.account_sessions_revoke()}
              </Button>
            )}
          </div>
        );
      })}
      <p className="account-row-value account-sessions-note">
        <KeyRound
          size={14}
          strokeWidth={1.7}
          style={{ verticalAlign: "-0.125em" }}
        />{" "}
        {m.account_devices_desc()}
      </p>
    </>
  );
}
