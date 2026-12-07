import { uiText, useUiLanguage } from "../i18n";
import { useEffect, useState, type ReactNode } from "react";
import { CalendarDays, ChevronDown, Check, CheckCircle2, Code2, Ellipsis, KeyRound, Layers, Plus, RefreshCw, Shield, Tag, Trash2, X } from "lucide-react";
import { createApiKey, fetchApiKeys, revokeApiKey } from "../api/client";
import type { ApiKey } from "../api/types";
import { useActionFeedback } from "./ActionFeedback";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { useFormatters } from "../context/AccountSettings";
import { CopyButton } from "./CopyButton";
import { useAuth } from "../context/AuthContext";

function CardTitle({ icon, title, description, action }: { icon: ReactNode; title: string; description: string; action?: ReactNode }) {
  useUiLanguage();
  return <header className="apikeys-card-title">{icon}<div><h2>{uiText(title)}</h2><p>{uiText(description)}</p></div>{action}</header>;
}
function UsageIcon() {
  useUiLanguage();
  return <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 18h4v8H3zM12 10h4v16h-4zM21 2h4v24h-4z"/></svg>;
}
function keyStatus(key: ApiKey) {
  return key.is_revoked ? "Revoked" : key.expires_at && new Date(key.expires_at).getTime() <= Date.now() ? "Expired" : "Active";
}
const practices = [
  "Keep your API keys private (do not share or commit them to Git).",
  "Use the least privilege (only the necessary account permissions).",
  "Rotate keys regularly and revoke unused keys.",
  "Set an expiration date for temporary access (e.g., CI/CD, tests).",
];

