import { uiText, useUiLanguage } from "../i18n";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { BriefcaseBusiness, Building2, Calendar, CheckCircle2, Clock, Crown, Globe, Layers, Mail, MapPin, Monitor, Pencil, Save, SlidersHorizontal, UserRound } from "lucide-react";
import { api } from "../api/client";
import type { User } from "../api/types";
import { useAuth } from "../context/AuthContext";
import { workspaceFeatures } from "../config/workspace";
import { useAccountSettings, useFormatters } from "../context/AccountSettings";

interface Details { jobTitle: string; organization: string; location: string; bio: string; avatar: string; language: string; timezone: string; appearance: string }
export function ProfileSettings() {
  useUiLanguage();
  const { user, updateProfile } = useAuth();
  const account = useAccountSettings();
  const format = useFormatters();
  const [saved, setSaved] = useState<Details>(account.value.profile);
  const [details, setDetails] = useState(saved);
  const [name, setName] = useState(user?.full_name ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const photoInput = useRef<HTMLInputElement>(null);
  useEffect(() => { const next = account.value.profile; setSaved(next); setDetails(next); setMessage(""); setError(""); }, [user?.id, account.data?.profile]);
  useEffect(() => { setName(user?.full_name ?? ""); }, [user?.full_name]);
  const field = (key: keyof Details, value: string) => { setDetails(previous => ({ ...previous, [key]: value })); setMessage(""); };
  const initials = (user?.full_name || user?.username || "U").split(/\s+/).map(part => part[0]).slice(0, 2).join("").toUpperCase();
  const role = ({ ADMIN: "Administrator", USER: "User", MAINTAINER: "Maintainer", DEVELOPER: "Developer", VIEWER: "Viewer" } as const)[user?.role ?? "USER"];
  const dirty = name !== (user?.full_name ?? "") || JSON.stringify(details) !== JSON.stringify(saved);
  async function save(event: FormEvent) {
    event.preventDefault(); setError(""); setMessage(""); setSaving(true);
    try {
      const { jobTitle, organization, location, bio, avatar, language, timezone, appearance } = details;
      const { data } = await api.patch<User>("/auth/me", { full_name: name.trim(), profile: { jobTitle, organization, location, bio, avatar }, preferences: { language, timezone, appearance } });
      setSaved(details); updateProfile(data); await account.refetch();
      setMessage("Profile and preferences saved to your account.");
    } catch { setError("Could not save your profile. Please try again."); }
    finally { setSaving(false); }
  }
  function discard() { setName(user?.full_name ?? ""); setDetails(saved); setMessage(""); setError(""); }
  async function choosePhoto(file?: File) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) { setError("Choose a PNG, JPG or WebP image smaller than 2 MB."); return; }
    const reader = new FileReader();
    reader.onload = () => field("avatar", String(reader.result));
    reader.onerror = () => setError("Could not read this image.");
    reader.readAsDataURL(file);
  }
  const avatar = details.avatar || user?.avatar_url;
  const memberSince = user?.created_at ? format.date(user.created_at) : "—";
  const timezones = Array.from(new Set(["UTC", "Africa/Casablanca", "Europe/Paris", "America/New_York", "Asia/Dubai", details.timezone]));
  return <form className="profile-settings" onSubmit={save}>
    <section className="profile-banner" aria-label={uiText("Profile summary")}>
      <div className="profile-avatar-wrap"><div className="profile-avatar">{avatar ? <img src={avatar} alt={uiText("Profile")} /> : initials}</div>
        <input ref={photoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label={uiText("Profile photo")} onChange={event => { void choosePhoto(event.target.files?.[0]); event.target.value = ""; }} />
        <button type="button" className="profile-photo-edit" aria-label={uiText("Change profile photo")} disabled={saving || account.isPending || account.isError} onClick={() => photoInput.current?.click()}><Pencil size={21}/></button>
      </div>
      <div className="profile-identity"><h2>{user?.full_name || user?.username}</h2>{workspaceFeatures.accountManagement && <span className="profile-badge"><Crown size={18}/>{role}</span>}
        <p><Mail size={18}/>{user?.email}</p>{saved.location && <p><MapPin size={18}/>{saved.location}</p>}
      </div>
      <div className="profile-landscape" aria-hidden="true"><svg viewBox="0 0 600 190" preserveAspectRatio="none"><path fill="#e6faeb" d="M0 190Q80 90 140 118T270 65T410 45T600 0V190Z"/><path fill="#caf5d4" d="M90 190Q180 70 270 105T420 70T600 10V190Z"/><path fill="#a1edb4" d="M220 190Q320 110 400 140T600 35V190Z"/></svg><div className="profile-brand-tile"><img src="/logo.png" alt={uiText("")}/></div></div>
    </section>
    <div className="profile-columns">
      <section className="profile-card profile-personal"><header><UserRound size={32}/><div><h2>{uiText("Personal Information")}</h2><p>{uiText("Update your personal details and how others see you.")}</p></div></header>
        <fieldset disabled={saving || account.isPending || account.isError}>
          <label className="profile-wide">{uiText("Full Name ")}<em>*</em><span className="profile-input"><UserRound size={19}/><input required maxLength={200} value={name} onChange={event => {setName(event.target.value); setMessage("");}} autoComplete="name" /></span></label>
          <label>{uiText("Email ")}<em>*</em><span className="profile-input"><Mail size={19}/><input type="email" value={user?.email ?? ""} readOnly autoComplete="email" title={uiText("Email is managed by your administrator")} /></span></label>
          <label>{uiText("Job Title")}<span className="profile-input"><BriefcaseBusiness size={19}/><input value={details.jobTitle} maxLength={100} onChange={event => field("jobTitle", event.target.value)} autoComplete="organization-title" /></span></label>
          <label>{uiText("Organization ")}<span className="profile-optional">{uiText("(optional)")}</span><span className="profile-input"><Building2 size={19}/><input value={details.organization} maxLength={150} onChange={event => field("organization", event.target.value)} autoComplete="organization" /></span></label>
          <label>{uiText("Location")}<span className="profile-input"><MapPin size={19}/><input value={details.location} maxLength={150} onChange={event => field("location", event.target.value)} autoComplete="address-level2" /></span></label>
          <label className="profile-wide">{uiText("Bio")}<textarea value={details.bio} maxLength={300} rows={4} onChange={event => field("bio", event.target.value)} /><small className="profile-counter">{details.bio.length} / 300</small></label>
        </fieldset>
        <p className="profile-storage-note">{uiText("Your profile and photo are saved to your account. Theme and regional choices are shared with Preferences.")}</p>
        {account.isError && <p role="alert">{uiText("Could not load your saved profile. ")}<button type="button" onClick={() => void account.refetch()}>{uiText("Retry")}</button></p>}
        {error && <p className="profile-error" role="alert">{error}</p>}{message && <p className="profile-success" role="status">{uiText(message)}</p>}
        <footer><button type="button" onClick={discard} disabled={!dirty || saving}>{uiText("Discard")}</button><button type="submit" className="profile-save" disabled={!dirty || saving || !name.trim()}><Save size={19}/>{saving ? uiText("Saving…") : uiText("Save Changes")}</button></footer>
      </section>
      <aside className="profile-sidecards"><section className="profile-card"><h2><Layers size={24}/>{uiText("Account Overview")}</h2><dl className="profile-account">
        {workspaceFeatures.accountManagement && <div><dt><Crown size={19}/>{uiText("Role")}</dt><dd><span className="profile-badge"><Crown size={16}/>{role}</span></dd></div>}
        <div><dt><Calendar size={19}/>{uiText("Member since")}</dt><dd>{memberSince}</dd></div>
        <div><dt><Clock size={19}/>{uiText("Last login")}</dt><dd>{account.value.last_login ? format.dateTime(account.value.last_login) : "—"}</dd></div>
        <div><dt><CheckCircle2 size={19}/>{uiText("Account status")}</dt><dd><span className="profile-badge">{user?.is_active === false ? uiText("Inactive") : uiText("Active")}</span></dd></div>
      </dl></section>
      <section className="profile-card"><h2><SlidersHorizontal size={24}/>{uiText("Preferences")}</h2><div className="profile-preferences">
        <label><span><Globe size={20}/>{uiText("Language")}</span><select value={details.language} onChange={event => field("language",event.target.value)} disabled={saving}><option value="en">{uiText("English")}</option><option value="fr">{uiText("Français")}</option><option value="ar">العربية</option></select></label>
        <label><span><Monitor size={20}/>{uiText("Theme")}</span><select aria-label={uiText("Theme")} value={details.appearance} onChange={event => field("appearance",event.target.value)} disabled={saving}><option value="light">{uiText("Light")}</option><option value="dark">{uiText("Dark")}</option><option value="system">{uiText("System")}</option></select></label>
        <label><span><Clock size={20}/>{uiText("Time zone")}</span><select value={details.timezone} onChange={event => field("timezone",event.target.value)} disabled={saving}>{timezones.map(zone=><option key={zone}>{zone}</option>)}</select></label>
      </div></section></aside>
    </div>
  </form>;
}
