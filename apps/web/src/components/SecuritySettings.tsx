import { uiText, useUiLanguage } from "../i18n";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock, Download, Eye, EyeOff, KeyRound, LockKeyhole, LogIn, LogOut, Monitor, QrCode, RefreshCw, ShieldCheck, X } from "lucide-react";
import { api } from "../api/client";
import type { AuthTokens } from "../api/types";
import { useAuth } from "../context/AuthContext";
import { useFormatters } from "../context/AccountSettings";
import { CopyButton } from "./CopyButton";
import { predictionError } from "../utils/prediction";

type SecurityEvent = { id: string; label: string; category: string; timestamp: string; ip_address: string | null };
type SecurityStatus = { two_factor_enabled: boolean; current_session_id: string | null; recovery_codes_remaining: number;
  sessions: { id: string; user_agent: string; ip_address: string | null; last_seen_at: string; current: boolean }[] };
type Enrollment = { secret: string; qr_image: string; expires_at: string };
const emptyPasswords = { current: "", next: "", confirm: "" };
const passwordFields = [["current", "Current password", "current-password"], ["next", "New password", "new-password"], ["confirm", "Confirm new password", "new-password"]] as const;
function CardTitle({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  useUiLanguage();
  return <header className="security-card-title">{icon}<div><h2>{uiText(title)}</h2><p>{uiText(description)}</p></div></header>;
}
function failureMessage(failure: unknown) {
  const detail = (failure as { response?: { data?: { detail?: { message?: string } } } })?.response?.data?.detail;
  return typeof detail?.message === "string" ? detail.message : predictionError(failure);
}
function SecurityQrIcon() {
  useUiLanguage();
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M2 2h7v7H2V2Zm1 1v5h5V3H3Zm1 1h3v3H4V4Zm11-2h7v7h-7V2Zm1 1v5h5V3h-5Zm1 1h3v3h-3V4ZM2 15h7v7H2v-7Zm1 1v5h5v-5H3Zm1 1h3v3H4v-3Z" />
    <path d="M11 2h2v2h-2zM11 6h2v3h-2zM2 11h3v2H2zM7 11h2v2H7zM11 11h3v3h-3zM16 11h2v2h-2zM20 11h2v3h-2zM11 16h2v2h-2zM15 15h3v3h-3zM20 16h2v3h-2zM11 20h3v2h-3zM16 20h2v2h-2zM20 21h2v1h-2z" />
  </svg>;
}
export function SecuritySettings() {
  useUiLanguage();
  const auth = useAuth();
  const format = useFormatters();
  const [passwords, setPasswords] = useState(emptyPasswords);
  const [visible, setVisible] = useState({ current: false, next: false, confirm: false });
  const [passwordOtp, setPasswordOtp] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [mode, setMode] = useState<"enroll" | "disable" | "sessions" | null>(null);
  const [confirmationPassword, setConfirmationPassword] = useState("");
  const [code, setCode] = useState("");
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const upgradeAttempted = useRef(false);
  const security = useQuery({ queryKey: ["account-security", auth.user?.id], queryFn: async () => (await api.get<SecurityStatus>("/auth/security")).data,
    enabled: Boolean(auth.user?.id), retry: false, refetchInterval: 30000 });
  const activity = useQuery({ queryKey: ["account-security-activity", auth.user?.id],
    queryFn: async ({ signal }) => (await api.get<{ events: SecurityEvent[] }>("/auth/security/activity", { signal })).data.events,
    enabled: Boolean(auth.user?.id), retry: false, staleTime: 30000 });
  async function prepareSession() {
    try {
      const response = await api.post<{ tokens: AuthTokens | null }>("/auth/security/session");
      if (response.data.tokens) auth.acceptTokens(response.data.tokens);
      await security.refetch();
    } catch (failure) { setError(failureMessage(failure)); }
  }
  useEffect(() => {
    if (security.data && !security.data.current_session_id && !upgradeAttempted.current) {
      upgradeAttempted.current = true; void prepareSession();
    }
  }, [security.data?.current_session_id]);
  async function updatePassword(event: FormEvent) {
    event.preventDefault(); setError(""); setSuccess("");
    if (passwords.next !== passwords.confirm) { setError("New passwords do not match."); return; }
    if (new TextEncoder().encode(passwords.next).length > 72) { setError("Use a password of at most 72 UTF-8 bytes."); return; }
    setSaving(true);
    try {
      const response = await api.post<{ tokens: AuthTokens }>("/auth/password", { current_password: passwords.current,
        new_password: passwords.next, confirm_password: passwords.confirm, ...(passwordOtp ? { otp_code: passwordOtp } : {}) });
      auth.acceptTokens(response.data.tokens);
      setPasswords(emptyPasswords); setPasswordOtp(""); setVisible({ current: false, next: false, confirm: false });
      setSuccess("Password updated. Other sessions have been signed out.");
      await Promise.all([activity.refetch(), security.refetch()]);
    } catch (failure) { setError(failureMessage(failure)); } finally { setSaving(false); }
  }
  function start(next: typeof mode) { setMode(next); setCode(""); setConfirmationPassword(""); setEnrollment(null); setRecoveryCodes([]); setError(""); setSuccess(""); }
  async function confirm(event: FormEvent) {
    event.preventDefault(); setError(""); setSuccess(""); setSaving(true);
    try {
      if (mode === "enroll" && !enrollment) {
        setEnrollment((await api.post<Enrollment>("/auth/security/2fa/enroll", { password: confirmationPassword })).data);
        setConfirmationPassword("");
      } else if (mode === "enroll") {
        const response = await api.post<{ recovery_codes: string[] }>("/auth/security/2fa/confirm", { otp_code: code });
        setRecoveryCodes(response.data.recovery_codes); setEnrollment(null); setMode(null);
        setSuccess("Two-factor authentication enabled. Save your recovery codes now.");
      } else {
        const path = mode === "sessions" ? "/auth/security/sessions/revoke-others" : "/auth/security/2fa/disable";
        const response = await api.post<{ revoked?: number }>(path, { password: confirmationPassword, ...(code ? { otp_code: code } : {}) });
        setSuccess(mode === "sessions" ? String(response.data.revoked ?? 0) + " other sessions signed out. Previous untracked tokens were also invalidated." : "Two-factor authentication disabled.");
        setMode(null);
      }
      setCode(""); await Promise.all([activity.refetch(), security.refetch()]);
    } catch (failure) { setError(failureMessage(failure)); } finally { setSaving(false); }
  }
  async function revoke(identifier: string) {
    setSaving(true); setError("");
    try { await api.delete("/auth/security/sessions/" + identifier); setSuccess("Session signed out."); await security.refetch(); }
    catch (failure) { setError(failureMessage(failure)); } finally { setSaving(false); }
  }
  function downloadRecoveryCodes() {
    const url = URL.createObjectURL(new Blob(["MLOpsLite recovery codes for " + auth.user?.email + "\n\n" + recoveryCodes.join("\n")], { type: "text/plain" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "mlopslite-recovery-codes.txt"; anchor.click(); URL.revokeObjectURL(url);
  }
  return <div className="settings-security">
    <p className="security-intro">{uiText("Secure your account and control its active sessions.")}</p>
    <section className="security-banner"><div className="security-banner-icon"><ShieldCheck size={40}/></div><div className="security-banner-copy"><h2>{uiText("Account Security")}</h2><p>{uiText("Manage your password, authentication, and account access.")}</p></div>
      <div className="security-banner-art" aria-hidden="true"><svg viewBox="0 0 500 120" preserveAspectRatio="none"><path fill="#e4fbea" d="M0 120Q90 20 180 65T350 35T500 0V120Z"/><path fill="#baf1cb" d="M100 120Q220 25 290 65T500 15V120Z"/></svg><span><LockKeyhole size={32}/></span></div>
    </section>
    {error && <p className="profile-error" role="alert">{error}</p>}{success && <p className="profile-success" role="status">{success}</p>}
    {security.isError && <p role="alert">{uiText("Could not load account security. ")}<button type="button" onClick={() => void security.refetch()}>{uiText("Retry")}</button></p>}
    <div className="security-columns"><div className="security-column">
      <section className="profile-card security-password"><CardTitle icon={<LockKeyhole/>} title={uiText("Change Password")} description={uiText("Verify your current password before replacing it.")}/>
        <form onSubmit={event => void updatePassword(event)}><fieldset disabled={saving}>{passwordFields.map(([key, label, autocomplete]) =>
          <label key={key} className="security-password-field"><LockKeyhole size={17}/><input aria-label={uiText(label)} autoComplete={autocomplete} placeholder={uiText(label)} type={visible[key] ? "text" : "password"} required minLength={key === "current" ? 1 : 8} maxLength={key === "current" ? 200 : 72} value={passwords[key]} onChange={event => setPasswords(previous => ({ ...previous, [key]: event.target.value }))}/>
            <button type="button" aria-label={(visible[key] ? "Hide " : "Show ") + label.toLowerCase()} aria-pressed={visible[key]} onClick={() => setVisible(previous => ({ ...previous, [key]: !previous[key] }))}>{visible[key] ? <Eye size={16}/> : <EyeOff size={16}/>}</button></label>)}
          {security.data?.two_factor_enabled && <label>{uiText("Authenticator or recovery code")}<input aria-label={uiText("Password change verification code")} autoComplete="one-time-code" required maxLength={40} value={passwordOtp} onChange={event => setPasswordOtp(event.target.value)}/></label>}
        </fieldset><p className="security-password-hint">{uiText("Use at least 8 characters. Other sessions will be revoked.")}</p>
        <footer><button type="submit" disabled={saving || !passwords.current || !passwords.next || !passwords.confirm}><KeyRound size={16}/>{saving ? uiText("Updating…") : uiText("Update Password")}</button></footer></form>
      </section>
      <section className="profile-card security-sessions"><CardTitle icon={<Monitor/>} title={uiText("Active Sessions")} description={uiText("Devices currently signed in to your MLOpsLite account.")}/>
        {security.isPending && <p>{uiText("Loading sessions…")}</p>}
        {security.data?.sessions.map(session => <div className="security-session-current" key={session.id}><Monitor size={22}/><div><strong title={uiText(session.user_agent)}>{session.user_agent || uiText("Unknown client")}</strong>
          {session.current && <span className="security-badge">{uiText("Current Session")}</span>}<p>{session.ip_address || uiText("IP unavailable")} · {format.dateTime(session.last_seen_at)}</p></div>
          {session.current && <i aria-label={uiText("Current browser")}/>}{!session.current && <button type="button" disabled={saving} onClick={() => void revoke(session.id)}>{uiText("Sign out")}</button>}</div>)}
        {security.data && !security.data.current_session_id && <p>{uiText("Preparing the current session… ")}<button type="button" onClick={() => void prepareSession()}>{uiText("Retry")}</button></p>}
        <footer><button type="button" disabled={saving || !security.data?.current_session_id} onClick={() => start("sessions")}><LogOut size={16}/>{uiText("Sign Out of Other Sessions")}</button></footer>
      </section>
    </div><div className="security-column">
      <section className="profile-card security-two-factor"><div className="security-two-factor-header"><CardTitle icon={<SecurityQrIcon/>} title={uiText("Two-Factor Authentication (2FA)")} description={uiText("Add an extra layer of security to your account.")}/>
        <button role="switch" aria-checked={security.data?.two_factor_enabled ?? false} aria-label={uiText("Two-factor authentication")} type="button" disabled={saving || !security.data?.current_session_id} className="security-toggle" onClick={() => start(security.data?.two_factor_enabled ? "disable" : "enroll")}><span/></button></div>
        <p>{security.data?.two_factor_enabled ? "Authenticator protection is enabled. " + security.data.recovery_codes_remaining + " recovery codes remain." : uiText("Set up an authenticator to require a second factor at sign-in.")}</p>
        {!mode && recoveryCodes.length === 0 && <div className="security-two-factor-content"><div className="security-unavailable"><ShieldCheck size={20}/><div><strong>{security.data?.two_factor_enabled ? uiText("2FA is enabled") : uiText("Authenticator protection")}</strong><p>{uiText("Use the switch to manage your authenticator and recovery codes.")}</p></div></div><div className="security-qr-placeholder"><QrCode size={58}/><p>{security.data?.two_factor_enabled ? uiText("Authenticator configured") : uiText("Set up your authenticator")}</p></div></div>}
        {mode && <form className="settings-reauth" onSubmit={event => void confirm(event)}><h3>{mode === "sessions" ? uiText("Confirm session revocation") : mode === "disable" ? uiText("Disable authenticator protection") : enrollment ? uiText("Confirm your authenticator") : uiText("Set up your authenticator")}</h3>
          <fieldset disabled={saving}>{!enrollment ? <label>{uiText("Current password")}<input type="password" aria-label={uiText("Security confirmation password")} autoComplete="current-password" required maxLength={200} value={confirmationPassword} onChange={event => setConfirmationPassword(event.target.value)}/></label> : <>
            <img className="settings-authenticator-qr" src={enrollment.qr_image} alt={uiText("Scan this QR code with your authenticator")}/>
            <p>{uiText("Manual setup key: ")}<code>{enrollment.secret}</code></p><p>{uiText("Setup expires ")}{format.dateTime(enrollment.expires_at)}.</p></>}
            {(enrollment || security.data?.two_factor_enabled) && <label>{enrollment ? uiText("Six-digit authenticator code") : uiText("Authenticator or recovery code")}<input aria-label={uiText("Security verification code")} autoComplete="one-time-code" required maxLength={enrollment ? 6 : 40} minLength={6} value={code} onChange={event => setCode(event.target.value)}/></label>}
          </fieldset><div><button type="button" className="secondary-action" onClick={() => start(null)}><X size={14}/>{uiText("Cancel")}</button><button type="submit" disabled={saving}>{saving ? uiText("Verifying…") : enrollment ? uiText("Enable 2FA") : mode === "enroll" ? uiText("Generate setup QR") : uiText("Confirm")}</button></div>
        </form>}
        {recoveryCodes.length > 0 && <div className="settings-recovery-codes"><h3>{uiText("Save your recovery codes")}</h3><p>{uiText("Each code works once. These codes are shown only now.")}</p><pre>{recoveryCodes.join("\n")}</pre><CopyButton text={recoveryCodes.join("\n")} label={uiText("Copy recovery codes")}/><button type="button" onClick={downloadRecoveryCodes}><Download size={14}/>{uiText("Download codes")}</button><button type="button" onClick={() => setRecoveryCodes([])}>{uiText("I saved my codes")}</button></div>}
      </section>
      <section className="profile-card security-activity"><CardTitle icon={<Clock/>} title={uiText("Recent Security Activity")} description={uiText("Key security events on your account.")}/>
        {activity.isPending && <p role="status">{uiText("Loading security activity…")}</p>}{activity.isError && <p role="alert">{uiText("Could not load security activity.")}<button type="button" onClick={() => void activity.refetch()}><RefreshCw size={13}/>{uiText("Retry")}</button></p>}
        {activity.data && (activity.data.length ? <ul>{activity.data.map(event => <li key={event.id}>{event.category === "sign-in" ? <LogIn size={20}/> : event.category === "password" || event.category === "api-key" ? <KeyRound size={20}/> : <ShieldCheck size={20}/>}<div><strong>{uiText(event.label)}</strong><p><time dateTime={event.timestamp}>{format.dateTime(event.timestamp)}</time>{event.ip_address ? " · " + event.ip_address : ""}</p></div><span className="security-badge">{uiText("Success")}</span></li>)}</ul> : <p className="security-empty">{uiText("No security events recorded yet.")}</p>)}
      </section>
    </div></div>
  </div>;
}
