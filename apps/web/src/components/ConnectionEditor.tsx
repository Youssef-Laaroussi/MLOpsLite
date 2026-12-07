import { uiText, useUiLanguage } from "../i18n";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Save, Send, Trash2, X } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { predictionError } from "../utils/prediction";

export type ConnectionKind = "github" | "kubernetes" | "email" | "slack" | "webhook";
export type Connection = { kind: ConnectionKind; config: Record<string, string | number>; credentials_saved: boolean;
  status: string; verified_at: string | null; last_error: string | null };
type Inventory = { connections: Connection[]; libraries: Record<string, { status: string; version: string | null }>; smtp_available: boolean; database_type: string };
export function useConnections() {
  const { user } = useAuth();
  return useQuery({ queryKey: ["account-connections", user?.id], queryFn: async () => (await api.get<Inventory>("/settings/connections")).data,
    enabled: Boolean(user?.id), staleTime: 30000, retry: false });
}
const names = { github: "GitHub", kubernetes: "Kubernetes", email: "Email", slack: "Slack", webhook: "Webhook" };
const fields: Record<ConnectionKind, { key: string; label: string; type?: string; secret?: boolean; optional?: boolean }[]> = {
  github: [{ key: "repository", label: "Repository (owner/repository)" }, { key: "token", label: "Access token (optional for public repositories)", secret: true, optional: true }],
  kubernetes: [{ key: "url", label: "Kubernetes API URL", type: "url" }, { key: "namespace", label: "Namespace" },
    { key: "token", label: "Service-account token", secret: true }, { key: "ca_certificate", label: "CA certificate (PEM, optional)", secret: true, optional: true }],
  email: [{ key: "smtp_host", label: "SMTP host" }, { key: "smtp_port", label: "SMTP port", type: "number" },
    { key: "smtp_user", label: "SMTP username", optional: true }, { key: "password", label: "SMTP password", secret: true, optional: true },
    { key: "from_email", label: "Sender email", type: "email" }],
  slack: [{ key: "url", label: "Slack incoming webhook URL", secret: true, type: "url" }],
  webhook: [{ key: "url", label: "Webhook endpoint URL", secret: true, type: "url" }, { key: "secret", label: "HMAC signing secret (optional)", secret: true, optional: true }],
};
export function ConnectionEditor({ kind, connection, onClose, onSaved }: {
  kind: ConnectionKind; connection?: Connection; onClose: () => void; onSaved: () => void | Promise<void>;
}) {
  useUiLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [config, setConfig] = useState<Record<string, string | number>>({ namespace: "default", smtp_port: 587, tls: "starttls", ...connection?.config });
  const [credentials, setCredentials] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) { if (element.showModal) element.showModal(); else element.setAttribute("open", ""); }
    return () => { if (element?.open && element.close) element.close(); };
  }, []);
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const allowed = new Set(fields[kind].filter(field => !field.secret).map(field => field.key));
    if (kind === "email") allowed.add("tls");
    try {
      const result = await api.put<{ message: string }>("/settings/connections/" + kind, {
        config: Object.fromEntries(Object.entries(config).filter(([key]) => allowed.has(key))), credentials,
      });
      setCredentials({}); setNotice(result.data.message); await onSaved();
    } catch (failure) { setError(predictionError(failure)); } finally { setBusy(false); }
  }
  async function check() {
    setBusy(true); setError("");
    try {
      const result = await api.post<{ message: string }>("/settings/connections/" + kind + "/check");
      setNotice(result.data.message); await onSaved();
    } catch (failure) { setError(predictionError(failure)); } finally { setBusy(false); }
  }
  async function testDelivery() {
    setBusy(true); setError("");
    try { const result = await api.post<{ message: string }>("/settings/notifications/test", { channel: kind }); setNotice(result.data.message); }
    catch (failure) { setError(predictionError(failure)); } finally { setBusy(false); }
  }
  async function disconnect() {
    setBusy(true); setError("");
    try { await api.delete("/settings/connections/" + kind); await onSaved(); onClose(); }
    catch (failure) { setError(predictionError(failure)); } finally { setBusy(false); }
  }
  return <dialog ref={dialog} className="settings-integration-dialog settings-connection-editor" aria-label={names[kind] + " connection"}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header><h2>{names[kind]}{uiText(" Connection")}</h2><button type="button" aria-label={uiText("Close integration details")} disabled={busy} onClick={onClose}><X size={19}/></button></header>
    <p>{uiText("Credentials are encrypted on the server and are never returned after saving. Leave a saved credential blank to keep it.")}</p>
    {kind === "kubernetes" && <p>{uiText("Verifies cluster access for external workloads. MLOpsLite model serving currently uses Docker.")}</p>}
    {kind === "email" && <p>{uiText("Notifications are sent to your account's email address. SMTP authentication is checked without sending a message.")}</p>}
    {(kind === "kubernetes" || kind === "webhook" || kind === "email") && <p>{uiText("Custom destinations must be approved by the installation's administrator.")}</p>}
    <form onSubmit={event => void save(event)}><fieldset disabled={busy} className="settings-connection-fields">
      {fields[kind].map(field => <label key={field.key}>{uiText(field.label)}
        {field.key === "ca_certificate" ? <textarea rows={4} value={credentials[field.key] ?? ""} onChange={event => setCredentials(previous => ({ ...previous, [field.key]: event.target.value }))} placeholder={connection?.credentials_saved ? "Saved certificate: leave blank to keep" : "Optional trusted CA certificate"}/>
          : <input type={field.type ?? (field.secret ? "password" : "text")} autoComplete={field.secret ? "off" : undefined}
              required={!field.optional && !(field.secret && connection?.credentials_saved)} maxLength={field.secret ? 65536 : 2000}
              value={field.secret ? credentials[field.key] ?? "" : config[field.key] ?? ""}
              placeholder={field.secret && connection?.credentials_saved ? "Saved: leave blank to keep" : undefined}
              min={field.type === "number" ? 1 : undefined} max={field.type === "number" ? 65535 : undefined}
              onChange={event => field.secret ? setCredentials(previous => ({ ...previous, [field.key]: event.target.value })) : setConfig(previous => ({ ...previous, [field.key]: event.target.value }))}/>}
      </label>)}
      {kind === "email" && <label>{uiText("Transport security")}<select value={config.tls ?? "starttls"} onChange={event => setConfig({ ...config, tls: event.target.value })}><option value="starttls">{uiText("STARTTLS")}</option><option value="ssl">{uiText("TLS (implicit SSL)")}</option></select></label>}
      <button type="submit"><Save size={14}/>{busy ? uiText("Verifying…") : uiText("Save connection")}</button>
    </fieldset></form>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{uiText(notice)}</p>}
    {connection && <footer><button type="button" disabled={busy} onClick={() => void check()}>{uiText("Check connection")}</button>
      {(["email", "slack", "webhook"] as string[]).includes(kind) && <button type="button" disabled={busy} onClick={() => void testDelivery()}><Send size={14}/>{uiText("Send test notification")}</button>}
      <button type="button" disabled={busy} onClick={() => void disconnect()}><Trash2 size={14}/>{uiText("Disconnect")}</button></footer>}
  </dialog>;
}
