import { uiText, useUiLanguage } from "../i18n";
import "../pages/ExperimentsPage.css";
import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Check, ChevronDown, ChevronUp, Clock, ClipboardList, Columns3, Database, Info, Save, Settings, ShieldCheck, Timer } from "lucide-react";
import { api, fetchDatasetVersions } from "../api/client";
import type { Dataset, Deployment, DriftEvaluationItem } from "../api/types";
import { resourceLabel } from "../utils/resourceNames";
import { predictionError } from "../utils/prediction";
import { metricLabel } from "../utils/metrics";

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
  useUiLanguage();
  const [chosen, setChosen] = useState("");
  const [view, setView] = useState<MonitoringView>("overview");
  const selectedView = views.find(item => item.id === view)!;
  const identifier = deployments.find(item => item.id === chosen)?.id ?? deployments[0]?.id ?? "";
  return <section className="online-monitoring experiments-dashboard experiments-run-area" id="monitoring-automatic">
    <nav className="overview-card experiments-tabs" aria-label={uiText("Automatic monitoring views")}>
      {views.map(({ id, label, Icon }) => <button key={id} id={`online-tab-${id}`} type="button" aria-pressed={view === id} aria-controls={`online-view-${identifier}`} onClick={() => setView(id)}><Icon size={16} aria-hidden="true"/>{uiText(label)}</button>)}
    </nav>
    <section className="overview-card experiments-panel experiments-detail-panel online-content-card" id={`online-view-${identifier}`} aria-labelledby={`online-tab-${view}`}>
      <h2><selectedView.Icon className="experiments-section-icon" size={18}/>{selectedView.title}<Info size={14} aria-hidden="true"/></h2>
      <label className="online-selector online-deployment-selector">{uiText("Deployment")}<select value={identifier} onChange={event => setChosen(event.target.value)}>
        {!identifier && <option value="">{uiText("No deployment available")}</option>}
        {deployments.map(item => <option key={item.id} value={item.id}>{resourceLabel(item.model_name)} · v{item.model_version} · {item.port}</option>)}
      </select></label>
      {identifier ? <MonitorEditor key={identifier} identifier={identifier} datasets={datasets} canWrite={canWrite} onReport={onReport} view={view} onView={setView}/>
        : <p className="monitoring-empty">{uiText("Deploy a registered model to configure inference monitoring.")}</p>}
    </section>
  </section>;
}

