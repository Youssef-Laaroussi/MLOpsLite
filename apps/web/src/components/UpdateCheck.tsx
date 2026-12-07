import { uiText, useUiLanguage } from "../i18n";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { useAccountSettings, useFormatters } from "../context/AccountSettings";

type Release = { latest_version: string | null; url: string; message?: string; checked_at: string };
export function useUpdateCheck() {
  const account = useAccountSettings();
  return useQuery({ queryKey: ["settings-updates"], enabled: account.isSuccess && account.value.general.checkUpdates,
    queryFn: async () => (await api.get<Release>("/settings/updates")).data, retry: false, staleTime: 86400000, refetchInterval: account.value.general.checkUpdates ? 21600000 : false });
}
function newer(tag: string) {
  const parse = (value: string) => /^v?\d+(\.\d+){1,2}$/.test(value) ? value.replace(/^v/, "").split(".").map(Number) : null;
  const a = parse(tag), b = parse(__MLITE_BUILD__.version);
  if (!a || !b) return false;
  for (let index = 0; index < 3; index++) { if ((a[index] ?? 0) !== (b[index] ?? 0)) return (a[index] ?? 0) > (b[index] ?? 0); }
  return false;
}
export function UpdateNotice() {
  useUiLanguage();
  const check = useUpdateCheck();
  return check.data?.latest_version && newer(check.data.latest_version) ? <aside className="profile-card settings-update-notice" role="status">{uiText("MLOpsLite ")}{check.data.latest_version}{uiText(" is available. ")}<a href={check.data.url} target="_blank" rel="noreferrer">{uiText("View release")}</a></aside> : null;
}
export function UpdateCheck() {
  useUiLanguage();
  const check = useUpdateCheck(); const format = useFormatters();
  return <div className="settings-update-check"><button type="button" disabled={check.isFetching} onClick={() => void check.refetch()}>{check.isFetching ? uiText("Checking…") : uiText("Check for updates")}</button>
    {check.isError && <p role="alert">{uiText("Could not check the release registry. Retry the check.")}</p>}
    {check.data && <p role="status">{check.data.message ?? (newer(check.data.latest_version ?? "") ? `New release: ${check.data.latest_version}` : `Latest published release: ${check.data.latest_version}`)}{uiText(" · Checked ")}{format.dateTime(check.data.checked_at)} <a href={check.data.url} target="_blank" rel="noreferrer">{uiText("View releases")}</a></p>}
  </div>;
}