export function ApiKeysSettings() {
  useUiLanguage();
  const { user } = useAuth();
  const format = useFormatters();
  const access = useQuery({ queryKey: ["account-api-access", user?.id], queryFn: async () => (await api.get<{ requests: number; permissions: string[]; limit_description: string }>("/settings/api-access")).data, retry: false });
  const { confirmAction } = useActionFeedback();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [name, setName] = useState("");
  const [permissions, setPermissions] = useState("");
  const [customScopes, setCustomScopes] = useState<string[]>([]);
  const [expiration, setExpiration] = useState("0");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const message = (err: unknown, fallback: string) => (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;

  async function loadKeys() {
    setLoading(true);
    setError(null);
    try { setKeys(await fetchApiKeys()); }
    catch (err) { setError(message(err, "Unable to load API keys. Please retry.")); }
    finally { setLoading(false); }
  }
  useEffect(() => { void loadKeys(); }, []);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || !permissions || creating) return;
    setCreating(true); setError(null); setNotice("");
    try {
      const scopes = permissions === "read" ? access.data?.permissions.filter(value => value.endsWith(":view"))
        : permissions === "predict" ? ["deployment:view", "deployment:predict"] : permissions === "custom" ? customScopes : undefined;
      if (permissions !== "account" && !scopes?.length) { setError("Select at least one permission."); return; }
      const result = await createApiKey(name.trim(), Number(expiration) || undefined, scopes);
      const fullKey = result.key || result.full_key;
      if (!fullKey) throw new Error("Missing API key");
      setSecret(fullKey); setName(""); setPermissions(""); setExpiration("0"); setCustomScopes([]);
      await loadKeys(); void access.refetch(); setNotice("API key created. Copy it now; it is shown only once.");
    } catch (err) { setError(message(err, "Failed to create API key.")); }
    finally { setCreating(false); }
  }
  async function revoke(key: ApiKey) {
    if (!await confirmAction("Revoke API key?", `Tools using “${key.name}” will lose access immediately.`, "Revoke key")) return;
    setRevoking(key.id); setError(null); setNotice("");
    try { await revokeApiKey(key.id); await loadKeys(); void access.refetch(); setNotice(`API key “${key.name}” revoked.`); }
    catch (err) { setError(message(err, "Failed to revoke API key.")); }
    finally { setRevoking(null); }
  }
  const activeCount = keys.filter(key => keyStatus(key) === "Active").length;

  return <div className="settings-apikeys">
    <p className="apikeys-intro">{uiText("Create and manage API keys to access the MLOpsLite API programmatically.")}</p>
    <section className="apikeys-banner">
      <span className="apikeys-banner-icon"><Code2/></span><div className="apikeys-banner-copy"><h2>{uiText("API Keys")}</h2><p>{uiText("Generate secure API keys to integrate MLOpsLite with your tools, scripts, and CI/CD pipelines.")}</p></div>
      <div className="apikeys-banner-art" aria-hidden="true"><svg className="apikeys-banner-waves" viewBox="0 0 600 140" preserveAspectRatio="none"><path d="M0 140C150 60 180 75 310 0H600V140Z" fill="#edffed"/><path d="M65 140C210 65 270 90 390 0H600V140Z" fill="#dbffde"/><path d="M180 140C290 90 355 75 450 0H600V140Z" fill="#baffca"/><path d="M285 140C390 95 400 70 530 0H600V140Z" fill="#9affb5"/><path d="M380 140C470 115 470 65 600 28V140Z" fill="#70ffa1"/><path d="M450 140C510 125 540 90 600 80V140Z" fill="#35fa77"/></svg><span><Code2/></span></div>
    </section>
    {error && <div className="apikeys-error" role="alert">{error}<button type="button" onClick={() => { void loadKeys(); void access.refetch(); }}><RefreshCw size={14}/>{uiText("Retry")}</button></div>}
    {notice && <p className="apikeys-notice" role="status">{uiText(notice)}</p>}
    {secret && <section className="apikeys-secret" aria-label={uiText("New API key")}><div><strong>{uiText("Copy your new API key")}</strong><button type="button" onClick={() => { setSecret(null); setNotice(""); }} aria-label={uiText("Dismiss new API key")}><X size={17}/></button></div><p>{uiText("This key is shown only once. Store it somewhere secure.")}</p><div><code>{secret}</code><CopyButton text={secret} label={uiText("Copy API key")} className="" iconSize={15} idleText="Copy"/></div></section>}
    <div className="apikeys-main-grid">
      <section className="profile-card apikeys-create">
        <CardTitle icon={<KeyRound/>} title={uiText("Create New API Key")} description={uiText("Generate a new API key with a name, scope, and optional expiration.")}/>
        <form onSubmit={event => void create(event)}>
          <label htmlFor="apikey-name">{uiText("Key Name ")}<em>*</em></label><span className="apikeys-input"><Tag size={17}/><input id="apikey-name" required maxLength={100} value={name} onChange={event => setName(event.target.value)} placeholder={uiText("e.g., ci-deploy, experiment-runner")}/></span>
          <label htmlFor="apikey-permissions">{uiText("Permissions (Scopes) ")}<em>*</em></label><span className="apikeys-input apikeys-permissions-input"><Layers size={17}/><select id="apikey-permissions" required value={permissions} onChange={event => setPermissions(event.target.value)} aria-describedby="apikey-permissions-note"><option value="" disabled>{uiText("Select permissions...")}</option><option value="account">{uiText("Account permissions")}</option><option value="read">{uiText("Read-only")}</option><option value="predict">{uiText("Predictions and deployment metadata")}</option><option value="custom">{uiText("Custom permissions")}</option></select><ChevronDown size={16} className="apikeys-select-chevron"/></span>
          <p id="apikey-permissions-note" className="apikeys-field-note">{uiText("Restrictions are enforced by the server and cannot exceed your account's permissions.")}</p>
          {permissions === "custom" && <fieldset className="settings-scope-picker"><legend>{uiText("Allowed operations")}</legend>{access.data?.permissions.map(scope => <label key={scope}><input type="checkbox" checked={customScopes.includes(scope)} onChange={event => setCustomScopes(previous => event.target.checked ? [...previous, scope] : previous.filter(item => item !== scope))}/>{scope}</label>)}{access.isError && <p role="alert">{uiText("Permissions could not be loaded.")}<button type="button" onClick={() => void access.refetch()}>{uiText("Retry")}</button></p>}</fieldset>}
          <label htmlFor="apikey-expiration">{uiText("Expiration ")}<span>{uiText("(optional)")}</span></label><span className="apikeys-input"><CalendarDays size={17}/><select id="apikey-expiration" value={expiration} onChange={event => setExpiration(event.target.value)}><option value="0">{uiText("No expiration")}</option><option value="7">{uiText("In 7 days")}</option><option value="30">{uiText("In 30 days")}</option><option value="90">{uiText("In 90 days")}</option><option value="365">{uiText("In 1 year")}</option></select><ChevronDown size={16} className="apikeys-select-chevron"/></span>
          <footer><button className="apikeys-primary" type="submit" disabled={creating}><Plus size={17}/>{creating ? uiText("Creating…") : uiText("Create API Key")}</button></footer>
        </form>
      </section>
      <section className="profile-card apikeys-list">
        <CardTitle icon={<Layers/>} title={uiText(`Your API Keys (${keys.length})`)} description={uiText("Manage your existing API keys.")} action={<button type="button" className="apikeys-refresh" aria-label={uiText("Refresh API keys")} disabled={loading} onClick={() => { void loadKeys(); void access.refetch(); }}><RefreshCw size={16} className={loading ? "animate-spin" : undefined}/></button>}/>
        <div className="apikeys-table-scroll" aria-busy={loading}><table><thead><tr><th>{uiText("Name")}</th><th>{uiText("Scopes")}</th><th>{uiText("Created")}</th><th>{uiText("Expires")}</th><th>{uiText("Status")}</th><th><span className="sr-only">{uiText("Actions")}</span></th></tr></thead><tbody>{keys.map(key => {
          const status = keyStatus(key);
          const scopes = key.scopes?.permissions as string[] | undefined;
          return <tr key={key.id}><td><div className="apikeys-key-name"><KeyRound size={17}/><span title={uiText(key.name)}>{key.name}</span></div><small>{key.key_prefix}{uiText(" · Last used: ")}{key.last_used_at ? format.dateTime(key.last_used_at) : uiText("Never")}</small></td><td><span className="apikeys-scope" title={scopes?.join(", ")}>{key.scopes ? scopes ? scopes.length + " permissions" : uiText("Legacy restrictions") : uiText("Account")}</span></td><td>{format.date(key.created_at)}</td><td>{key.expires_at ? format.date(key.expires_at) : "—"}</td><td><span className="apikeys-status" data-status={status}>{status === "Active" && <CheckCircle2 size={11} className="apikeys-active-icon"/>} {uiText(status)}</span></td><td><details className="apikeys-actions"><summary aria-label={uiText(`Actions for ${key.name}`)} title={uiText(`Actions for ${key.name}`)}><Ellipsis size={17}/></summary><div className="apikeys-actions-menu"><button type="button" aria-label={uiText(`Revoke ${key.name}`)} disabled={key.is_revoked || revoking === key.id} onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); void revoke(key); }}><Trash2 size={14}/>{uiText("Revoke key")}</button></div></details></td></tr>;
        })}</tbody></table></div>
        {!keys.length && <p className="apikeys-empty">{loading ? uiText("Loading API keys…") : error ? uiText("API keys unavailable. Retry to load your keys.") : uiText("No API keys yet. Create your first key to get started.")}</p>}
      </section>
    </div>
    <div className="apikeys-bottom-grid">
      <section className="profile-card apikeys-usage"><CardTitle icon={<UsageIcon/>} title={uiText("Usage & Limits")} description={uiText("An overview of your API access.")}/><div className="apikeys-usage-grid"><div className="apikeys-active-count"><Layers size={26}/><div><strong>{loading || error ? "—" : activeCount}</strong><p>{uiText("Active API keys")}</p></div></div><div className="apikeys-request-count"><span className="apikeys-usage-ring" aria-hidden="true">—</span><div><strong>{access.data ? format.number(access.data.requests) : access.isError ? uiText("Unavailable") : uiText("Loading…")}</strong><p>{uiText("Requests · all time")}</p></div></div></div><p className="apikeys-field-note">{access.data?.limit_description ?? uiText("Loading quota information…")}</p>{access.isError && <button type="button" onClick={() => void access.refetch()}>{uiText("Retry usage")}</button>}</section>
      <section className="profile-card apikeys-practices"><CardTitle icon={<Shield/>} title={uiText("Best Practices")} description={uiText("Keep your API keys secure and only grant the permissions you need.")}/><ul>{practices.map(practice => <li key={practice}><Check size={20}/><span>{practice}</span></li>)}</ul></section>
    </div>
  </div>;
}
