import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { useAuth } from "./AuthContext";

export const PREFERENCES_CHANGED = "mlite:preferences-changed";
export type Preferences = {
  appearance: "light" | "dark" | "system"; language: "en" | "fr" | "ar"; timezone: string;
  dateFormat: "medium" | "day-first" | "iso"; numberFormat: string; project: string;
  refresh: string; logging: string; editorTheme: string; fontSize: string; timestamps: boolean;
  compute: "cpu"; storage: "minio" | "server"; modelFormat: "mlflow"; modelVersioning: true;
};
export type General = { workspaceName: string; dataFormat: string; saveDrafts: boolean; checkUpdates: boolean;
  timezone: string; dateFormat: string; numberFormat: string; language: string };
export type ProfileDetails = { jobTitle: string; organization: string; location: string; bio: string; avatar: string;
  language: string; timezone: string; appearance: string };
export type NotificationPreferences = { channels: Record<"email" | "slack" | "webhook", boolean>;
  events: Record<"experiments" | "deployments" | "monitoring" | "alerts" | "models" | "projects", boolean>;
  frequency: "realtime" | "daily" | "weekly" };
export type AccountSettings = { user_id: string; saved: boolean; general: General; preferences: Preferences; profile: ProfileDetails;
  notifications: NotificationPreferences; last_login?: string | null };
export const preferenceDefaults: Preferences = { appearance: "light", language: "en", timezone: "UTC", dateFormat: "medium",
  numberFormat: "en-US", project: "", refresh: "15", logging: "INFO", editorTheme: "vscode-light", fontSize: "14", timestamps: true,
  compute: "cpu", storage: "minio", modelFormat: "mlflow", modelVersioning: true };
export const notificationDefaults: NotificationPreferences = { channels: { email: false, slack: false, webhook: false },
  events: { experiments: true, deployments: true, monitoring: true, alerts: true, models: false, projects: false }, frequency: "realtime" };

export function defaults(): AccountSettings {
  return { user_id: "", saved: false, preferences: { ...preferenceDefaults }, general: { workspaceName: "MLOpsLite Workspace", dataFormat: "parquet",
    saveDrafts: true, checkUpdates: false, timezone: "UTC", dateFormat: "medium", numberFormat: "en-US", language: "en" },
    profile: { jobTitle: "", organization: "", location: "", bio: "", avatar: "", language: "en", timezone: "UTC", appearance: "light" },
    notifications: { ...notificationDefaults, channels: { ...notificationDefaults.channels }, events: { ...notificationDefaults.events } } };
}
function cached(userId?: string): AccountSettings {
  const data = defaults();
  if (!userId) return data;
  data.user_id = userId;
  for (const section of ["profile", "general", "preferences"] as const) {
    try {
      const previous = JSON.parse(localStorage.getItem(`mlite_${section}_${userId}`) ?? "{}");
      for (const [field, value] of Object.entries(data[section])) if (typeof previous?.[field] === typeof value)
        Object.assign(data[section], { [field]: previous[field] });
    } catch { /* Server remains authoritative. */ }
  }
  if (!["csv", "parquet", "json"].includes(data.general.dataFormat)) data.general.dataFormat = "parquet";
  if (!data.general.workspaceName.trim() || data.general.workspaceName === "MLite Workspace") data.general.workspaceName = "MLOpsLite Workspace";
  data.preferences.compute = "cpu"; data.preferences.modelFormat = "mlflow"; data.preferences.modelVersioning = true;
  const choices = { language: ["en", "fr", "ar"], dateFormat: ["medium", "day-first", "iso"], refresh: ["5", "15", "30", "60"],
    logging: ["DEBUG", "INFO", "WARNING", "ERROR"], editorTheme: ["vscode-light", "vscode-dark", "github"],
    fontSize: ["12", "13", "14", "15", "16", "18", "20"], storage: ["minio", "server"] };
  for (const [field, allowed] of Object.entries(choices)) if (!allowed.includes(String(data.preferences[field as keyof Preferences])))
    Object.assign(data.preferences, { [field]: preferenceDefaults[field as keyof Preferences] });
  if (!["light", "dark", "system"].includes(data.preferences.appearance)) data.preferences.appearance = "light";
  try { new Intl.DateTimeFormat("en", { timeZone: data.preferences.timezone }); } catch { data.preferences.timezone = "UTC"; }
  try { new Intl.NumberFormat(data.preferences.numberFormat); } catch { data.preferences.numberFormat = "en-US"; }
  Object.assign(data.general, {timezone:data.preferences.timezone,dateFormat:data.preferences.dateFormat,numberFormat:data.preferences.numberFormat,language:data.preferences.language});
  Object.assign(data.profile, {timezone:data.preferences.timezone,language:data.preferences.language,appearance:data.preferences.appearance});
  return data;
}
function cache(userId: string, data: AccountSettings) {
  try {
    for (const section of ["profile", "general", "preferences", "notifications"] as const) localStorage.setItem(`mlite_${section}_${userId}`, JSON.stringify(data[section]));
  } catch { /* A blocked browser cache never turns a successful server write into a failed save. */ }
  window.dispatchEvent(new Event(PREFERENCES_CHANGED));
}

