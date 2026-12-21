import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AdminPage } from "@/components/admin/admin-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { getLocale } from "@/paraglide/runtime";
import { billingCopy } from "../billing-copy";
import "./billing-admin.css";

interface PlanQuotas {
  h5: number;
  day: number;
  week: number;
}

interface HostingLimits {
  sites: number;
  fileMB: number;
  dbMB: number;
}

interface PaidPlanSetting {
  enabled: boolean;
  priceCents: number | null;
  hosting: HostingLimits;
  oauthApps: number | null;
}

interface Settings {
  free: { quotas: PlanQuotas; hosting: HostingLimits; oauthApps: number };
  go: PaidPlanSetting;
  plus: PaidPlanSetting;
  pro: PaidPlanSetting;
}

interface AdminOrder {
  id: string;
  plan: "go" | "plus" | "pro";
  months: number;
  amountCents: number;
  status: "pending" | "paid" | "closed";
  providerRef: string | null;
  createdAt: number;
  paidAt: number | null;
  ownerName: string;
  ownerEmail: string;
}

async function api<T>(path: string, init?: RequestInit) {
  const res = await fetch(`/api/billing/${path}`, {
    headers: { "content-type": "application/json" },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, data };
}

/** Admin: plan prices/quotas, order list, manual grant/deduct. */
export function BillingAdminPage() {
  const locale = getLocale();
  const copy = billingCopy(locale);
  const queryClient = useQueryClient();

  const configQuery = useQuery({
    queryKey: ["billing-admin", "config"],
    queryFn: async () => {
      const res = await api<{ settings: Settings; paymentOpen: boolean }>(
        "admin/config",
      );
      if (!res.ok) throw new Error(res.data.error ?? "load failed");
      return res.data;
    },
    refetchOnMount: "always",
  });
  const waitlistQuery = useQuery({
    queryKey: ["billing-admin", "waitlist"],
    queryFn: async () => {
      const res = await api<{
        count: number;
        items: Array<{
          email: string;
          region: string | null;
          createdAt: number;
          notifiedAt: number | null;
        }>;
      }>("admin/waitlist");
      return res.ok ? res.data : { count: 0, items: [] };
    },
    refetchOnMount: "always",
  });
  const ordersQuery = useQuery({
    queryKey: ["billing-admin", "orders"],
    queryFn: async () => {
      const res = await api<{ items: AdminOrder[] }>("admin/orders");
      return res.ok ? res.data.items : [];
    },
    refetchOnMount: "always",
  });

  const [draft, setDraft] = useState<Settings | null>(null);
  const [saveState, setSaveState] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (configQuery.data && draft === null)
      setDraft(structuredClone(configQuery.data.settings));
  }, [configQuery.data, draft]);

  const [grantEmail, setGrantEmail] = useState("");
  const [grantPlan, setGrantPlan] = useState<"go" | "plus" | "pro">("plus");
  const [grantDays, setGrantDays] = useState("30");
  const [grantState, setGrantState] = useState("");
  const [grantBusy, setGrantBusy] = useState(false);

  async function save() {
    if (!draft) return;
    setSaving(true);
    setSaveState("");
    try {
      const res = await api<{ settings: Settings }>("admin/config", {
        method: "POST",
        body: JSON.stringify({ settings: draft }),
      });
      if (res.ok) {
        setDraft(structuredClone(res.data.settings));
        setSaveState(copy.adminSaved);
        await queryClient.invalidateQueries({ queryKey: ["billing"] });
      } else {
        setSaveState(res.data.error ?? copy.loadError);
      }
    } finally {
      setSaving(false);
    }
  }

  function planLabel(plan: string) {
    return plan === "free"
      ? copy.freeName
      : plan === "go"
        ? "Go"
        : plan === "plus"
          ? "Plus"
          : "Pro";
  }

  function describeEffective(effective: {
    plan: string;
    expiresAt: number | null;
  }) {
    return copy.adminCurrentPlan(
      planLabel(effective.plan),
      effective.expiresAt
        ? new Date(effective.expiresAt).toLocaleDateString(
            locale === "en" ? "en-US" : "zh-CN",
          )
        : null,
    );
  }

  async function lookup() {
    setGrantBusy(true);
    setGrantState("");
    try {
      const res = await api<{
        effective: { plan: string; expiresAt: number | null };
      }>(`admin/user-plan?email=${encodeURIComponent(grantEmail.trim())}`);
      setGrantState(
        res.ok
          ? describeEffective(res.data.effective)
          : (res.data.error ?? copy.loadError),
      );
    } finally {
      setGrantBusy(false);
    }
  }

  async function applyGrant() {
    setGrantBusy(true);
    setGrantState("");
    try {
      const res = await api<{
        effective: { plan: string; expiresAt: number | null };
      }>("admin/grant", {
        method: "POST",
        body: JSON.stringify({
          email: grantEmail.trim(),
          plan: grantPlan,
          days: Number(grantDays),
        }),
      });
      setGrantState(
        res.ok
          ? describeEffective(res.data.effective)
          : (res.data.error ?? copy.loadError),
      );
    } finally {
      setGrantBusy(false);
    }
  }

  function quotaInputs(
    quotas: PlanQuotas,
    onChange: (next: PlanQuotas) => void,
  ) {
    const fields: Array<[keyof PlanQuotas, string]> = [
      ["h5", copy.quotaH5],
      ["day", copy.quotaDay],
      ["week", copy.quotaWeek],
    ];
    return (
      <span className="billing-admin-quotas">
        {fields.map(([key, label]) => (
          <label key={key}>
            {label}
            <Input
              type="number"
              min={0}
              step={1000}
              value={quotas[key] || ""}
              onChange={(event) =>
                onChange({ ...quotas, [key]: Number(event.target.value) || 0 })
              }
            />
          </label>
        ))}
      </span>
    );
  }

  function hostingInputs(
    hosting: HostingLimits,
    onChange: (next: HostingLimits) => void,
  ) {
    const fields: Array<[keyof HostingLimits, string]> = [
      ["sites", copy.adminHostingSites],
      ["fileMB", copy.adminHostingFileMB],
      ["dbMB", copy.adminHostingDbMB],
    ];
    return (
      <span className="billing-admin-quotas">
        {fields.map(([key, label]) => (
          <label key={key}>
            {label}
            <Input
              type="number"
              min={1}
              step={1}
              value={hosting[key] || ""}
              onChange={(event) =>
                onChange({ ...hosting, [key]: Number(event.target.value) || 0 })
              }
            />
          </label>
        ))}
      </span>
    );
  }

  function paidPlanFields(planId: "go" | "plus" | "pro", name: string) {
    if (!draft) return null;
    const setting = draft[planId];
    const update = (next: PaidPlanSetting) =>
      setDraft({ ...draft, [planId]: next });
    return (
      <div className="billing-admin-plan">
        <div className="billing-admin-plan-head">
          <strong>{name}</strong>
          <label className="billing-admin-check">
            <Input
              type="checkbox"
              checked={setting.enabled}
              onChange={(event) =>
                update({ ...setting, enabled: event.target.checked })
              }
            />
            {copy.adminEnabled}
          </label>
          <label>
            {copy.adminPrice}
            <Input
              type="number"
              min={0}
              step="0.01"
              value={
                setting.priceCents === null ? "" : setting.priceCents / 100
              }
              onChange={(event) => {
                const yuan = Number(event.target.value);
                update({
                  ...setting,
                  priceCents:
                    event.target.value === "" || !(yuan > 0)
                      ? null
                      : Math.round(yuan * 100),
                });
              }}
            />
          </label>
        </div>
        <div className="billing-admin-plan-quotas">
          {hostingInputs(setting.hosting, (hosting) =>
            update({ ...setting, hosting }),
          )}
          <label>
            {copy.adminOauthApps}
            <Input
              type="number"
              min={0}
              step={1}
              value={setting.oauthApps === null ? "" : setting.oauthApps}
              onChange={(event) =>
                update({
                  ...setting,
                  oauthApps:
                    event.target.value === ""
                      ? null
                      : Math.max(0, Number(event.target.value) || 0),
                })
              }
            />
          </label>
        </div>
      </div>
    );
  }

  const orders = ordersQuery.data ?? [];

  return (
    <AdminPage
      className="billing-admin"
      title={copy.adminTitle}
      count={ordersQuery.data ? orders.length : "—"}
      description={copy.adminDesc}
      body="list"
    >
      <p className="billing-admin-payment">
        {configQuery.data?.paymentOpen
          ? copy.adminPaymentOpen
          : copy.adminPaymentClosed}
      </p>

      <h3 className="billing-admin-title">{copy.adminSettings}</h3>
      {draft ? (
        <div className="billing-admin-settings">
          <div className="billing-admin-plan">
            <div className="billing-admin-plan-head">
              <strong>{copy.freeName}</strong>
              <span>{copy.adminFreeQuotas}</span>
            </div>
            {quotaInputs(draft.free.quotas, (quotas) =>
              setDraft({ ...draft, free: { ...draft.free, quotas } }),
            )}
            <div className="billing-admin-plan-quotas">
              {hostingInputs(draft.free.hosting, (hosting) =>
                setDraft({ ...draft, free: { ...draft.free, hosting } }),
              )}
              <label>
                {copy.adminOauthApps}
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={draft.free.oauthApps}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      free: {
                        ...draft.free,
                        oauthApps: Math.max(0, Number(event.target.value) || 0),
                      },
                    })
                  }
                />
              </label>
            </div>
          </div>
          {paidPlanFields("go", "Go")}
          {paidPlanFields("plus", "Plus")}
          {paidPlanFields("pro", "Pro")}
          <p className="billing-admin-hint">{copy.adminSaveHint}</p>
          <div className="billing-admin-save">
            <Button onClick={() => void save()} disabled={saving}>
              {copy.adminSave}
            </Button>
            {saveState ? <span>{saveState}</span> : null}
          </div>
        </div>
      ) : (
        <p className="billing-admin-hint">{copy.loadError}</p>
      )}

      <h3 className="billing-admin-title">{copy.adminGrant}</h3>
      <p className="billing-admin-hint">{copy.adminGrantHint}</p>
      <div className="billing-admin-grant">
        <label>
          {copy.adminEmail}
          <Input
            type="email"
            value={grantEmail}
            onChange={(event) => setGrantEmail(event.target.value)}
            placeholder="user@example.com"
          />
        </label>
        <label>
          {copy.adminPlan}
          <Select
            aria-label={copy.adminPlan}
            value={grantPlan}
            options={[
              { value: "go", label: "Go" },
              { value: "plus", label: "Plus" },
              { value: "pro", label: "Pro" },
            ]}
            onChange={(value) => setGrantPlan(value as "go" | "plus" | "pro")}
          />
        </label>
        <label>
          {copy.adminDays}
          <Input
            type="number"
            step={1}
            value={grantDays}
            onChange={(event) => setGrantDays(event.target.value)}
          />
        </label>
        <span className="billing-admin-grant-actions">
          <Button
            variant="plain"
            onClick={() => void lookup()}
            disabled={grantBusy || !grantEmail.trim()}
          >
            {copy.adminLookup}
          </Button>
          <Button
            onClick={() => void applyGrant()}
            disabled={grantBusy || !grantEmail.trim()}
          >
            {copy.adminApply}
          </Button>
        </span>
      </div>
      {grantState ? <p className="billing-admin-hint">{grantState}</p> : null}

      <h3 className="billing-admin-title">{copy.adminOrders}</h3>
      {orders.length === 0 ? (
        <p className="billing-admin-hint">{copy.adminNoOrders}</p>
      ) : (
        <ul className="billing-admin-orders">
          {orders.map((order) => (
            <li key={order.id}>
              <span className="billing-admin-order-main">
                {planLabel(order.plan)} ·{" "}
                {copy.yearUnit(Math.round(order.months / 12))} · $
                {(order.amountCents / 100).toFixed(2)}
                <Badge tone={order.status === "paid" ? undefined : "danger"}>
                  {order.status === "paid"
                    ? copy.orderPaid
                    : order.status === "pending"
                      ? copy.orderPending
                      : copy.orderClosed}
                </Badge>
              </span>
              <span className="billing-admin-order-meta">
                {order.ownerName || order.ownerEmail} ({order.ownerEmail}) ·{" "}
                {order.id} ·{" "}
                {new Date(order.createdAt).toLocaleString(
                  locale === "en" ? "en-US" : "zh-CN",
                )}
                {order.providerRef ? ` · ${order.providerRef}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      <h3 className="billing-admin-title">{copy.adminWaitlist}</h3>
      <p className="billing-admin-hint">
        {copy.adminWaitlistCount(waitlistQuery.data?.count ?? 0)} ·{" "}
        <a href="/api/billing/admin/waitlist/export">
          {copy.adminWaitlistExport}
        </a>
      </p>
      {(waitlistQuery.data?.items.length ?? 0) === 0 ? (
        <p className="billing-admin-hint">{copy.adminWaitlistEmpty}</p>
      ) : (
        <ul className="billing-admin-orders">
          {waitlistQuery.data?.items.map((row) => (
            <li key={row.email}>
              <span className="billing-admin-order-main">{row.email}</span>
              <span className="billing-admin-order-meta">
                {row.region ?? "-"} ·{" "}
                {new Date(row.createdAt).toLocaleString(
                  locale === "en" ? "en-US" : "zh-CN",
                )}
                {row.notifiedAt ? " · notified" : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </AdminPage>
  );
}
