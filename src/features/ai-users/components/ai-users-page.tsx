import { useQuery } from "@tanstack/react-query";
import { ClientOnly } from "@tanstack/react-router";
import { Ban, CircleAlert, ShieldCheck, UserRound } from "lucide-react";
import { useRef, useState } from "react";
import { AdminPage, AdminPageToolbar } from "@/components/admin/admin-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FuwariModal } from "@/components/ui/fuwari-modal";
import { PaginationBar } from "@/components/ui/pagination";
import { SearchField } from "@/components/ui/search-field";
import { Skeleton } from "@/components/ui/skeleton";
import { AI_PLANS } from "@/features/ai/ai-models";
import { aiUsersCopy } from "@/features/ai-users/ai-users-copy";
import {
  AI_USERS_PAGE_SIZE,
  type AiUser,
} from "@/features/ai-users/ai-users.schema";
import { useAiUserActions } from "@/features/ai-users/hooks/use-ai-users";
import { aiUsersQuery, banLogQuery } from "@/features/ai-users/queries";
import { formatDate } from "@/lib/utils";
import { getLocale } from "@/paraglide/runtime";
import "./ai-users.css";

/**
 * Admin Users & usage: every account with its AI token windows, all-time
 * total, last activity and ban state, plus ban/unban with a typed reason
 * and the audit log under the list.
 */