function MonitorEditor({ identifier, datasets, canWrite, onReport, view, onView }: {
  identifier: string; datasets: Dataset[]; canWrite: boolean; onReport: (report: DriftEvaluationItem) => void;
  view: MonitoringView; onView: (view: MonitoringView) => void;
}) {
  useUiLanguage();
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
  if (status.isPending) return <p>{uiText("Loading automatic monitoring…")}</p>;
  if (status.isError) return <p role="alert">{uiText("Automatic monitoring could not be loaded. ")}<button onClick={() => void status.refetch()}>{uiText("Retry")}</button></p>;
  const data = status.data;
  return <>
    <section hidden={view !== "overview"}>
    <p className="monitoring-caption">{uiText("Drift checks run in the background for the selected deployment.")}</p>
    <div className="experiments-scroll"><table className="overview-table online-overview-table">
      <thead><tr><th>{uiText("Status")}</th><th>{uiText("Captured predictions")}</th><th>{uiText("Last check")}</th><th>{uiText("Windows with data / errors")}</th></tr></thead>
      <tbody><tr><td><span className="experiments-status" data-status={data.configuration?.enabled ? "FINISHED" : "PAUSED"}><Activity size={12}/>{data.configuration?.enabled ? uiText("Enabled") : data.configuration ? uiText("Paused") : uiText("Not configured")}</span></td>
        <td>{data.captured_predictions.toLocaleString()}</td>
        <td>{data.last_checked_at ? <time dateTime={data.last_checked_at}>{date(data.last_checked_at)}</time> : uiText("Waiting for first check")}</td>
        <td>{data.windows.length}</td></tr></tbody>
    </table></div>
    <div className="online-overview-actions"><button className="secondary-action" type="button" onClick={() => onView("configuration")}>{uiText("Configure monitoring")}</button><button className="secondary-action" type="button" onClick={() => onView("history")}>{uiText("Window history (")}{data.windows.length})</button></div>
    </section>
    <section hidden={view !== "configuration"} className="online-view-content">
      <p className="monitoring-caption online-config-notice"><Info size={15} aria-hidden="true"/><span>{uiText("Predictions and IDs are kept ")}{data.retention_days}{uiText(" days. Inputs require enabled monitoring. Link real outcomes to prediction IDs.")}</span></p>
      <form onSubmit={event => void save(event)}>
        <fieldset disabled={!canWrite || busy} className="online-form">
          <section className="online-config-group" aria-labelledby={`online-reference-${identifier}`}>
            <h3 id={`online-reference-${identifier}`}><Database size={17}/>{uiText("Reference data & model")}</h3>
            <div className="online-config-fields">
          <label>{uiText("Reference dataset")}<select value={dataset} required onChange={event => { setDataset(event.target.value); setConfig({ ...config, reference_version_id: "" }); }}>
            <option value="">{uiText("Select a dataset")}</option>{datasets.map(item => <option key={item.id} value={item.id}>{resourceLabel(item.name)}</option>)}
          </select></label>
          <label>{uiText("Pinned reference version")}<select value={config.reference_version_id} required onChange={event => setConfig({ ...config, reference_version_id: event.target.value })}>
            <option value="">{uiText("Select an immutable version")}</option>{versions.data?.map(item => <option key={item.id} value={item.id}>v{item.version_num} · {date(item.created_at)}</option>)}
          </select></label>
          <label>{uiText("Model task")}<select value={config.task_type} onChange={event => setConfig({ ...config, task_type: event.target.value as Configuration["task_type"] })}>
            <option value="classification">{uiText("Classification")}</option><option value="regression">{uiText("Regression")}</option>
          </select></label>
            </div>
          </section>
          <section className="online-config-group" aria-labelledby={`online-window-${identifier}`}>
            <h3 id={`online-window-${identifier}`}><Timer size={17}/>{uiText("Analysis windows")}</h3>
            <div className="online-config-fields">
          <label>{uiText("Window duration (seconds)")}<input type="number" min="60" max="604800" required value={config.window_seconds} onChange={event => setConfig({ ...config, window_seconds: +event.target.value })} /></label>
          <label>{uiText("Minimum rows for drift")}<input type="number" min="50" max="10000" required value={config.min_samples} onChange={event => setConfig({ ...config, min_samples: +event.target.value })} /></label>
          <label>{uiText("Maximum sampled rows")}<input type="number" min="50" max="10000" required value={config.max_samples} onChange={event => setConfig({ ...config, max_samples: +event.target.value })} /></label>
            </div>
          </section>
          <section className="online-config-group online-config-quality" aria-labelledby={`online-quality-${identifier}`}>
            <h3 id={`online-quality-${identifier}`}><ShieldCheck size={17}/>{uiText("Drift & quality thresholds")}</h3>
            <div className="online-config-fields">
          <label>{uiText("Minimum real labels for quality")}<input type="number" min="20" max="10000" required value={config.min_labels} onChange={event => setConfig({ ...config, min_labels: +event.target.value })} /></label>
          <label>{uiText("Drifting feature share threshold")}<input type="number" min="0.01" max="1" step="0.01" required value={config.drift_threshold} onChange={event => setConfig({ ...config, drift_threshold: +event.target.value })} /></label>
          <label>{uiText("Quality deterioration tolerance (%)")}<input type="number" min="0" max="100" step="0.1" required value={config.degradation_pct} onChange={event => setConfig({ ...config, degradation_pct: +event.target.value })} /></label>
            </div>
          </section>
          <section className="online-config-group online-wide" aria-labelledby={`online-columns-${identifier}`}>
            <h3 id={`online-columns-${identifier}`}><Columns3 size={17}/>{uiText("Input columns")}</h3>
            <div className="online-config-columns">
          <label >{uiText("Feature columns (comma-separated)")}<input spellCheck={false} autoComplete="off" value={features} onChange={event => setFeatures(event.target.value)} placeholder={uiText("Use the recorded model input signature")} /></label>
          <label >{uiText("Positional input columns in model order (optional)")}<input spellCheck={false} autoComplete="off" value={inputColumns} onChange={event => setInputColumns(event.target.value)} placeholder={uiText("Use the recorded model input signature")} /></label>
            </div>
          <p className="monitoring-caption online-wide">{uiText("Exclude labels and IDs. Without a named signature, specify features in input order. New uploads keep the pinned reference unchanged.")}</p>
          </section>
          <div className="online-config-actions online-wide">
          <label className="online-toggle"><input type="checkbox" checked={config.enabled} onChange={event => setConfig({ ...config, enabled: event.target.checked })} />{uiText("Enable input capture and automatic windows")}</label>
          <button className="primary-action" type="submit"><Save size={14} />{busy ? uiText("Saving…") : uiText("Save monitoring")}</button>
          </div>
        </fieldset>
      </form>
      {versions.isError && <p role="alert">{uiText("Reference versions could not be loaded.")}</p>}
    </section>
    {error && <p role="alert" className="monitoring-message">{error}</p>}
    {message && <p role="status" className="monitoring-message">{uiText(message)}</p>}
    {data.error && <p role="alert">{data.error}</p>}
    <section hidden={view !== "history"} className="online-view-content online-history">
    <details className="online-history-help"><summary><Info size={16} aria-hidden="true" />{uiText("About this history")}</summary>
      {Boolean(data.empty_windows) && <p>{data.empty_windows}{uiText(" empty windows omitted. Windows with data or failures appear below.")}</p>}
      <p>{uiText("Quality is measured when real labels arrive. Input drift alone does not establish accuracy loss.")}</p>
    </details>
    {data.windows.length ? <div className="monitoring-scroll" role="region" aria-label={uiText("Monitoring window history")} tabIndex={0}><table className="overview-table monitoring-table online-window-table"><thead><tr>
      {["Window", "Captured / Sampled", "Feature drift", "Real labels", "Measured quality"].map(heading => <th key={heading}>{uiText(heading)}</th>)}
    </tr></thead><tbody>{data.windows.map(window => <tr key={window.id}>
      <td><time className="online-window-date" dateTime={window.start} title={date(window.start)}>{new Date(window.start).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}</time>
        <span className="online-window-period">{new Date(window.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })} – <time dateTime={window.end} title={date(window.end)}>{new Date(window.start).toDateString() !== new Date(window.end).toDateString() && `${new Date(window.end).toLocaleDateString()} · `}{new Date(window.end).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</time></span></td>
      <td><dl className="online-window-counts"><div><dt>{uiText("Captured")}</dt><dd>{window.row_count}</dd></div><div><dt>{uiText("Sampled")}</dt><dd>{window.sample_count}</dd></div></dl></td>
      <td>{window.drift ? <div className="online-window-drift"><strong>{(window.drift.drift_share * 100).toFixed(1)} %</strong><button type="button" className="monitoring-text-action" onClick={() => onReport(window.drift!)}>{uiText("Open report")}</button></div>
        : <span>{window.state.replace(/_/g, " ")}{window.error && <small className="online-error">{window.error}</small>}</span>}</td>
      <td><strong className="online-window-label-count">{window.label_count}</strong><span className="online-window-period">{uiText("Minimum required")}: {window.min_labels}</span></td>
      <td>{window.quality ? <><span className="online-quality-status" data-degraded={window.quality.degraded} data-compared={Boolean(window.quality.context.compared_metrics?.length)}>{window.quality.degraded ? uiText("Degradation detected") : window.quality.context.compared_metrics?.length ? uiText("Within baseline tolerance") : uiText("Measured · no comparable baseline")}</span>
        <details className="online-quality-details"><summary>{uiText("View metrics")}</summary><dl>
          {Object.entries(window.quality.metrics).map(([name, value]) => <div key={name}><dt>{metricLabel(name)}</dt><dd>{value.toFixed(4)}</dd></div>)}
          <div><dt>{uiText("Label coverage")}</dt><dd>{window.quality.context.label_coverage == null ? "—" : `${(window.quality.context.label_coverage * 100).toFixed(1)} %`}</dd></div>
        </dl></details></>
        : uiText("Awaiting real labels")}{window.quality_error && <small className="online-error">{window.quality_error}</small>}</td>
    </tr>)}</tbody></table></div> : <p className="monitoring-empty">{uiText("No closed windows yet. Enable monitoring, send predictions, and wait for the configured window to close.")}</p>}
    </section>
    <section hidden={view !== "outcomes"} className="online-view-content">
      <p className="monitoring-caption online-config-notice"><Info size={15} aria-hidden="true"/><span>{uiText("Submit observed outcomes here or via API using returned prediction_ids (row order) and deployment_id. Never use predictions as ground truth.")}</span></p>
      <div className="online-outcomes-layout" data-readonly={!canWrite}>
        <section className="online-config-group" aria-labelledby={`online-prediction-ids-${identifier}`}>
          <h3 id={`online-prediction-ids-${identifier}`}><ClipboardList size={17}/>{uiText("Prediction IDs & recorded outputs")}</h3>
          <button type="button" className="secondary-action" aria-expanded={showPredictions} aria-controls={`online-predictions-${identifier}`} onClick={() => setShowPredictions(value => !value)}>
            {showPredictions ? <ChevronUp size={14} aria-hidden="true"/> : <ChevronDown size={14} aria-hidden="true"/>}
            {showPredictions ? uiText("Show less") : uiText("Show recent prediction IDs")}
          </button>
          <div id={`online-predictions-${identifier}`} hidden={!showPredictions}>
            {showPredictions && predictions.isError && <p className="monitoring-caption" role="alert">{uiText("Captured prediction IDs could not be loaded.")}</p>}
            {showPredictions && predictions.isFetching && !predictions.data && <p className="monitoring-caption" role="status">{uiText("Loading recent predictions…")}</p>}
            {showPredictions && predictions.data && <pre className="online-predictions" tabIndex={0}>{JSON.stringify(predictions.data, null, 2)}</pre>}
          </div>
          {!showPredictions && <p className="monitoring-caption">{uiText("Load recent predictions to find their IDs and recorded outputs.")}</p>}
        </section>
        {canWrite && <section className="online-config-group online-outcomes-entry" aria-labelledby={`online-observed-outcomes-${identifier}`}>
          <h3 id={`online-observed-outcomes-${identifier}`}><Check size={17}/>{uiText("Observed results")}</h3>
          <form onSubmit={event => void submitLabels(event)}>
            <label className="online-selector">{uiText("Observed outcomes (JSON array)")}<textarea value={labels} onChange={event => setLabels(event.target.value)} spellCheck={false} autoComplete="off" required rows={8} placeholder={'[{"prediction_id":"returned-id","ground_truth":"observed-label"}]'} />
            </label>
            <footer><button className="primary-action" disabled={busy || !labels.trim()}>{uiText("Submit real labels")}</button></footer>
          </form>
        </section>}
      </div>
    </section>
  </>;
}
