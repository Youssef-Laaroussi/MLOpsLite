import { uiText, useUiLanguage } from "../i18n";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Box, Check, ChevronDown, Code2, Cpu, Database, FileText, Folder, Globe, Layers, Monitor, Moon, RefreshCw, Settings, Sun } from "lucide-react";
import { fetchProjects } from "../api/client";
import { useAccountSettings, preferenceDefaults, type Preferences } from "../context/AccountSettings";
import { predictionError } from "../utils/prediction";

export function PreferencesIcon({ size = 24 }: { size?: number }) {
  useUiLanguage();
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 7h9m5 0h6M11 4v6m5-6v6M2 17h4m8 0h8"/><circle cx="10" cy="17" r="4"/></svg>;
}
function CardTitle({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  useUiLanguage();
  return <header className="preferences-card-title"><span>{icon}</span><div><h2>{uiText(title)}</h2><p>{uiText(description)}</p></div></header>;
}
function SelectField({ label, value, onChange, children, icon, disabled = false }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode; icon?: ReactNode; disabled?: boolean }) {
  useUiLanguage();
  return <label className="preferences-field"><span>{uiText(label)}</span><span className="preferences-input">{icon}<select value={value} onChange={event => onChange(event.target.value)} disabled={disabled}>{children}</select><ChevronDown size={16} className="preferences-chevron"/></span></label>;
}
function Toggle({ label, checked, onChange, disabled = false }: { label: string; checked: boolean; onChange: () => void; disabled?: boolean }) {
  useUiLanguage();
  return <div className="preferences-toggle-row"><span>{uiText(label)}</span><button type="button" role="switch" aria-label={uiText(label)} aria-checked={checked} className="preferences-toggle" disabled={disabled} title={disabled ? "Model versioning is required by the server" : undefined} onClick={onChange}><span/></button></div>;
}

