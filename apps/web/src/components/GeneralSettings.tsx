import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Building2, Calendar, Cpu, Database, FileText, FlaskConical, Globe, Info, Layers, Lock, Monitor, RefreshCw, Save, Settings, SlidersHorizontal, Clock } from "lucide-react";
import { useAccountSettings, type General } from "../context/AccountSettings";
import { predictionError } from "../utils/prediction";

function SectionTitle({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  return <header className="general-section-title">{icon}<div><h2>{title}</h2><p>{description}</p></div></header>;
}
export function GeneralSettings() {
  const account = useAccountSettings();
  const [saved, setSaved] = useState(account.value.general);
  const [draft, setDraft] = useState<General>(saved);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  useEffect(() => { if (!dirty) setDraft(account.value.general); setSaved(account.value.general); }, [account.data?.general]);
  const change = <K extends keyof General>(field: K, value: General[K]) => { setDraft(previous => ({ ...previous, [field]: value })); setSuccess(""); setError(""); };
  async function save(event: FormEvent) {
    event.preventDefault(); setError(""); setSuccess(""); setBusy(true);
    try { const result = await account.save("general", { ...draft, workspaceName: draft.workspaceName.trim() });
      setSaved(result.general); setDraft(result.general); setSuccess("Workspace settings saved to your account.");
    } catch (failure) { setError(predictionError(failure)); } finally { setBusy(false); }
  }
  async function changeTheme(appearance: string) {
    setBusy(true); setError(""); setSuccess("");
    try { await account.save("preferences", { appearance }); setSuccess("Theme applied and saved to your account."); }
    catch (failure) { setError(predictionError(failure)); } finally { setBusy(false); }
  }
  const timezones = Array.from(new Set([Intl.DateTimeFormat().resolvedOptions().timeZone, "UTC", "Africa/Casablanca", "Europe/Paris", "America/New_York", "Asia/Dubai", draft.timezone]));
  return <form className="settings-general" onSubmit={event => void save(event)}>
    <p className="general-intro">Basic configuration for your MLOpsLite workspace.</p>
    <section className="general-banner">
      <div className="general-workspace-logo"><img src="/logo.png" alt="" /></div>
      <div className="general-banner-copy"><h2>Workspace Configuration</h2><p>Manage your workspace identity, defaults, and general behavior.</p></div>
      <div className="general-banner-art" aria-hidden="true"><svg viewBox="0 0 500 120" preserveAspectRatio="none"><path fill="#e4fbea" d="M0 120Q90 20 180 65T350 35T500 0V120Z"/><path fill="#baf1cb" d="M100 120Q220 25 290 65T500 15V120Z"/></svg><span><Settings size={35}/></span></div>
    </section>
    {account.isError && <p role="alert">Could not load saved settings. <button type="button" onClick={() => void account.refetch()}>Retry</button></p>}
    <fieldset disabled={busy || account.isPending || account.isError} className="settings-editable-fields">
    <div className="general-columns">
      <div className="general-column">
        <section className="profile-card general-details">
          <SectionTitle icon={<Layers/>} title="Workspace Details" description="Core information about your MLOpsLite workspace." />
          <div className="general-details-fields">
            <label className="general-wide">Workspace Name <em>*</em><span className="general-input"><Building2/><input required maxLength={100} value={draft.workspaceName} onChange={event => change("workspaceName",event.target.value)}/></span></label>
            <label>Default Project Visibility <Info className="general-help" aria-label="Managed by the workspace server"/><span className="general-input"><Lock/><select disabled aria-label="Default Project Visibility"><option>Private (invited members only)</option></select></span></label>
            <label>Default Experiment Tracking<span className="general-input"><FlaskConical/><select disabled aria-label="Default Experiment Tracking"><option>MLflow</option></select></span></label>
            <label>Default Storage<span className="general-input"><Database/><select disabled aria-label="Default Storage"><option>MinIO (S3)</option></select></span></label>
          </div>
        </section>
        <section className="profile-card general-behavior">
          <SectionTitle icon={<SlidersHorizontal/>} title="Workspace Behavior" description="Workspace services are managed by the server." />
          <div className="general-behavior-row"><FlaskConical size={22}/><div><strong>Auto-save experiments</strong><p>Save unfinished experiment form drafts in this browser.</p></div>
            <button type="button" role="switch" aria-label="Save experiment form drafts" aria-checked={draft.saveDrafts} className="general-switch" onClick={() => change("saveDrafts", !draft.saveDrafts)}><span/></button></div>
          <div className="general-behavior-row"><FileText size={22}/><div><strong>Enable activity logs</strong><p>Activity logging follows the server configuration. <Link to="/app/settings?tab=activity">View logs</Link></p></div>
            <button type="button" role="switch" aria-label="Enable activity logs" aria-checked="true" disabled title="Activity logs are required by the server" className="general-switch"><span/></button></div>
          <div className="general-behavior-row"><RefreshCw size={22}/><div><strong>Check for updates</strong><p>Check published MLOpsLite releases when opening the workspace.</p></div>
            <button type="button" role="switch" aria-label="Check for updates" aria-checked={draft.checkUpdates} className="general-switch" onClick={() => change("checkUpdates", !draft.checkUpdates)}><span/></button></div>
        </section>
      </div>
      <div className="general-column">
        <section className="profile-card general-regional">
          <SectionTitle icon={<Globe/>} title="Regional & Display" description="Set your language, theme, and time zone." />
          <div className="general-option-list">
            <label><span><Globe/>Language</span><select aria-label="Formatting language" value={draft.language} onChange={event => change("language",event.target.value)}><option value="en">English</option><option value="fr">Français</option><option value="ar">العربية</option></select></label>
            <label><span><Monitor/>Theme</span><select aria-label="Theme" value={account.value.preferences.appearance} onChange={event => void changeTheme(event.target.value)}><option value="light">Light</option><option value="dark">Dark</option><option value="system">System</option></select></label>
            <label><span><Clock/>Time zone</span><select value={draft.timezone} onChange={event => change("timezone",event.target.value)}>{timezones.map(zone => <option key={zone}>{zone}</option>)}</select></label>
            <label><span><Calendar/>Date format</span><select value={draft.dateFormat} onChange={event => change("dateFormat",event.target.value)}><option value="medium">Jan 31, 2026</option><option value="day-first">31/01/2026</option><option value="iso">2026-01-31</option></select></label>
            <label><span><span className="general-number-icon">123</span>Number format</span><select value={draft.numberFormat} onChange={event => change("numberFormat",event.target.value)}><option value="en-US">1,234.56</option><option value="fr-FR">1 234,56</option><option value="de-DE">1.234,56</option><option value="ar-MA">Arabic (Morocco)</option></select></label>
          </div>
        </section>
        <section className="profile-card general-resources">
          <SectionTitle icon={<Database/>} title="Data & Resources" description="Default settings for data handling and resources." />
          <div className="general-option-list">
            <label><span><FileText/>Default data format</span><select value={draft.dataFormat} onChange={event => change("dataFormat",event.target.value)}><option value="parquet">Parquet (.parquet)</option><option value="csv">CSV (.csv)</option><option value="json">JSON (.json)</option></select></label>
            <label><span><Cpu/>Default compute</span><select disabled><option>Local / Docker</option></select></label>
          </div>
        </section>
      </div>
    </div>
    <div className="general-feedback">{error ? <p className="profile-error" role="alert">{error}</p> : success ? <p className="profile-success" role="status">{success}</p> : <p className="general-scope-note"><Info size={13}/>Theme applies immediately across the app. Other editable choices are saved to your account with Save Changes.</p>}</div>
    <footer className="general-actions"><button type="button" onClick={() => { setDraft(saved); setSuccess(""); setError(""); }} disabled={!dirty}>Discard</button><button type="submit" className="general-save" disabled={!dirty || !draft.workspaceName.trim()}><Save size={16}/>{busy ? "Saving…" : "Save Changes"}</button></footer>
    </fieldset>
  </form>;
}
