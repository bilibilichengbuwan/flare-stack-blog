import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { sessionQuery } from "@/features/auth/queries";
import {
  getStoredItem,
  removeStoredItem,
  setStoredItem,
} from "@/lib/safe-storage";
import { getLocale } from "@/paraglide/runtime";
import { createCsrAndKey, type SslKeyType } from "../cert-crypto";
import { sslCopy, type SslCopy } from "../ssl-copy";
import "./ssl.css";

type Method = "dns01" | "http01";
type OrderStatus = "pending" | "processing" | "issued" | "invalid" | "gone";

interface SslOrder {
  id: number;
  domains: string[];
  ca: string;
  caLabel: string;
  method: Method;
  keyType: SslKeyType;
  status: OrderStatus;
  error: string | null;
  keySaved: boolean;
  createdAt: number;
  issuedAt: number | null;
  expiresAt: number | null;
}

interface Challenge {
  domain: string;
  type: string;
  name?: string;
  value?: string;
  url?: string;
  content?: string;
  status: string;
  error: string | null;
}

interface CaInfo {
  id: string;
  label: string;
  available: boolean;
}

// Public entry is Let's Encrypt only (ZeroSSL web/API entry closed
// ahead of its 2027-01-01 free limits; ACME engine retained server-side).
const FALLBACK_CAS: CaInfo[] = [
  { id: "letsencrypt", label: "Let's Encrypt", available: true },
];

async function api<T>(
  path: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const res = await fetch(`/api/ssl/${path}`, {
    headers: { "content-type": "application/json" },
    ...init,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, status: res.status, data };
}

function formatTime(ms: number | null, locale: string): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleString(locale === "en" ? "en-US" : "zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function daysLeft(expiresAt: number | null): number | null {
  if (!expiresAt) return null;
  return Math.ceil((expiresAt - Date.now()) / 864e5);
}

function statusLabel(copy: SslCopy, status: OrderStatus): string {
  return {
    pending: copy.statusPending,
    processing: copy.statusProcessing,
    issued: copy.statusIssued,
    invalid: copy.statusInvalid,
    gone: copy.statusGone,
  }[status];
}

function parseDomainsInput(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((d) =>
      d
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/\/.*$/, "")
        .replace(/\.$/, ""),
    )
    .filter(Boolean);
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 2000);
}

function localKey(orderId: number): string | null {
  return getStoredItem(`cbw_ssl_key_${orderId}`);
}