export function PreferencesSettings() {
  useUiLanguage();
  const account = useAccountSettings();
  const [preferences, setPreferences] = useState(account.value.preferences);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const projects = useQuery({ queryKey: ["preferences-projects", account.value.user_id], queryFn: fetchProjects, retry: false });
  useEffect(() => { setPreferences(account.value.preferences); }, [account.data?.preferences]);
  async function save(patch: Partial<Preferences>) {
    const previous = preferences;
    setPreferences({ ...previous, ...patch }); setBusy(true); setError(""); setFeedback("");
    try { const result = await account.save("preferences", patch); setPreferences(result.preferences); setFeedback("Preferences applied and saved to your account."); }
    catch (failure) { setPreferences(previous); setError(predictionError(failure)); } finally { setBusy(false); }
  }
  function change<K extends keyof Preferences>(field: K, value: Preferences[K]) { void save({ [field]: value }); }
  const zones = Array.from(new Set(["Africa/Casablanca", "UTC", "Europe/Paris", "America/New_York", "Asia/Dubai", preferences.timezone]));
  const timeZoneLabel = (zone: string) => {
    const offset = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "longOffset" }).formatToParts(new Date()).find(part => part.type === "timeZoneName")?.value;
    return `${zone} (${offset === "GMT" ? "GMT+00:00" : offset})`;
  };
  const sampleDate = new Date("2026-11-19T12:00:00Z");
  return <div className="settings-preferences">
    <p className="preferences-intro">{uiText("Customize your MLOpsLite experience, workspace defaults, and working environment.")}</p>
    <section className="preferences-banner"><span className="preferences-banner-icon"><PreferencesIcon/></span><div className="preferences-banner-copy"><h2>{uiText("Preferences")}</h2><p>{uiText("Personalize the look, behavior, and default settings of your MLOpsLite workspace.")}</p></div><div className="preferences-banner-art" aria-hidden="true"><svg className="preferences-waves" viewBox="0 0 600 140" preserveAspectRatio="none"><path d="M0 140C150 60 180 75 310 0H600V140Z" fill="#edffed"/><path d="M65 140C210 65 270 90 390 0H600V140Z" fill="#dbffde"/><path d="M180 140C290 90 355 75 450 0H600V140Z" fill="#baffca"/><path d="M285 140C390 95 400 70 530 0H600V140Z" fill="#9affb5"/><path d="M380 140C470 115 470 65 600 28V140Z" fill="#70ffa1"/><path d="M450 140C510 125 540 90 600 80V140Z" fill="#35fa77"/></svg><span><Settings/></span></div></section>
    {account.isError && <p role="alert">{uiText("Could not load preferences.")}<button type="button" onClick={() => void account.refetch()}>{uiText("Retry")}</button></p>}
    <fieldset disabled={busy || account.isPending || account.isError} className="settings-editable-fields"><div className="preferences-grid">
      <section className="profile-card preferences-appearance"><CardTitle icon={<Monitor/>} title={uiText("Appearance")} description={uiText("Customize the interface look and feel.")}/><div className="preferences-theme-options" role="group" aria-label={uiText("Appearance")}>{([["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "System", Monitor]] as const).map(([value, label, Icon]) => <button key={value} type="button" aria-pressed={preferences.appearance === value} onClick={() => change("appearance", value)}><Icon size={24}/><span>{uiText(label)}</span>{preferences.appearance === value && <span className="preferences-selected"><Check size={11}/></span>}</button>)}</div></section>
      <section className="profile-card preferences-region"><CardTitle icon={<Globe/>} title={uiText("Language & Region")} description={uiText("Set your language, timezone, and regional format.")}/><div className="preferences-fields"><SelectField label={uiText("Language")} value={preferences.language} onChange={value => void save({language:value as Preferences["language"],numberFormat:{en:"en-US",fr:"fr-FR",ar:"ar-MA"}[value]})}><option value="en">{uiText("English")}</option><option value="fr">{uiText("Français")}</option><option value="ar">العربية</option></SelectField><SelectField label={uiText("Timezone")} value={preferences.timezone} onChange={value => change("timezone", value)}>{zones.map(zone => <option key={zone} value={zone}>{timeZoneLabel(zone)}</option>)}</SelectField><SelectField label={uiText("Date format")} value={preferences.dateFormat} onChange={value => change("dateFormat", value as Preferences["dateFormat"])}><option value="medium">{sampleDate.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric", timeZone: "UTC" })}</option><option value="day-first">19/11/2026</option><option value="iso">2026-11-19</option></SelectField></div></section>
      <section className="profile-card preferences-workspace"><CardTitle icon={<Layers/>} title={uiText("Workspace Defaults")} description={uiText("Default settings for new projects, experiments, and runs.")}/><div className="preferences-fields"><SelectField label={uiText("Default project")} value={preferences.project} onChange={value => change("project", value)} icon={<Folder size={16}/>} disabled={projects.isPending || projects.isError}><option value="">{projects.isPending ? uiText("Loading projects…") : projects.isError ? uiText("Projects unavailable") : uiText("No default project")}</option>{projects.data?.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}{preferences.project && !projects.data?.some(project => project.id === preferences.project) && <option value={preferences.project}>{uiText("Saved project (unavailable)")}</option>}</SelectField><SelectField label={uiText("Compute type")} value={preferences.compute} onChange={value => change("compute", value as Preferences["compute"])} icon={<Cpu size={16}/>}><option value="cpu">{uiText("CPU")}</option><option value="gpu" disabled title={uiText("This installation serves models on CPU")}>{uiText("GPU")}</option></SelectField><SelectField label={uiText("Logging level")} value={preferences.logging} onChange={value => change("logging", value)} icon={<FileText size={16}/>} >{["DEBUG", "INFO", "WARNING", "ERROR"].map(level => <option key={level}>{level}</option>)}</SelectField><SelectField label={uiText("Dashboard refresh")} value={preferences.refresh} onChange={value => change("refresh", value)} icon={<RefreshCw size={16}/>} >{[5, 15, 30, 60].map(seconds => <option key={seconds} value={seconds}>{uiText("Every ")}{seconds}{uiText(" seconds")}</option>)}</SelectField></div></section>
      <section className="profile-card preferences-data"><CardTitle icon={<Box/>} title={uiText("Data & Model Defaults")} description={uiText("Default options for datasets, artifacts, and model storage.")}/><div className="preferences-fields"><SelectField label={uiText("Default artifact storage")} value={preferences.storage} onChange={value => change("storage", value as Preferences["storage"])} disabled icon={<Database size={16}/>}><option value="minio">{uiText("MinIO (S3 compatible)")}</option><option value="server">{uiText("Workspace default")}</option></SelectField><SelectField label={uiText("Default model format")} value={preferences.modelFormat} onChange={value => change("modelFormat", value as Preferences["modelFormat"])} icon={<Box size={16}/>}><option value="mlflow">{uiText("MLflow (recommended)")}</option><option value="onnx" disabled title={uiText("Serving requires the MLflow contract")}>{uiText("ONNX")}</option><option value="pickle" disabled title={uiText("Serving requires the MLflow contract")}>{uiText("Pickle")}</option></SelectField><Toggle label={uiText("Enable model versioning")} checked={preferences.modelVersioning} disabled onChange={() => {}}/></div></section>
      <section className="profile-card preferences-editor"><CardTitle icon={<Code2/>} title={uiText("Editor & Logs")} description={uiText("Customize the code editor and log display.")}/><div className="preferences-fields"><SelectField label={uiText("Editor theme")} value={preferences.editorTheme} onChange={value => change("editorTheme", value)}><option value="vscode-light">{uiText("VS Code Light")}</option><option value="vscode-dark">{uiText("VS Code Dark")}</option><option value="github">{uiText("GitHub")}</option></SelectField><SelectField label={uiText("Font size")} value={preferences.fontSize} onChange={value => change("fontSize", value)}>{["12", "13", "14", "15", "16", "18", "20"].map(size => <option key={size} value={size}>{size}{uiText(" px")}</option>)}</SelectField><Toggle label={uiText("Show timestamps in logs")} checked={preferences.timestamps} onChange={() => change("timestamps", !preferences.timestamps)}/></div></section>
      <section className="preferences-reset"><RefreshCw/><div><h2>{uiText("Reset Preferences")}</h2><p>{uiText("Restore all preferences to their default values.")}</p></div><button type="button" onClick={() => void save({...preferenceDefaults})}><RefreshCw size={15}/>{uiText("Reset to Default")}</button></section>
    </div></fieldset>
    <footer className="preferences-feedback"><p>{uiText("Preferences are saved automatically to your account. Server capabilities remain managed by your workspace.")}</p>{error ? <p role="alert">{error}</p> : <p role="status">{uiText(feedback)}</p>}</footer>
  </div>;
}
