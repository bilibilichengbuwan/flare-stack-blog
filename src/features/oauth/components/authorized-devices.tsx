import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { m } from "@/paraglide/messages";
import { getLocale } from "@/paraglide/runtime";

interface Grant {
  id: string;
  appName: string;
  scope: string;
  createdAt: string;
  lastUsedAt: string | null;
}

type LoadState =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; grants: Grant[] };

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat(getLocale() === "en" ? "en" : "zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

/** Authorized devices (OAuth grants) on the account page, with revoke. */
export function AuthorizedDevices() {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const response = await fetch("/api/oauth/grants", {
        headers: { accept: "application/json" },
      });
      if (!response.ok) throw new Error(`http ${response.status}`);
      const data = (await response.json()) as { grants?: Grant[] };
      setState({ status: "ready", grants: data.grants ?? [] });
    } catch {
      setState({ status: "failed" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (grantId: string) => {
    setRevokingId(grantId);
    try {
      await fetch(`/api/oauth/grants?id=${encodeURIComponent(grantId)}`, {
        method: "DELETE",
      });
      setState((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              grants: current.grants.filter((grant) => grant.id !== grantId),
            }
          : current,
      );
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <section className="account-setting">
      <div className="account-setting-row account-devices-head">
        <div>
          <h2>{m.account_devices_title()}</h2>
          <p>{m.account_devices_desc()}</p>
        </div>
      </div>
      <div className="account-devices">
        {state.status === "loading" && <p>{m.account_devices_loading()}</p>}
        {state.status === "failed" && (
          <p>
            {m.account_devices_failed()}{" "}
            <Button variant="text" onClick={() => void load()}>
              {m.account_retry()}
            </Button>
          </p>
        )}
        {state.status === "ready" && state.grants.length === 0 && (
          <p>{m.account_devices_empty()}</p>
        )}
        {state.status === "ready" &&
          state.grants.map((grant) => (
            <div className="account-device-row" key={grant.id}>
              <div>
                <div className="account-device-name">{grant.appName}</div>
                <p>
                  {m.account_devices_authorized_at({
                    date: formatDate(grant.createdAt),
                  })}
                  {" · "}
                  {grant.lastUsedAt
                    ? m.account_devices_last_used({
                        date: formatDate(grant.lastUsedAt),
                      })
                    : m.account_devices_never_used()}
                </p>
              </div>
              <Button
                variant="plain"
                tone="danger"
                disabled={revokingId === grant.id}
                onClick={() => void revoke(grant.id)}
              >
                {revokingId === grant.id
                  ? m.account_devices_revoking()
                  : m.account_devices_revoke()}
              </Button>
            </div>
          ))}
      </div>
    </section>
  );
}
