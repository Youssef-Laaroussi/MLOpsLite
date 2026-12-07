import { uiText, useUiLanguage } from "../i18n";
import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Info } from "lucide-react";
import { fetchDatasetFreshness, saveDatasetFreshnessRule } from "../api/client";
import type { Dataset } from "../api/types";
import { resourceLabel } from "../utils/resourceNames";

function ageLabel(seconds: number | null) {
  if (seconds === null) return "No uploads";
  if (seconds < 60) return "Less than a minute ago";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ${Math.floor(seconds % 86400 / 3600)} h ago`;
}

export function DatasetFreshness({ datasets }: { datasets: Dataset[] }) {
  useUiLanguage();
  const ids = datasets.map(item => item.id).sort();
  const summary = useQuery({ queryKey: ["dataset-freshness", ids, datasets.map(item => `${item.latest_version?.id ?? ""}:${item.quality_report?.id ?? ""}`).sort()], queryFn: ({ signal }) => fetchDatasetFreshness(ids, signal), enabled: ids.length > 0, refetchInterval: 30000, retry: false });
  const [editing, setEditing] = useState(false);
  const [datasetId, setDatasetId] = useState("");
  const [manual, setManual] = useState(true);
  const [minutes, setMinutes] = useState("60");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const scopeKey = ids.join(",");
  useEffect(() => { setEditing(false); setError(""); setSaved(false); }, [scopeKey]);
  const data = summary.data;
  const activeId = ids.includes(datasetId) ? datasetId : ids[0] ?? "";
  function selectDataset(id: string) {
    setDatasetId(id); setError(""); setSaved(false);
    const seconds = data?.datasets.find(item => item.dataset_id === id)?.expected_interval_seconds;
    setManual(seconds == null); setMinutes(seconds == null ? "60" : String(seconds / 60));
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setSaving(true); setError(""); setSaved(false);
    try {
      await saveDatasetFreshnessRule(activeId, manual ? null : Math.round(Number(minutes) * 60));
      await summary.refetch(); setSaved(true);
    } catch { setError("Could not save the freshness rule. Please try again."); }
    finally { setSaving(false); }
  }
  const onTime = data && data.total ? data.on_time / data.total * 100 : 0;
  const late = data && data.total ? data.late / data.total * 100 : 0;
  const due = data?.next_due_at ? new Date(data.next_due_at) : null;
  const overdue = due !== null && data !== undefined && due.getTime() < Date.parse(data.generated_at);
  return <section className="overview-card dataset-panel">
    <h3>{uiText("Freshness & Validation Status")}<Info aria-hidden="true" />
      {ids.length > 0 && <button type="button" className="dataset-panel-action" disabled={!data || saving} onClick={() => { if (!editing) selectDataset(activeId); setEditing(value => !value); }}> {editing ? uiText("Close rules") : uiText("Configure rules")}</button>}
    </h3>
    {!ids.length ? <p className="activity-empty">{uiText("No datasets in this view.")}</p>
      : summary.isError ? <p role="alert" className="dataset-freshness-error">{uiText("Freshness data unavailable. ")}<button type="button" onClick={() => void summary.refetch()}>{uiText("Retry")}</button></p>
      : !data ? <p role="status" className="activity-empty">{uiText("Loading freshness and validation…")}</p>
      : <>
        <div className="dataset-freshness">
          <div className="dataset-donut" style={{ background: `conic-gradient(#087d3b 0% ${onTime}%, #ed9900 ${onTime}% ${onTime + late}%, #e4e8ec ${onTime + late}% 100%)` }} aria-label={uiText(`${data.on_time} on time, ${data.late} late, ${data.no_rule} without a rule, ${data.no_data} without uploads`)}>
            <div><strong>{data.total}</strong><small>{uiText("Datasets")}</small></div>
          </div>
          <dl>
            <div><dt><i className="freshness-dot" />{uiText("On-time")}</dt><dd>{data.on_time}</dd></div>
            <div><dt><i className="freshness-dot is-late" />{uiText("Late")}</dt><dd>{data.late}</dd></div>
            <div><dt><i className="freshness-dot is-unconfigured" />{uiText("No rule")}</dt><dd>{data.no_rule}</dd></div>
            {data.no_data > 0 && <div><dt>{uiText("No uploads")}</dt><dd>{data.no_data}</dd></div>}
            <div><dt title={uiText("Mean age of the latest uploaded version; excludes datasets with no uploads.")}><CalendarDays size={13} />{uiText("Last refresh (avg)")}</dt><dd>{ageLabel(data.average_age_seconds)}</dd></div>
            <div><dt><CalendarDays size={13} />{uiText("Next refresh due")}</dt><dd title={due?.toLocaleString("en-US")}>{due ? `${overdue ? "Overdue · " : ""}${due.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}` : uiText("No rules configured")}</dd></div>
          </dl>
        </div>

        {editing && <form className="dataset-freshness-rule" onSubmit={save}>
          <label>{uiText("Dataset")}<select aria-label={uiText("Dataset for freshness rule")} value={activeId} disabled={saving} onChange={event => selectDataset(event.target.value)}>{datasets.map(item => <option key={item.id} value={item.id}>{resourceLabel(item.name)}</option>)}</select></label>
          <label className="freshness-manual"><input type="checkbox" checked={manual} disabled={saving} onChange={event => { setManual(event.target.checked); setSaved(false); }} />{uiText("No freshness rule")}</label>
          {!manual && <label>{uiText("Expected refresh every")}<div className="freshness-interval"><input aria-label={uiText("Expected refresh interval in minutes")} type="number" min={1} max={525600} step="any" required value={minutes} disabled={saving} onChange={event => { setMinutes(event.target.value); setSaved(false); }} /><span>{uiText("minutes")}</span></div></label>}
          <p>{uiText("Tracks the expected time between uploads. Files are not imported automatically.")}</p>
          <button type="submit" className="secondary-action" disabled={saving}>{saving ? uiText("Saving…") : uiText("Save rule")}</button>
          {saved && <span role="status">{uiText("Rule saved.")}</span>}{error && <p role="alert">{error}</p>}
        </form>}
      </>}
  </section>;
}
