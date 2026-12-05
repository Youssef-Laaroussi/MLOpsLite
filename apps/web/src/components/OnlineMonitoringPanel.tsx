import "../pages/ExperimentsPage.css";
import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Check, Clock, ClipboardList, Info, Save, Settings } from "lucide-react";
import { api, fetchDatasetVersions } from "../api/client";
import type { Dataset, Deployment, DriftEvaluationItem } from "../api/types";
import { resourceLabel } from "../utils/resourceNames";
import { predictionError } from "../utils/prediction";

type Configuration = {
  enabled: boolean; reference_version_id: string; task_type: "classification" | "regression";
  feature_columns: string[] | null; input_columns: string[] | null; window_seconds: number;
  min_samples: number; max_samples: number; min_labels: number; drift_threshold: number; degradation_pct: number;
};
export type OnlineStatus = {
  configuration: Configuration | null; revision: string | null; reference_dataset_id: string | null;
  window_start: string | null; last_checked_at: string | null; error: string | null;
  captured_predictions: number; retention_days: number;
  empty_windows?: number;
  windows: { id: string; start: string; end: string; state: string; row_count: number; sample_count: number;
    label_count: number; min_labels: number; error: string | null; quality_error: string | null;
    drift: DriftEvaluationItem | null; quality: { metrics: Record<string, number>; degraded: boolean;
      context: { compared_metrics?: string[]; label_coverage?: number }; sample_count: number } | null }[];
};
const defaults: Configuration = { enabled: true, reference_version_id: "", task_type: "classification",
  feature_columns: null, input_columns: null, window_seconds: 3600, min_samples: 100,
  max_samples: 5000, min_labels: 30, drift_threshold: .2, degradation_pct: 10 };
const date = (value: string) => new Date(value).toLocaleString();
const views = [
  { id: "overview", label: "Overview", title: "Automatic Monitoring", Icon: Activity },
  { id: "configuration", label: "Configuration", title: "Monitoring Configuration", Icon: Settings },
  { id: "history", label: "Window History", title: "Window History", Icon: Clock },
  { id: "outcomes", label: "Real Outcomes", title: "Real Outcomes", Icon: ClipboardList },
] as const;
type MonitoringView = typeof views[number]["id"];


export function OnlineMonitoringPanel({ deployments, datasets, canWrite, onReport }: {
  deployments: Deployment[]; datasets: Dataset[]; canWrite: boolean; onReport: (report: DriftEvaluationItem) => void;
}) {
  const [chosen, setChosen] = useState("");
  const [view, setView] = useState<MonitoringView>("overview");
  const selectedView = views.find(item => item.id === view)!;
  const identifier = deployments.find(item => item.id === chosen)?.id ?? deployments[0]?.id ?? "";
  return <section className="online-monitoring experiments-dashboard experiments-run-area" id="monitoring-automatic">
    <nav className="overview-card experiments-tabs" aria-label="Automatic monitoring views">
      {views.map(({ id, label, Icon }) => <button key={id} id={`online-tab-${id}`} type="button" aria-pressed={view === id} aria-controls={`online-view-${identifier}`} onClick={() => setView(id)}><Icon size={16} aria-hidden="true"/>{label}</button>)}
    </nav>
    <section className="overview-card experiments-panel experiments-detail-panel online-content-card" id={`online-view-${identifier}`} aria-labelledby={`online-tab-${view}`}>
      <h2><selectedView.Icon className="experiments-section-icon" size={18}/>{selectedView.title}<Info size={14} aria-hidden="true"/></h2>
      <label className="online-selector online-deployment-selector">Deployment<select value={identifier} onChange={event => setChosen(event.target.value)}>
        {!identifier && <option value="">No deployment available</option>}
        {deployments.map(item => <option key={item.id} value={item.id}>{resourceLabel(item.model_name)} · v{item.model_version} · {item.port}</option>)}
      </select></label>
      {identifier ? <MonitorEditor key={identifier} identifier={identifier} datasets={datasets} canWrite={canWrite} onReport={onReport} view={view} onView={setView}/>
        : <p className="monitoring-empty">Deploy a registered model to configure inference monitoring.</p>}
    </section>
  </section>;
}