export function AiUsersPage() {
  const locale = getLocale();
  const copy = aiUsersCopy(locale);
  const lang = locale === "en" ? "en" : "zh";
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [banTarget, setBanTarget] = useState<AiUser | null>(null);
  const [unbanTarget, setUnbanTarget] = useState<AiUser | null>(null);
  const [reason, setReason] = useState("");
  const [unbanEmail, setUnbanEmail] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const { banUser, unbanUser, isBanning, isUnbanning } = useAiUserActions();

  const query = useQuery({
    ...aiUsersQuery(search, page),
    refetchOnMount: "always",
  });
  const logQuery = useQuery({ ...banLogQuery, refetchOnMount: "always" });
  const total = query.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / AI_USERS_PAGE_SIZE));
  const items = query.data?.items ?? [];

  const providerLabel = (provider: string) =>
    provider === "github"
      ? copy.providerGithub
      : provider === "credential"
        ? copy.providerEmail
        : provider;

  const confirmBan = async () => {
    if (!banTarget || !reason.trim() || isBanning) return;
    try {
      await banUser({ userId: banTarget.id, reason: reason.trim() });
      setBanTarget(null);
      setReason("");
    } catch {
      // The toast says it failed; keep the dialog and the typed reason.
    }
  };

  const confirmUnban = async () => {
    if (!unbanTarget || isUnbanning) return;
    try {
      await unbanUser({ userId: unbanTarget.id, sendEmail: unbanEmail });
      setUnbanTarget(null);
      setUnbanEmail(false);
    } catch {
      // The toast says it failed.
    }
  };

  return (
    <AdminPage
      className="ai-users"
      title={copy.title}
      count={query.data ? total : "—"}
      description={copy.description}
      toolbar={
        <AdminPageToolbar
          tools={
            <SearchField
              variant="raised"
              shortcut="/"
              value={search}
              onValueChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
              placeholder={copy.search}
              aria-label={copy.search}
              maxLength={200}
              clearLabel={copy.clearSearch}
            />
          }
        />
      }
      body="list"
      loading={query.isFetching && !query.isPending}
    >
      {query.isPending ? (
        <div aria-hidden="true">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} shimmer className="ai-users-skeleton" />
          ))}
        </div>
      ) : query.isError ? (
        <EmptyState
          icon={CircleAlert}
          title={copy.loadError}
          action={
            <Button onClick={() => void query.refetch()}>{copy.retry}</Button>
          }
        />
      ) : items.length === 0 ? (
        <EmptyState icon={UserRound} title={copy.empty} />
      ) : (
        <ul className="ai-users-list">
          {items.map((user) => (
            <li key={user.id} className="ai-users-row">
              <div className="ai-users-who">
                <span className="ai-users-avatar" aria-hidden="true">
                  {user.image ? (
                    <img src={user.image} alt="" />
                  ) : (
                    <UserRound size={16} />
                  )}
                </span>
                <span className="ai-users-identity">
                  <span className="ai-users-name">
                    {user.name || user.email}
                    {user.role === "admin" ? <Badge>{copy.admin}</Badge> : null}
                    {user.banned ? (
                      <Badge tone="danger">{copy.banned}</Badge>
                    ) : null}
                  </span>
                  <span className="ai-users-meta">
                    {user.email}
                    {" · "}
                    {user.providers.map(providerLabel).join(" / ") ||
                      copy.providerEmail}
                    {" · "}
                    {copy.planLabel(user.plan)}
                    {" · "}
                    {copy.lastActive}{" "}
                    {user.lastActiveAt
                      ? formatDate(new Date(user.lastActiveAt))
                      : copy.neverActive}
                  </span>
                  {user.banned && user.banReason ? (
                    <span className="ai-users-ban-reason">
                      {copy.banReasonPrefix}
                      {user.banReason}
                    </span>
                  ) : null}
                </span>
              </div>
              <div className="ai-users-usage">
                {user.windows ? (
                  <>
                    {user.windows.map((window) => {
                      const pct = Math.min(
                        100,
                        Math.round(
                          (window.used / Math.max(1, window.limit)) * 100,
                        ),
                      );
                      const label =
                        AI_PLANS.free.windows?.find(
                          (w) => w.name === window.name,
                        )?.label[lang] ?? window.name;
                      return (
                        <span key={window.name} className="ai-users-window">
                          <span className="ai-users-window-label">{label}</span>
                          <span
                            className="ai-users-bar"
                            role="progressbar"
                            aria-valuenow={pct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${label} ${pct}%`}
                          >
                            <span
                              className="ai-users-fill"
                              data-full={pct >= 90 || undefined}
                              style={{ width: `${pct}%` }}
                            />
                          </span>
                          <span className="ai-users-num">
                            {window.used.toLocaleString()} /{" "}
                            {window.limit.toLocaleString()}
                          </span>
                        </span>
                      );
                    })}
                    <span className="ai-users-total">
                      {copy.totalUsed} {(user.totalUsed ?? 0).toLocaleString()}{" "}
                      token
                    </span>
                  </>
                ) : (
                  <span className="ai-users-total">{copy.usageUnknown}</span>
                )}
              </div>
              <div className="ai-users-actions">
                {user.role === "admin" ? null : user.banned ? (
                  <Button
                    variant="regular"
                    icon={<ShieldCheck size={15} />}
                    onClick={() => setUnbanTarget(user)}
                  >
                    {copy.unban}
                  </Button>
                ) : (
                  <Button
                    variant="regular"
                    icon={<Ban size={15} />}
                    onClick={() => {
                      setReason("");
                      setBanTarget(user);
                    }}
                  >
                    {copy.ban}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <PaginationBar
        summary={copy.summary(
          total === 0 ? 0 : (page - 1) * AI_USERS_PAGE_SIZE + 1,
          Math.min(total, page * AI_USERS_PAGE_SIZE),
          total,
        )}
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        label={copy.pagination}
        previousLabel={copy.prev}
        nextLabel={copy.next}
      />

      <section className="ai-users-log">
        <h2>{copy.logTitle}</h2>
        {logQuery.data && logQuery.data.length > 0 ? (
          <ul>
            {logQuery.data.map((entry) => (
              <li key={entry.id}>
                <span className="ai-users-log-when">
                  {formatDate(new Date(entry.createdAt))}
                </span>
                <span>
                  {entry.actorEmail}{" "}
                  {entry.action === "ban" ? copy.logBan : copy.logUnban}{" "}
                  {entry.userEmail}
                  {entry.reason ? `（${entry.reason}）` : ""}
                  {" · "}
                  {entry.emailSent ? copy.logEmailed : copy.logNotEmailed}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ai-users-log-empty">{copy.logEmpty}</p>
        )}
      </section>

      <ClientOnly>
        <FuwariModal
          open={banTarget !== null}
          onClose={() => setBanTarget(null)}
          busy={isBanning}
          title={banTarget ? copy.banTitle(banTarget.email) : copy.ban}
          initialFocus={() => reasonRef.current}
          className="ai-users-dialog"
        >
          <p className="ai-users-dialog-hint">{copy.banHint}</p>
          <label className="ai-users-dialog-label" htmlFor="ai-ban-reason">
            {copy.reasonLabel}
          </label>
          <textarea
            id="ai-ban-reason"
            ref={reasonRef}
            className="ai-users-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={copy.reasonPlaceholder}
            maxLength={500}
            rows={3}
          />
          <div className="ai-users-dialog-actions">
            <Button disabled={isBanning} onClick={() => setBanTarget(null)}>
              {copy.cancel}
            </Button>
            <Button
              variant="danger"
              disabled={!reason.trim()}
              loading={isBanning}
              onClick={() => void confirmBan()}
            >
              {copy.banConfirm}
            </Button>
          </div>
        </FuwariModal>
        <FuwariModal
          open={unbanTarget !== null}
          onClose={() => setUnbanTarget(null)}
          busy={isUnbanning}
          title={unbanTarget ? copy.unbanTitle(unbanTarget.email) : copy.unban}
          className="ai-users-dialog"
        >
          <p className="ai-users-dialog-hint">{copy.unbanHint}</p>
          <label className="ai-users-check">
            <input
              type="checkbox"
              checked={unbanEmail}
              onChange={(event) => setUnbanEmail(event.target.checked)}
            />
            {copy.unbanEmail}
          </label>
          <div className="ai-users-dialog-actions">
            <Button disabled={isUnbanning} onClick={() => setUnbanTarget(null)}>
              {copy.cancel}
            </Button>
            <Button
              variant="primary"
              loading={isUnbanning}
              onClick={() => void confirmUnban()}
            >
              {copy.unbanConfirm}
            </Button>
          </div>
        </FuwariModal>
      </ClientOnly>
    </AdminPage>
  );
}