export function SslPage() {
  const locale = getLocale();
  const copy = sslCopy(locale);
  const queryClient = useQueryClient();
  const { data: session, isPending: sessionPending } = useQuery(sessionQuery);
  const signedIn = Boolean(session?.user);

  const statusQuery = useQuery({
    queryKey: ["ssl", "status"],
    queryFn: async () => {
      const res = await api<{ cas: CaInfo[] }>("status");
      if (!res.ok) throw new Error(res.data.error ?? copy.loadError);
      return res.data;
    },
  });
  const cas = statusQuery.data?.cas?.length
    ? statusQuery.data.cas
    : FALLBACK_CAS;

  const ordersQuery = useQuery({
    queryKey: ["ssl", "orders"],
    queryFn: async () => {
      const res = await api<{ orders: SslOrder[] }>("orders");
      if (!res.ok) throw new Error(res.data.error ?? copy.loadError);
      return res.data.orders;
    },
    enabled: signedIn,
    refetchOnMount: "always",
  });
  const orders = ordersQuery.data ?? [];

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [domainsText, setDomainsText] = useState("");
  const [ca, setCa] = useState("letsencrypt");
  const [method, setMethod] = useState<Method>("dns01");
  const [keyType, setKeyType] = useState<SslKeyType>("ec256");
  const [saveKey, setSaveKey] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [current, setCurrent] = useState<SslOrder | null>(null);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  const [deployTab, setDeployTab] = useState("nginx");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const pollDeadline = useRef(0);

  const refreshOrders = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["ssl", "orders"] });
  }, [queryClient]);

  const applyOrder = useCallback(
    (order: SslOrder, nextChallenges: Challenge[]) => {
      setCurrent(order);
      setChallenges(nextChallenges);
      if (order.status === "issued") setStep(3);
      else if (order.status === "pending" || order.status === "processing") {
        setStep(2);
      }
    },
    [],
  );

  const checkNow = useCallback(
    async (orderId: number) => {
      setChecking(true);
      try {
        const res = await api<{ order: SslOrder; challenges: Challenge[] }>(
          `orders/${orderId}/check`,
          { method: "POST" },
        );
        if (res.ok) {
          applyOrder(res.data.order, res.data.challenges ?? []);
          if (
            res.data.order.status === "issued" ||
            res.data.order.status === "invalid"
          ) {
            refreshOrders();
          }
          return res.data.order.status;
        }
        setNotice(res.data.error ?? copy.loadError);
      } catch {
        setNotice(copy.loadError);
      } finally {
        setChecking(false);
      }
      return null;
    },
    [applyOrder, copy.loadError, refreshOrders],
  );

  // While waiting on verification, poll the CA check until it settles.
  useEffect(() => {
    if (step !== 2 || !current) return;
    if (current.status !== "pending" && current.status !== "processing") {
      return;
    }
    pollDeadline.current = Date.now() + 10 * 60_000;
    const timer = setInterval(() => {
      if (Date.now() > pollDeadline.current) {
        clearInterval(timer);
        return;
      }
      void checkNow(current.id);
    }, 8000);
    return () => clearInterval(timer);
  }, [step, current?.id, current?.status, checkNow]);

  const submit = async () => {
    setFormError("");
    setNotice("");
    const domains = parseDomainsInput(domainsText);
    if (!domains.length) {
      setFormError(copy.formErrorDomains);
      return;
    }
    if (domains.some((d) => d.startsWith("*.")) && method !== "dns01") {
      setFormError(copy.formErrorWildcard);
      return;
    }
    setSubmitting(true);
    try {
      const { csrB64, keyPem } = await createCsrAndKey(domains, keyType);
      const res = await api<{ order: SslOrder; challenges: Challenge[] }>(
        "orders",
        {
          method: "POST",
          body: JSON.stringify({
            domains,
            ca,
            method,
            key_type: keyType,
            csr_b64: csrB64,
            save_key: saveKey,
            ...(saveKey ? { key_pem: keyPem } : {}),
          }),
        },
      );
      if (!res.ok) {
        setFormError(res.data.error ?? copy.loadError);
        return;
      }
      setStoredItem(`cbw_ssl_key_${res.data.order.id}`, keyPem);
      applyOrder(res.data.order, res.data.challenges ?? []);
      refreshOrders();
    } catch {
      setFormError(copy.loadError);
    } finally {
      setSubmitting(false);
    }
  };

  const resume = async (order: SslOrder) => {
    setNotice("");
    const res = await api<{ order: SslOrder; challenges: Challenge[] }>(
      `orders/${order.id}`,
    );
    if (res.ok) {
      applyOrder(res.data.order, res.data.challenges ?? []);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      setNotice(res.data.error ?? copy.loadError);
    }
  };

  const renew = (order: SslOrder) => {
    setDomainsText(order.domains.join("\n"));
    // Renewals re-apply through Let's Encrypt, incl. old ZeroSSL certs.
    setCa("letsencrypt");
    setMethod(order.method);
    setKeyType(order.keyType);
    setCurrent(null);
    setChallenges([]);
    setStep(1);
    setNotice(copy.renewHint);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const remove = async (order: SslOrder) => {
    const res = await api(`orders/${order.id}`, { method: "DELETE" });
    setConfirmDeleteId(null);
    if (res.ok) {
      removeStoredItem(`cbw_ssl_key_${order.id}`);
      if (current?.id === order.id) {
        setCurrent(null);
        setStep(1);
      }
      refreshOrders();
    } else {
      setNotice(res.data.error ?? copy.loadError);
    }
  };

  const fetchPem = async (
    order: SslOrder,
    kind: "cert" | "key",
  ): Promise<string | null> => {
    if (kind === "key") {
      const local = localKey(order.id);
      if (local) return local;
    }
    const res = await fetch(`/api/ssl/orders/${order.id}/${kind}`);
    if (!res.ok) return null;
    return res.text();
  };

  const downloadPem = async (order: SslOrder, kind: "cert" | "key") => {
    const pem = await fetchPem(order, kind);
    if (!pem) {
      setNotice(kind === "key" ? copy.keyNotSaved : copy.loadError);
      return;
    }
    const first = (order.domains[0] ?? "cert").replace(/[*.]/g, "");
    downloadBlob(
      new Blob([pem], { type: "application/x-pem-file" }),
      kind === "cert" ? `fullchain_${first}.pem` : `private_${first}.pem`,
    );
  };

  const downloadZip = async (order: SslOrder) => {
    const cert = await fetchPem(order, "cert");
    if (!cert) {
      setNotice(copy.loadError);
      return;
    }
    const key = await fetchPem(order, "key");
    const { zipSync, strToU8 } = await import("fflate");
    const files: Record<string, Uint8Array> = {
      "fullchain.pem": strToU8(cert),
    };
    if (key) files["private.pem"] = strToU8(key);
    const first = (order.domains[0] ?? "cert").replace(/[*.]/g, "");
    downloadBlob(
      new Blob([zipSync(files)], { type: "application/zip" }),
      `ssl_${first}.zip`,
    );
    if (!key) setNotice(copy.keyNotSaved);
  };

  // Return-visit claim: ?claim=<token> from the freessl landing page.
  const [claimToken, setClaimToken] = useState("");
  const [claimOrders, setClaimOrders] = useState<SslOrder[]>([]);
  const [claiming, setClaiming] = useState(false);
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("claim");
    if (token) setClaimToken(token);
  }, []);
  useEffect(() => {
    if (!claimToken || !signedIn) return;
    let cancelled = false;
    void api<{ orders: SslOrder[] }>(
      `claim?token=${encodeURIComponent(claimToken)}`,
    ).then((res) => {
      if (!cancelled && res.ok) setClaimOrders(res.data.orders ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [claimToken, signedIn]);
  const confirmClaim = async () => {
    setClaiming(true);
    try {
      const res = await api<{ claimed: SslOrder[] }>("claim/confirm", {
        method: "POST",
        body: JSON.stringify({ token: claimToken }),
      });
      if (res.ok) {
        setNotice(copy.claimDone(res.data.claimed?.length ?? 0));
        setClaimOrders([]);
        setClaimToken("");
        window.history.replaceState(null, "", window.location.pathname);
        refreshOrders();
      } else {
        setNotice(res.data.error ?? copy.loadError);
        setClaimOrders([]);
      }
    } catch {
      setNotice(copy.loadError);
    } finally {
      setClaiming(false);
    }
  };

  const steps = [copy.step1, copy.step2, copy.step3];
  const currentDays = current ? daysLeft(current.expiresAt) : null;

  return (
    <div className="ssl-page">
      <header className="ssl-heading">
        <h1>{copy.title}</h1>
        <p>{copy.intro}</p>
        <ul className="ssl-facts">
          {copy.facts.map(([value, label]) => (
            <li key={label}>
              <strong>{value}</strong>
              <span>{label}</span>
            </li>
          ))}
        </ul>
      </header>

      {notice ? <p className="ssl-notice">{notice}</p> : null}

      {!sessionPending && !signedIn ? (
        <section className="ssl-panel">
          <p>{claimToken ? copy.claimLoginHint : copy.loginHint}</p>
          <a
            className={buttonClass({ variant: "primary" })}
            href={
              claimToken
                ? `/login?redirectTo=${encodeURIComponent(`/ssl?claim=${claimToken}`)}`
                : "/login?redirectTo=/ssl"
            }
          >
            {copy.loginFirst}
          </a>
        </section>
      ) : (
        <>
          {claimOrders.length ? (
            <section className="ssl-panel">
              <h2>{copy.claimTitle}</h2>
              <p className="ssl-hint">{copy.claimHint}</p>
              <ul className="ssl-orders">
                {claimOrders.map((order) => (
                  <li key={order.id}>
                    <div className="ssl-order-main">
                      <strong>{order.domains.join(", ")}</strong>
                      <span className="ssl-badge">
                        {statusLabel(copy, order.status)}
                      </span>
                    </div>
                    <p className="ssl-order-meta">
                      {order.caLabel} · {copy.createdAt}{" "}
                      {formatTime(order.createdAt, locale)}
                      {order.expiresAt
                        ? ` · ${copy.expiresAt} ${formatTime(order.expiresAt, locale)}`
                        : ""}
                    </p>
                  </li>
                ))}
              </ul>
              <div className="ssl-actions">
                <Button
                  variant="primary"
                  loading={claiming}
                  onClick={() => void confirmClaim()}
                >
                  {claiming ? copy.claimClaiming : copy.claimConfirm}
                </Button>
              </div>
            </section>
          ) : null}

          <ol className="ssl-steps">
            {steps.map((label, i) => (
              <li key={label} data-active={step === i + 1 || undefined}>
                <span>{i + 1}</span>
                {label}
              </li>
            ))}
          </ol>

          {step === 1 ? (
            <section className="ssl-panel">
              <label className="ssl-field">
                <span>{copy.domainsLabel}</span>
                <textarea
                  rows={3}
                  value={domainsText}
                  placeholder={copy.domainsPlaceholder}
                  onChange={(e) => setDomainsText(e.target.value)}
                />
                <small>{copy.domainsHint}</small>
              </label>
              <div className="ssl-grid">
                <label className="ssl-field">
                  <span>{copy.caLabel}</span>
                  <select value={ca} onChange={(e) => setCa(e.target.value)}>
                    {cas.map((c) => (
                      <option key={c.id} value={c.id} disabled={!c.available}>
                        {c.label}
                        {c.available ? "" : copy.caUnavailable}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ssl-field">
                  <span>{copy.methodLabel}</span>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as Method)}
                  >
                    <option value="dns01">{copy.methodDns}</option>
                    <option value="http01">{copy.methodHttp}</option>
                  </select>
                </label>
                <label className="ssl-field">
                  <span>{copy.keyTypeLabel}</span>
                  <select
                    value={keyType}
                    onChange={(e) => setKeyType(e.target.value as SslKeyType)}
                  >
                    <option value="ec256">{copy.keyEc}</option>
                    <option value="rsa2048">{copy.keyRsa}</option>
                  </select>
                </label>
              </div>
              <label className="ssl-check">
                <input
                  type="checkbox"
                  checked={saveKey}
                  onChange={(e) => setSaveKey(e.target.checked)}
                />
                <span>{copy.saveKey}</span>
              </label>
              {formError ? <p className="ssl-error">{formError}</p> : null}
              <Button
                variant="primary"
                loading={submitting}
                onClick={() => void submit()}
              >
                {submitting ? copy.submitting : copy.submit}
              </Button>
            </section>
          ) : null}

          {step === 2 && current ? (
            <section className="ssl-panel">
              <h2>{copy.verifyTitle}</h2>
              <p className="ssl-hint">
                {current.method === "dns01"
                  ? copy.verifyDnsHint
                  : copy.verifyHttpHint}
              </p>
              {current.error ? (
                <p className="ssl-error">{current.error}</p>
              ) : null}
              {challenges.map((ch) => (
                <div className="ssl-challenge" key={ch.domain}>
                  <div className="ssl-challenge-head">
                    <strong>{ch.domain}</strong>
                    <span className="ssl-badge">
                      {copy.challengeStatus(ch.status)}
                    </span>
                  </div>
                  {ch.type === "TXT" ? (
                    <>
                      <CopyRow
                        label={copy.txtName}
                        value={ch.name ?? ""}
                        copy={copy}
                      />
                      <CopyRow
                        label={copy.txtValue}
                        value={ch.value ?? ""}
                        copy={copy}
                      />
                    </>
                  ) : (
                    <>
                      <CopyRow
                        label={copy.fileUrl}
                        value={ch.url ?? ""}
                        copy={copy}
                      />
                      <CopyRow
                        label={copy.fileContent}
                        value={ch.content ?? ""}
                        copy={copy}
                      />
                    </>
                  )}
                  {ch.error ? <p className="ssl-error">{ch.error}</p> : null}
                </div>
              ))}
              <div className="ssl-actions">
                <Button
                  variant="primary"
                  loading={checking}
                  onClick={() => void checkNow(current.id)}
                >
                  {checking ? copy.checking : copy.checkNow}
                </Button>
                <Button
                  variant="text"
                  onClick={() => {
                    setStep(1);
                    setCurrent(null);
                  }}
                >
                  {copy.backToForm}
                </Button>
              </div>
              <p className="ssl-hint">{copy.autoCheckHint}</p>
            </section>
          ) : null}

          {step === 3 && current ? (
            <section className="ssl-panel">
              <h2>{copy.doneTitle}</h2>
              <dl className="ssl-meta">
                <div>
                  <dt>{copy.metaDomains}</dt>
                  <dd>{current.domains.join("\n")}</dd>
                </div>
                <div>
                  <dt>{copy.metaCa}</dt>
                  <dd>{current.caLabel}</dd>
                </div>
                <div>
                  <dt>{copy.metaKeyType}</dt>
                  <dd>
                    {current.keyType === "rsa2048" ? "RSA 2048" : "ECC P-256"}
                  </dd>
                </div>
                <div>
                  <dt>{copy.metaIssued}</dt>
                  <dd>{formatTime(current.issuedAt, locale)}</dd>
                </div>
                <div>
                  <dt>{copy.metaExpires}</dt>
                  <dd>
                    {formatTime(current.expiresAt, locale)}
                    {currentDays !== null
                      ? `（${
                          currentDays < 0
                            ? copy.expired
                            : copy.daysLeft(currentDays)
                        }）`
                      : ""}
                  </dd>
                </div>
              </dl>
              <div className="ssl-actions">
                <Button
                  variant="primary"
                  onClick={() => void downloadPem(current, "cert")}
                >
                  {copy.downloadCert}
                </Button>
                <Button
                  variant="primary"
                  onClick={() => void downloadPem(current, "key")}
                >
                  {copy.downloadKey}
                </Button>
                <Button
                  variant="regular"
                  onClick={() => void downloadZip(current)}
                >
                  {copy.downloadZip}
                </Button>
                <Button
                  variant="text"
                  onClick={() => {
                    setStep(1);
                    setCurrent(null);
                    setDomainsText("");
                  }}
                >
                  {copy.newOrder}
                </Button>
              </div>

              <h3 className="ssl-deploy-title">{copy.deployTitle}</h3>
              <div className="ssl-tabs" role="tablist">
                {[
                  ["nginx", "Nginx"],
                  ["apache", "Apache"],
                  ["caddy", "Caddy"],
                  ["bt", locale === "en" ? "BT Panel" : "宝塔面板"],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={deployTab === id}
                    data-active={deployTab === id || undefined}
                    onClick={() => setDeployTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {deployTab === "nginx" ? (
                <div className="ssl-deploy">
                  <pre>
                    {
                      "ssl_certificate /path/to/fullchain.pem;\nssl_certificate_key /path/to/private.pem;"
                    }
                  </pre>
                  <p>{copy.deployNginx}</p>
                </div>
              ) : null}
              {deployTab === "apache" ? (
                <div className="ssl-deploy">
                  <pre>
                    {
                      "SSLCertificateFile /path/to/fullchain.pem\nSSLCertificateKeyFile /path/to/private.pem"
                    }
                  </pre>
                  <p>{copy.deployApache}</p>
                </div>
              ) : null}
              {deployTab === "caddy" ? (
                <div className="ssl-deploy">
                  <pre>{"tls /path/to/fullchain.pem /path/to/private.pem"}</pre>
                  <p>{copy.deployCaddy}</p>
                </div>
              ) : null}
              {deployTab === "bt" ? (
                <div className="ssl-deploy">
                  <p>{copy.deployBt}</p>
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="ssl-mine">
            <h2>{copy.myCerts}</h2>
            {ordersQuery.isError ? (
              <p className="ssl-error">{copy.loadError}</p>
            ) : orders.length === 0 && !ordersQuery.isPending ? (
              <p className="ssl-hint">{copy.myEmpty}</p>
            ) : (
              <ul className="ssl-orders">
                {orders.map((order) => {
                  const left = daysLeft(order.expiresAt);
                  const expiringSoon =
                    order.status === "issued" && left !== null && left <= 14;
                  return (
                    <li key={order.id}>
                      <div className="ssl-order-main">
                        <strong>{order.domains.join(", ")}</strong>
                        <span
                          className="ssl-badge"
                          data-warn={expiringSoon || undefined}
                        >
                          {statusLabel(copy, order.status)}
                          {order.status === "issued" && left !== null
                            ? ` · ${
                                left < 0 ? copy.expired : copy.daysLeft(left)
                              }`
                            : ""}
                        </span>
                      </div>
                      <p className="ssl-order-meta">
                        {order.caLabel} ·{" "}
                        {order.keyType === "rsa2048" ? "RSA 2048" : "ECC P-256"}{" "}
                        · {copy.createdAt} {formatTime(order.createdAt, locale)}
                        {order.expiresAt
                          ? ` · ${copy.expiresAt} ${formatTime(order.expiresAt, locale)}`
                          : ""}
                      </p>
                      {order.error && order.status === "invalid" ? (
                        <p className="ssl-error">{order.error}</p>
                      ) : null}
                      <div className="ssl-actions ssl-actions--small">
                        {order.status === "pending" ||
                        order.status === "processing" ? (
                          <Button
                            size="sm"
                            variant="regular"
                            onClick={() => void resume(order)}
                          >
                            {copy.resume}
                          </Button>
                        ) : null}
                        {order.status === "issued" ? (
                          <>
                            <Button
                              size="sm"
                              variant="regular"
                              onClick={() => void downloadPem(order, "cert")}
                            >
                              {copy.downloadCert}
                            </Button>
                            <Button
                              size="sm"
                              variant="regular"
                              onClick={() => void downloadPem(order, "key")}
                            >
                              {copy.downloadKey}
                            </Button>
                            <Button
                              size="sm"
                              variant="regular"
                              onClick={() => void downloadZip(order)}
                            >
                              {copy.downloadZip}
                            </Button>
                          </>
                        ) : null}
                        {order.status !== "pending" &&
                        order.status !== "processing" ? (
                          <Button
                            size="sm"
                            variant={expiringSoon ? "primary" : "regular"}
                            onClick={() => renew(order)}
                          >
                            {copy.renew}
                          </Button>
                        ) : null}
                        {confirmDeleteId === order.id ? (
                          <>
                            <span className="ssl-confirm">
                              {copy.removeConfirm}
                            </span>
                            <Button
                              size="sm"
                              variant="plain"
                              tone="danger"
                              onClick={() => void remove(order)}
                            >
                              {copy.confirmRemove}
                            </Button>
                            <Button
                              size="sm"
                              variant="text"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              {copy.cancel}
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant="text"
                            onClick={() => setConfirmDeleteId(order.id)}
                          >
                            {copy.remove}
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}

      <section className="ssl-faq">
        <h2>{copy.faqTitle}</h2>
        {copy.faq.map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </section>
    </div>
  );
}

function CopyRow({
  label,
  value,
  copy,
}: {
  label: string;
  value: string;
  copy: SslCopy;
}) {
  return (
    <div className="ssl-copy-row">
      <span className="ssl-copy-label">{label}</span>
      <code>{value}</code>
      <CopyButton text={value} label={copy.copy} copiedLabel={copy.copied} />
    </div>
  );
}
