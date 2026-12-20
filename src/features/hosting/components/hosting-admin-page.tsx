import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Globe } from "lucide-react";
import { useState } from "react";
import { AdminPage, AdminPageToolbar } from "@/components/admin/admin-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchField } from "@/components/ui/search-field";
import { Skeleton } from "@/components/ui/skeleton";
import { getLocale } from "@/paraglide/runtime";
import { hostingCopy } from "../hosting-copy";
import "./hosting.css";
import "./hosting-admin.css";

interface AdminSite {
  slug: string;
  url: string;
  status: "active" | "pending" | "rejected" | "disabled";
  reviewReason: string | null;
  sizeBytes: number;
  fileCount: number;
  views: number;
  customDomain: string | null;
  domainStatus: string | null;
  updatedAt: number;
  ownerName: string;
  ownerEmail: string;
}

interface LogEntry {
  id: number;
  slug: string;
  verdict: string;
  category: string | null;
  detail: string | null;
  createdAt: number;
}

async function api<T>(path: string, init?: RequestInit) {
  const res = await fetch(`/api/hosting/${path}`, {
    headers: { "content-type": "application/json" },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, data };
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

const STATUSES = ["", "active", "pending", "rejected", "disabled"] as const;

/** Admin: every hosted site, review queue, disable/delete, audit log. */
export function HostingAdminPage() {
  const locale = getLocale();
  const copy = hostingCopy(locale);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("");
  const [confirmDelete, setConfirmDelete] = useState("");
  const [busySlug, setBusySlug] = useState("");

  const sitesQuery = useQuery({
    queryKey: ["hosting-admin", "sites", search, status],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (status) params.set("status", status);
      const res = await api<{ items: AdminSite[]; pendingCount?: number }>(
        `admin/sites?${params.toString()}`,
      );
      if (!res.ok) throw new Error(res.data.error ?? "load failed");
      return {
        items: res.data.items,
        pendingCount: res.data.pendingCount ?? 0,
      };
    },
    refetchOnMount: "always",
  });
  const logQuery = useQuery({
    queryKey: ["hosting-admin", "log"],
    queryFn: async () => {
      const res = await api<{ items: LogEntry[] }>("admin/moderation-log");
      return res.ok ? res.data.items : [];
    },
    refetchOnMount: "always",
  });

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["hosting-admin"] });

  async function act(slug: string, action: string, extra = {}) {
    setBusySlug(slug);
    try {
      await api(action, {
        method: "POST",
        body: JSON.stringify({ slug, ...extra }),
      });
      setConfirmDelete("");
      await refresh();
    } finally {
      setBusySlug("");
    }
  }

  const statusLabel = (s: AdminSite["status"]) =>
    ({
      active: copy.statusActive,
      pending: copy.statusPending,
      rejected: copy.statusRejected,
      disabled: copy.statusDisabled,
    })[s];

  const items = sitesQuery.data?.items ?? [];
  const pendingCount = sitesQuery.data?.pendingCount ?? 0;

  return (
    <AdminPage
      className="hosting-admin"
      title={copy.adminTitle}
      count={sitesQuery.data ? items.length : "—"}
      description={copy.adminDesc}
      toolbar={
        <AdminPageToolbar
          tools={
            <>
              <span className="hosting-admin-filters">
                {STATUSES.map((s) => (
                  <button
                    key={s || "all"}
                    type="button"
                    data-active={status === s || undefined}
                    onClick={() => setStatus(s)}
                  >
                    {s ? statusLabel(s as AdminSite["status"]) : copy.adminAll}
                    {s === "pending" && pendingCount > 0
                      ? ` (${pendingCount})`
                      : ""}
                  </button>
                ))}
              </span>
              <SearchField
                variant="raised"
                value={search}
                onValueChange={setSearch}
                placeholder={copy.adminSearch}
                aria-label={copy.adminSearch}
                maxLength={200}
                clearLabel="×"
              />
            </>
          }
        />
      }
      body="list"
      loading={sitesQuery.isFetching && !sitesQuery.isPending}
    >
      {sitesQuery.isPending ? (
        <div aria-hidden="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} shimmer className="hosting-admin-skeleton" />
          ))}
        </div>
      ) : sitesQuery.isError ? (
        <EmptyState
          icon={CircleAlert}
          title={copy.loadError}
          action={
            <Button onClick={() => void sitesQuery.refetch()}>
              {copy.retry}
            </Button>
          }
        />
      ) : items.length === 0 ? (
        <EmptyState icon={Globe} title={copy.adminEmpty} />
      ) : (
        <>
          {pendingCount > 0 ? (
            <p className="hosting-admin-pending-banner" role="alert">
              <CircleAlert size={16} aria-hidden="true" />
              {copy.adminPendingBanner(pendingCount)}
            </p>
          ) : null}
          <ul className="hosting-admin-list">
            {items.map((site) => (
              <li
                key={site.slug}
                className="hosting-admin-row"
                data-pending={site.status === "pending" || undefined}
              >
                <div className="hosting-admin-main">
                  <span className="hosting-admin-slug">
                    <a href={site.url} target="_blank" rel="noreferrer">
                      /{site.slug}
                    </a>
                    <Badge
                      tone={
                        site.status === "active"
                          ? undefined
                          : site.status === "pending"
                            ? undefined
                            : "danger"
                      }
                    >
                      {statusLabel(site.status)}
                    </Badge>
                    {site.customDomain ? (
                      <Badge>
                        {site.customDomain}
                        {site.domainStatus !== "active"
                          ? ` · ${site.domainStatus}`
                          : ""}
                      </Badge>
                    ) : null}
                  </span>
                  <span className="hosting-admin-meta">
                    {copy.adminOwner}: {site.ownerName || site.ownerEmail} (
                    {site.ownerEmail}) · {formatBytes(site.sizeBytes)} ·{" "}
                    {site.fileCount} {copy.files} · {site.views} {copy.views} ·{" "}
                    {new Date(site.updatedAt).toLocaleString(
                      locale === "en" ? "en-US" : "zh-CN",
                    )}
                    {site.reviewReason ? ` · ${site.reviewReason}` : ""}
                  </span>
                </div>
                <div className="hosting-admin-actions">
                  {site.status === "pending" ? (
                    <>
                      <button
                        type="button"
                        disabled={busySlug === site.slug}
                        onClick={() =>
                          void act(site.slug, "admin/review", { approve: true })
                        }
                      >
                        {copy.adminApprove}
                      </button>
                      <button
                        type="button"
                        disabled={busySlug === site.slug}
                        onClick={() =>
                          void act(site.slug, "admin/review", {
                            approve: false,
                          })
                        }
                      >
                        {copy.adminReject}
                      </button>
                    </>
                  ) : null}
                  {site.status === "disabled" ? (
                    <button
                      type="button"
                      disabled={busySlug === site.slug}
                      onClick={() =>
                        void act(site.slug, "admin/set-status", {
                          status: "active",
                        })
                      }
                    >
                      {copy.adminEnable}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busySlug === site.slug}
                      onClick={() =>
                        void act(site.slug, "admin/set-status", {
                          status: "disabled",
                        })
                      }
                    >
                      {copy.adminDisable}
                    </button>
                  )}
                  {site.customDomain && site.domainStatus !== "active" ? (
                    <button
                      type="button"
                      disabled={busySlug === site.slug}
                      onClick={() =>
                        void act(site.slug, "admin/domain-activate")
                      }
                    >
                      {copy.domainActive}
                    </button>
                  ) : null}
                  {confirmDelete === site.slug ? (
                    <>
                      <button
                        type="button"
                        className="hosting-danger"
                        disabled={busySlug === site.slug}
                        onClick={() => void act(site.slug, "admin/delete")}
                      >
                        {copy.confirmRemove}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete("")}
                      >
                        {copy.cancel}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="hosting-danger"
                      onClick={() => setConfirmDelete(site.slug)}
                    >
                      {copy.remove}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="hosting-admin-log-title">{copy.adminLog}</h3>
      <ul className="hosting-admin-log">
        {(logQuery.data ?? []).map((entry) => (
          <li key={entry.id}>
            <span>
              /{entry.slug} · {entry.verdict}
              {entry.category ? ` · ${entry.category}` : ""}
              {entry.detail ? ` · ${entry.detail}` : ""}
            </span>
            <time>
              {new Date(entry.createdAt).toLocaleString(
                locale === "en" ? "en-US" : "zh-CN",
              )}
            </time>
          </li>
        ))}
      </ul>
    </AdminPage>
  );
}