function MonitorEditor({ identifier, datasets, canWrite, onReport, view, onView }: {
  identifier: string; datasets: Dataset[]; canWrite: boolean; onReport: (report: DriftEvaluationItem) => void;
  view: MonitoringView; onView: (view: MonitoringView) => void;
}) {
  const status = useQuery({ queryKey: ["online-monitoring", identifier],
    queryFn: async () => (await api.get<OnlineStatus>(`/monitoring/online/${identifier}`)).data, refetchInterval: 15000 });
  const [config, setConfig] = useState<Configuration>(defaults);
  const [dataset, setDataset] = useState("");
  const [features, setFeatures] = useState("");
  const [inputColumns, setInputColumns] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [labels, setLabels] = useState("");
  const [showPredictions, setShowPredictions] = useState(false);
  const versions = useQuery({ queryKey: ["online-reference-versions", dataset],
    queryFn: () => fetchDatasetVersions(dataset), enabled: Boolean(dataset) });
  const predictions = useQuery({ queryKey: ["online-predictions", identifier], enabled: showPredictions,
    queryFn: async () => (await api.get<{ prediction_id: string; prediction: unknown; labelled_at: string | null }[]>(`/monitoring/online/${identifier}/predictions`)).data });
  useEffect(() => {
    if (!status.data) return;
    setConfig(status.data.configuration ?? defaults);
    setDataset(status.data.reference_dataset_id ?? "");
    setFeatures(status.data.configuration?.feature_columns?.join(", ") ?? "");
    setInputColumns(status.data.configuration?.input_columns?.join(", ") ?? "");
    // Preserve unsaved edits when polling an unchanged configuration.
  }, [status.data?.revision]);
  const names = (value: string) => value.trim() ? value.split(",").map(item => item.trim()) : null;
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      await api.put(`/monitoring/online/${identifier}`, { ...config, feature_columns: names(features), input_columns: names(inputColumns) });
      await status.refetch(); setMessage("Monitoring configuration saved. New windows use this pinned reference version.");
    } catch (failure) { setError(predictionError(failure)); }
    finally { setBusy(false); }
  }
  async function submitLabels(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const parsed: unknown = JSON.parse(labels);
      if (!Array.isArray(parsed) || !parsed.length) throw new Error("Enter a non-empty JSON array of real outcomes.");
      const response = await api.post<{ matched_labels: number }>(`/monitoring/online/${identifier}/labels`, { labels: parsed });
      setMessage(`${response.data.matched_labels} labels matched. Closed-window quality updates in the background.`);
      setLabels(""); await status.refetch(); await predictions.refetch();
    } catch (failure) { setError(predictionError(failure)); }
    finally { setBusy(false); }
  }
  if (status.isPending) return <p>Loading automatic monitoring…</p>;
  if (status.isError) return <p role="alert">Automatic monitoring could not be loaded. <button onClick={() => void status.refetch()}>Retry</button></p>;
  const data = status.data;
  return <>
    <section hidden={view !== "overview"}>
    <p className="monitoring-caption">Drift checks run in the background for the selected deployment.</p>
    <div className="experiments-scroll"><table className="overview-table online-overview-table">
      <thead><tr><th>Status</th><th>Captured predictions</th><th>Last check</th><th>Windows with data / errors</th></tr></thead>
      <tbody><tr><td><span className="experiments-status" data-status={data.configuration?.enabled ? "FINISHED" : "PAUSED"}><Activity size={12}/>{data.configuration?.enabled ? "Enabled" : data.configuration ? "Paused" : "Not configured"}</span></td>
        <td>{data.captured_predictions.toLocaleString()}</td>
        <td>{data.last_checked_at ? <time dateTime={data.last_checked_at}>{date(data.last_checked_at)}</time> : "Waiting for first check"}</td>
        <td>{data.windows.length}</td></tr></tbody>
    </table></div>
    <div className="online-overview-actions"><button className="secondary-action" type="button" onClick={() => onView("configuration")}>Configure monitoring</button><button className="secondary-action" type="button" onClick={() => onView("history")}>Window history ({data.windows.length})</button></div>
    </section>
    <section hidden={view !== "configuration"} className="online-view-content">
      <p className="monitoring-caption">Prediction IDs and outputs are retained for {data.retention_days} days. Input columns are captured while monitoring is enabled. Real labels must reference prediction IDs.</p>
      <form onSubmit={event => void save(event)}>
        <fieldset disabled={!canWrite || busy} className="online-form">
          <label>Reference dataset<select value={dataset} required onChange={event => { setDataset(event.target.value); setConfig({ ...config, reference_version_id: "" }); }}>
            <option value="">Select a dataset</option>{datasets.map(item => <option key={item.id} value={item.id}>{resourceLabel(item.name)}</option>)}
          </select></label>
          <label>Pinned reference version<select value={config.reference_version_id} required onChange={event => setConfig({ ...config, reference_version_id: event.target.value })}>
            <option value="">Select an immutable version</option>{versions.data?.map(item => <option key={item.id} value={item.id}>v{item.version_num} · {date(item.created_at)}</option>)}
          </select></label>
          <label>Model task<select value={config.task_type} onChange={event => setConfig({ ...config, task_type: event.target.value as Configuration["task_type"] })}>
            <option value="classification">Classification</option><option value="regression">Regression</option>
          </select></label>
          <label>Window duration (seconds)<input type="number" min="60" max="604800" required value={config.window_seconds} onChange={event => setConfig({ ...config, window_seconds: +event.target.value })} /></label>
          <label>Minimum rows for drift<input type="number" min="50" max="10000" required value={config.min_samples} onChange={event => setConfig({ ...config, min_samples: +event.target.value })} /></label>
          <label>Maximum sampled rows<input type="number" min="50" max="10000" required value={config.max_samples} onChange={event => setConfig({ ...config, max_samples: +event.target.value })} /></label>
          <label>Minimum real labels for quality<input type="number" min="20" max="10000" required value={config.min_labels} onChange={event => setConfig({ ...config, min_labels: +event.target.value })} /></label>
          <label>Drifting feature share threshold<input type="number" min="0.01" max="1" step="0.01" required value={config.drift_threshold} onChange={event => setConfig({ ...config, drift_threshold: +event.target.value })} /></label>
          <label>Quality deterioration tolerance (%)<input type="number" min="0" max="100" step="0.1" required value={config.degradation_pct} onChange={event => setConfig({ ...config, degradation_pct: +event.target.value })} /></label>
          <label className="online-wide">Feature columns (comma-separated)<input value={features} onChange={event => setFeatures(event.target.value)} placeholder="Use the recorded model input signature" /></label>
          <label className="online-wide">Positional input columns in model order (optional)<input value={inputColumns} onChange={event => setInputColumns(event.target.value)} placeholder="Use the recorded model input signature" /></label>
          <p className="monitoring-caption online-wide">Exclude labels and identifiers from input drift. If no named signature exists, provide feature names and the exact column order used by positional prediction requests. Uploading v2 does not change this pinned reference.</p>
          <label className="online-toggle"><input type="checkbox" checked={config.enabled} onChange={event => setConfig({ ...config, enabled: event.target.checked })} />Enable input capture and automatic windows</label>
          <button className="primary-action" type="submit"><Save size={14} />{busy ? "Saving…" : "Save monitoring"}</button>
        </fieldset>
      </form>
      {versions.isError && <p role="alert">Reference versions could not be loaded.</p>}
    </section>
    {error && <p role="alert" className="monitoring-message">{error}</p>}
    {message && <p role="status" className="monitoring-message">{message}</p>}
    {data.error && <p role="alert">{data.error}</p>}
    <section hidden={view !== "history"} className="online-view-content online-history">
    {Boolean(data.empty_windows) && <p className="monitoring-caption">{data.empty_windows} empty windows omitted. Windows with data or failures appear below.</p>}
    <p className="monitoring-caption">Quality is measured when real labels arrive. Input drift alone does not establish accuracy loss.</p>
    {data.windows.length ? <div className="monitoring-scroll" role="region" aria-label="Monitoring window history" tabIndex={0}><table className="overview-table monitoring-table online-window-table"><thead><tr>
      {["Window", "Captured / Sampled", "Feature drift", "Real labels", "Measured quality"].map(heading => <th key={heading}>{heading}</th>)}
    </tr></thead><tbody>{data.windows.map(window => <tr key={window.id}>
      <td><time dateTime={window.start}>{date(window.start)}</time><br />→ {date(window.end)}</td>
      <td>{window.row_count} / {window.sample_count}</td>
      <td>{window.drift ? <button className="monitoring-text-action" onClick={() => onReport(window.drift!)}>{(window.drift.drift_share * 100).toFixed(1)}% features · Open report</button>
        : <span>{window.state.replace(/_/g, " ")}{window.error && <small className="online-error">{window.error}</small>}</span>}</td>
      <td>{window.label_count} / {window.min_labels} minimum</td>
      <td>{window.quality ? <><strong>{window.quality.degraded ? "Degradation detected" : window.quality.context.compared_metrics?.length ? "Within baseline tolerance" : "Measured · no comparable baseline"}</strong>
        <small>{Object.entries(window.quality.metrics).map(([name, value]) => `${name}: ${value.toFixed(4)}`).join(" · ")}</small>
        <small>Label coverage: {((window.quality.context.label_coverage ?? 0) * 100).toFixed(1)}%</small></>
        : "Awaiting real labels"}{window.quality_error && <small className="online-error">{window.quality_error}</small>}</td>
    </tr>)}</tbody></table></div> : <p className="monitoring-empty">No closed windows yet. Enable monitoring, send predictions, and wait for the configured window to close.</p>}
    </section>
    <section hidden={view !== "outcomes"} className="online-view-content">
      <p className="monitoring-caption">Each prediction response includes prediction_ids in row order and the actual deployment_id. Submit observed outcomes here or through the feedback API. Never use the model prediction itself as invented ground truth.</p>
      <button className="secondary-action" onClick={() => { setShowPredictions(true); void predictions.refetch(); }}>Show recent prediction IDs</button>
      {predictions.isError && <p role="alert">Captured prediction IDs could not be loaded.</p>}
      {showPredictions && predictions.data && <pre className="online-predictions">{JSON.stringify(predictions.data, null, 2)}</pre>}
      {canWrite && <form onSubmit={event => void submitLabels(event)}><label className="online-selector">Observed outcomes (JSON array)
        <textarea value={labels} onChange={event => setLabels(event.target.value)} required rows={5} placeholder={'[{"prediction_id":"returned-id","ground_truth":"observed-label"}]'} />
      </label><button className="primary-action" disabled={busy || !labels.trim()}>Submit real labels</button></form>}
    </section>
  </>;
}