export function useAccountSettings() {
  const { user } = useAuth();
  const client = useQueryClient();
  const key = ["account-settings", user?.id];
  const query = useQuery({ queryKey: key, enabled: Boolean(user?.id), retry: false, staleTime: 30000,
    queryFn: async () => {
      const remote = (await api.get<AccountSettings>("/settings/account")).data;
      if (remote.user_id !== user!.id) throw new Error("Account changed. Reload your settings.");
      if (remote.saved) cache(user!.id, remote);
      return remote.saved ? remote : { ...cached(user!.id), saved: false, last_login: remote.last_login };
    } });
  const value = query.data ?? cached(user?.id);
  async function save(section: "general" | "profile" | "preferences" | "notifications", patch: object): Promise<AccountSettings> {
    if (!user?.id) throw new Error("Sign in before changing settings.");
    const response = (await api.patch<AccountSettings>(`/settings/account/${section}`, patch)).data;
    if (response.user_id !== user.id) throw new Error("Account changed. Reload your settings.");
    const result = { ...response, last_login: response.last_login ?? query.data?.last_login };
    client.setQueryData(key, result); cache(user.id, result);
    return result;
  }
  function accept(result: AccountSettings) { client.setQueryData(key, result); if (user?.id) cache(user.id, result); }
  return { ...query, value, save, accept };
}

export function useUserPreferences() { return useAccountSettings().value.preferences; }
export function useRefreshInterval() { const value = useUserPreferences().refresh; return ["5", "15", "30", "60"].includes(value) ? Number(value) * 1000 : 15000; }
export function usePreferredProject(): [string, (value: string) => void] {
  const preferred = useUserPreferences().project;
  const touched = useRef(false);
  const [project, setProject] = useState(preferred);
  useEffect(() => { if (!touched.current) setProject(preferred); }, [preferred]);
  return [project, value => { touched.current = true; setProject(value); }];
}

export function useFormatters() {
  const preferences = useUserPreferences();
  const locale = { en: "en-US", fr: "fr-FR", ar: "ar-MA" }[preferences.language] ?? "en-US";
  const options = { timeZone: preferences.timezone };
  function date(value: string | number | Date, withTime = false): string {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return "—";
    const parts = new Intl.DateTimeFormat("en-GB", { ...options, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(parsed);
    const get = (name: string) => parts.find(part => part.type === name)?.value ?? "";
    let text = preferences.dateFormat === "iso" ? `${get("year")}-${get("month")}-${get("day")}` : preferences.dateFormat === "day-first"
      ? `${get("day")}/${get("month")}/${get("year")}` : new Intl.DateTimeFormat(locale, { ...options, dateStyle: "medium" }).format(parsed);
    if (withTime) text += " " + new Intl.DateTimeFormat(locale, { ...options, timeStyle: "medium" }).format(parsed);
    return text;
  }
  return { date: (value: string | number | Date) => date(value), dateTime: (value: string | number | Date) => date(value, true),
    number: (value: number) => new Intl.NumberFormat(preferences.numberFormat, { maximumFractionDigits: 4 }).format(value) };
}

export function useSavedDraft<T>(key: string, initial: T): [T, (value: T) => void, () => void] {
  const { user } = useAuth();
  const { value } = useAccountSettings();
  const storageKey = `mlite_draft_${user?.id ?? "guest"}_${key}`;
  function read() { try { return value.general.saveDrafts ? JSON.parse(localStorage.getItem(storageKey) ?? "null") ?? initial : initial; } catch { return initial; } }
  const [stored, setStored] = useState(() => ({ key: storageKey, draft: read() as T }));
  const draft = stored.key === storageKey ? stored.draft : read() as T;
  useEffect(() => {
    if (stored.key !== storageKey) { setStored({ key: storageKey, draft: read() as T }); return; }
    try { if (value.general.saveDrafts && JSON.stringify(draft) !== JSON.stringify(initial)) localStorage.setItem(storageKey, JSON.stringify(draft)); else localStorage.removeItem(storageKey); } catch { /* The draft cache is optional. */ }
  }, [draft, storageKey, stored.key, value.general.saveDrafts]);
  function setDraft(next: T) { setStored({ key: storageKey, draft: next }); }
  function clear() { try { localStorage.removeItem(storageKey); } catch { /* Optional cache. */ } setDraft(initial); }
  return [draft, setDraft, clear];
}
