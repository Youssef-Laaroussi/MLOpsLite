import { chartAxisStyle, chartGridStyle } from "./charts/axisStyle";
import { uiText, useUiLanguage } from "../i18n";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, AlertCircle, Bell, Check, ChevronRight, Clock, Gauge, Info, Plus, RefreshCw, Send, Settings, ShieldAlert, Slack, Webhook, X } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { createAlertRule, createNotificationChannel, fetchDeployments, fetchModels, previewAlertRule, testNotificationChannel } from "../api/client";
import type { AlertRule, AlertSeverity, NotificationChannel } from "../api/types";
import { predictionError } from "../utils/prediction";
import { resourceLabel } from "../utils/resourceNames";
import "./AlertRuleDialog.css";

const metrics = {
  drift_share: { label: "Feature drift", unit: "%", defaultThreshold: "20", Icon: Activity, description: "Latest drift evaluation per model." },
  latency_p95_ms: { label: "p95 latency", unit: "ms", defaultThreshold: "500", Icon: Gauge, description: "95th percentile of actual endpoint request times in the analysis window." },
  error_rate: { label: "Inference error rate", unit: "%", defaultThreshold: "5", Icon: AlertCircle, description: "Failed endpoint requests divided by all requests in the analysis window." },
  failed_deployments: { label: "Failed deployments", unit: "deployments", defaultThreshold: "0", Icon: ShieldAlert, description: "Current number of failed deployments per model." },
} as const;
const webhookFields = ["id", "event_type", "severity", "title", "message", "model_name", "deployment_id", "project_id", "details", "created_at"];

function matches(value: number, operator: AlertRule["operator"], threshold: number) {
  return operator === ">" ? value > threshold : operator === ">=" ? value >= threshold : operator === "<" ? value < threshold : value <= threshold;
}

type Props = {
  channels: NotificationChannel[];
  onChannelCreated: (channel: NotificationChannel) => void;
  onChannelTested?: () => void;
  onCreated: (rule: AlertRule) => void;
  onClose: () => void;
};

export function AlertRuleDialog({ channels, onChannelCreated, onChannelTested, onCreated, onClose }: Props) {
  useUiLanguage();
  const [source, setSource] = useState("model");
  const [metric, setMetric] = useState<AlertRule["metric"]>("drift_share");
  const [name, setName] = useState("");
  const [model, setModel] = useState("");
  const [deployment, setDeployment] = useState("");
  const [windowSeconds, setWindowSeconds] = useState(300);
  const [minimumRequests, setMinimumRequests] = useState(20);
  const [operator, setOperator] = useState<AlertRule["operator"]>(">");
  const [threshold, setThreshold] = useState("20");
  const [severity, setSeverity] = useState<AlertSeverity>("WARNING");
  const [enabled, setEnabled] = useState(true);
  const [routing, setRouting] = useState<"inapp" | "selected" | "default">("inapp");
  const [destinations, setDestinations] = useState<string[]>([]);
  const [hours, setHours] = useState<1 | 3 | 24>(3);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [testing, setTesting] = useState<string>();
  const [testResult, setTestResult] = useState<{ id: string; ok: boolean; text: string }>();
  const [addingChannel, setAddingChannel] = useState(false);
  const [channelName, setChannelName] = useState("");
  const [channelKind, setChannelKind] = useState<NotificationChannel["kind"]>("SLACK");
  const [channelUrl, setChannelUrl] = useState("");
  const [channelSaving, setChannelSaving] = useState(false);
  const [channelError, setChannelError] = useState("");
  const [headersJson, setHeadersJson] = useState("{}");
  const [customJson, setCustomJson] = useState("{}");
  const [payloadFields, setPayloadFields] = useState(webhookFields);
  const models = useQuery({ queryKey: ["alert-rule-models"], queryFn: () => fetchModels() });
  const deployments = useQuery({ queryKey: ["alert-rule-deployments"], queryFn: fetchDeployments });
  const analysisWindow = metric === "failed_deployments" ? null : windowSeconds;
  const preview = useQuery({
    queryKey: ["alert-rule-preview", metric, model, deployment, hours, analysisWindow, minimumRequests],
    queryFn: () => previewAlertRule({ metric, model_name: model || null, deployment_id: deployment || null,
      hours, window_seconds: analysisWindow, min_requests: minimumRequests, automatic: true }),
    staleTime: 15_000,
    retry: false,
  });
  const config = metrics[metric];
  const displayThreshold = Number(threshold);
  const validThreshold = threshold.trim() !== "" && Number.isFinite(displayThreshold) && displayThreshold >= 0
    && (!["drift_share", "error_rate"].includes(metric) || displayThreshold <= 100)
    && (metric !== "failed_deployments" || Number.isInteger(displayThreshold));
  const rawThreshold = ["drift_share", "error_rate"].includes(metric) ? displayThreshold / 100 : displayThreshold;
  const displayValue = (value: number) => ["drift_share", "error_rate"].includes(metric) ? value * 100 : value;
  const formatValue = (value: number) => `${Number(displayValue(value).toFixed(2))} ${config.unit}`;
  const observations = Object.entries(preview.data?.observations ?? {});
  const modelNames = [...new Set(models.data?.map(item => item.name) ?? [])].sort();
  const seriesNames = [...new Set(preview.data?.points.map(point => point.model_name) ?? [])].slice(0, 8);
  const chartRows = new Map<number, Record<string, number>>();
  for (const point of preview.data?.points ?? []) {
    const index = seriesNames.indexOf(point.model_name);
    if (index < 0) continue;
    const timestamp = Date.parse(point.timestamp);
    const row = chartRows.get(timestamp) ?? { timestamp };
    row[`series${index}`] = displayValue(point.value);
    chartRows.set(timestamp, row);
  }
  const chartData = [...chartRows.values()].sort((a, b) => a.timestamp - b.timestamp);
  const matching = validThreshold ? observations.filter(([, value]) => matches(value, operator, rawThreshold)).length : 0;

  function selectMetric(next: AlertRule["metric"]) {
    setMetric(next); setThreshold(metrics[next].defaultThreshold); setError("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !name.trim() || !validThreshold) return;
    if (routing === "selected" && !destinations.length) { setError("Select a channel or choose In-app only."); return; }
    setSaving(true); setError("");
    try {
      const rule = await createAlertRule({
        name: name.trim(), metric, operator, threshold: rawThreshold, model_name: model || null, severity, enabled,
        deployment_id: deployment || null, window_seconds: analysisWindow, min_requests: minimumRequests, automatic: true,
        notification_channel_ids: routing === "default" ? null : routing === "inapp" ? [] : destinations,
      });
      onCreated(rule);
    } catch (reason) { setError(predictionError(reason)); } finally { setSaving(false); }
  }

  async function addChannel() {
    if (channelSaving) return;
    setChannelError("");
    try {
      const url = new URL(channelUrl);
      if (!channelName.trim() || !["http:", "https:"].includes(url.protocol)) throw new Error("Enter a name and a valid HTTP(S) URL.");
      setChannelSaving(true);
      const object = (text: string): Record<string, unknown> => {
        const value: unknown = JSON.parse(text);
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Enter a JSON object.");
        return value as Record<string, unknown>;
      };
      const headers = channelKind === "WEBHOOK" ? object(headersJson) : {};
      if (Object.values(headers).some(value => typeof value !== "string")) throw new Error("Header values must be strings.");
      const channel = await createNotificationChannel({ name: channelName.trim(), kind: channelKind, url: url.href,
        ...(channelKind === "WEBHOOK" ? { headers: headers as Record<string, string>, payload_fields: payloadFields, custom_fields: object(customJson) } : {}) });
      onChannelCreated(channel); setDestinations(ids => [...ids, channel.id]); setRouting("selected");
      setAddingChannel(false); setChannelName(""); setChannelUrl("");
      setHeadersJson("{}"); setCustomJson("{}"); setPayloadFields(webhookFields);
    } catch (reason) { setChannelError(predictionError(reason)); } finally { setChannelSaving(false); }
  }

  async function testChannel(channel: NotificationChannel) {
    setTesting(channel.id); setTestResult(undefined);
    try {
      const result = await testNotificationChannel(channel.id);
      setTestResult({ id: channel.id, ok: result.delivered, text: result.delivered ? "Test delivered." : result.error || "Delivery failed. Check the destination." });
      onChannelTested?.();
    } catch (reason) { setTestResult({ id: channel.id, ok: false, text: predictionError(reason) }); }
    finally { setTesting(undefined); }
  }

  return <div className="alerts-overlay"><section className="alert-builder" role="dialog" aria-modal="true" aria-labelledby="alert-builder-title"
    onKeyDown={event => { if (event.key === "Escape" && !saving && !channelSaving) { event.stopPropagation(); onClose(); } }}>
    <header className="alert-builder-header"><h2 id="alert-builder-title"><Bell size={20} />{uiText("Create Alert")}</h2><button type="button" className="alert-builder-icon" aria-label={uiText("Close")} disabled={saving || channelSaving} onClick={onClose}><X size={18} /></button></header>
    <form onSubmit={submit}>
      <div className="alert-builder-layout">
        <div className="alert-builder-fields">
          <fieldset><legend><ShieldAlert size={15} />{uiText("Alert source")}</legend>
            <div className="alert-builder-pair"><label>{uiText("Source")}<select value={source} onChange={event => { setSource(event.target.value); selectMetric(event.target.value === "model" ? "drift_share" : "latency_p95_ms"); }}><option value="model">{uiText("Model monitoring")}</option><option value="deployment">{uiText("Deployments")}</option></select></label>
              <label>{uiText("Model")}<select value={model} onChange={event => { setModel(event.target.value); setDeployment(""); }} disabled={models.isPending}><option value="">{uiText("All models")}</option>{modelNames.map(item => <option value={item} key={item}>{resourceLabel(item)}</option>)}</select></label></div>
            <label>{uiText("Deployment")}<select value={deployment} disabled={deployments.isPending} onChange={event => setDeployment(event.target.value)}><option value="">{uiText("All deployments of the selected model")}</option>{deployments.data?.filter(item => !model || item.model_name === model).map(item => <option key={item.id} value={item.id}>{resourceLabel(item.model_name)} · v{item.model_version} · {item.status} · {item.id.slice(0, 8)}</option>)}</select></label>
            {deployments.isError && <p className="alert-builder-error" role="alert">{uiText("Could not load deployments.")}</p>}
            {models.isError && <p className="alert-builder-error" role="alert">{uiText("Could not load model choices. ")}<button type="button" onClick={() => void models.refetch()}>{uiText("Retry")}</button></p>}
            <label>{uiText("Alert name")}<input autoFocus required maxLength={200} value={name} onChange={event => setName(event.target.value)} placeholder={uiText("e.g. High feature drift")} /></label>
          </fieldset>

          <fieldset><legend><Activity size={15} />{uiText("Metric & condition")}</legend>
            <div className="alert-builder-metrics" role="group" aria-label={uiText("Alert metric")}>
              {(Object.keys(metrics) as AlertRule["metric"][]).filter(key => source === "model" ? key === "drift_share" : key !== "drift_share").map(key => {
                const Icon = metrics[key].Icon;
                return <button type="button" key={key} aria-pressed={metric === key} onClick={() => selectMetric(key)}><Icon size={17} />{uiText(metrics[key].label)}</button>;
              })}
            </div>
            <div className="alert-builder-condition"><span>{uiText("Alert when")}</span><strong>{uiText(config.label)}</strong>
              <label><span className="sr-only">{uiText("Comparison")}</span><select value={operator} onChange={event => setOperator(event.target.value as AlertRule["operator"])}>{[">", ">=", "<", "<="].map(item => <option value={item} key={item}>{item}</option>)}</select></label>
              <label><span className="sr-only">{uiText("Threshold in ")}{config.unit}</span><input type="number" required min="0" max={["drift_share", "error_rate"].includes(metric) ? 100 : undefined} step={metric === "failed_deployments" ? 1 : "any"} value={threshold} onChange={event => setThreshold(event.target.value)} /></label><span>{config.unit}</span>
            </div><p className="alert-builder-muted">{config.description}</p>
          </fieldset>

          <fieldset><legend><Send size={15} />{uiText("Notifications")}</legend>
            <label>{uiText("Delivery")}<select value={routing} onChange={event => setRouting(event.target.value as typeof routing)}><option value="inapp">{uiText("In-app only")}</option><option value="selected">{uiText("Selected channels")}</option><option value="default">{uiText("Account defaults")}</option></select></label>
            {routing === "default" && <p className="alert-builder-muted">{uiText("Uses your account notification preferences and existing workspace routing.")}</p>}
            {routing === "selected" && <div className="alert-builder-channels">
              {!channels.some(channel => channel.enabled) && <p className="alert-builder-muted">{uiText("No active channel. Add a destination below.")}</p>}
              {channels.map(channel => <div className="alert-builder-channel" key={channel.id}>
                <label><input type="checkbox" disabled={!channel.enabled || saving} checked={destinations.includes(channel.id)} onChange={event => setDestinations(ids => event.target.checked ? [...ids, channel.id] : ids.filter(id => id !== channel.id))} />
                  {channel.kind === "SLACK" ? <Slack size={17} /> : <Webhook size={17} />}<span>{channel.name}<small>{channel.kind}{!channel.enabled && uiText(" · Disabled")}</small></span></label>
                <button type="button" className="alert-builder-test" disabled={!channel.enabled || Boolean(testing)} onClick={() => void testChannel(channel)}><Send size={13} />{testing === channel.id ? uiText("Sending…") : uiText("Send test")}</button>
                {testResult?.id === channel.id && <p role="status" data-ok={testResult.ok}>{testResult.text}</p>}
              </div>)}
            </div>}
            {routing === "selected" && !addingChannel && <button type="button" className="alert-builder-add" onClick={() => setAddingChannel(true)}><Plus size={14} />{uiText("Add destination")}</button>}
            {addingChannel && routing === "selected" && <div className="alert-builder-new-channel">
              <div className="alert-builder-pair"><label>{uiText("Name")}<input value={channelName} onChange={event => setChannelName(event.target.value)} maxLength={200} placeholder={uiText("Team alerts")} /></label><label>{uiText("Type")}<select value={channelKind} onChange={event => setChannelKind(event.target.value as NotificationChannel["kind"])}><option value="SLACK">{uiText("Slack")}</option><option value="DISCORD">{uiText("Discord")}</option><option value="WEBHOOK">{uiText("Webhook")}</option></select></label></div>
              <label>{uiText("Webhook URL")}<input value={channelUrl} onChange={event => setChannelUrl(event.target.value)} placeholder={uiText("https://…")} spellCheck={false} /></label>
              {channelKind === "WEBHOOK" && <details className="alert-builder-advanced"><summary><Settings size={15} />{uiText("Advanced webhook settings")}<ChevronRight size={14} /></summary><div className="alert-webhook-options">
                <label>{uiText("Headers (JSON)")}<textarea value={headersJson} onChange={event => setHeadersJson(event.target.value)} rows={3} spellCheck={false} /></label>
                <p className="alert-builder-muted">{uiText("Header values are encrypted and never returned by the API.")}</p>
                <div><strong>{uiText("Alert fields")}</strong><button type="button" className="alert-builder-test" onClick={() => setPayloadFields(payloadFields.length ? [] : webhookFields)}>{uiText(payloadFields.length ? "Remove all" : "Select all")}</button></div>
                <div className="alert-webhook-fields">{webhookFields.map(field => <label key={field}><input type="checkbox" checked={payloadFields.includes(field)} onChange={event => setPayloadFields(previous => event.target.checked ? [...previous, field] : previous.filter(value => value !== field))} /><code>{field}</code></label>)}</div>
                <label>{uiText("Custom fields (JSON)")}<textarea value={customJson} onChange={event => setCustomJson(event.target.value)} rows={3} spellCheck={false} /></label>
                <p className="alert-builder-muted">{uiText("Merged over selected fields in the delivered payload only.")}</p>
              </div></details>}
              <p className="alert-builder-muted">{uiText("Saved in your workspace for reuse.")}</p>
              {channelError && <p role="alert" className="alert-builder-error">{channelError}</p>}
              <div className="alert-builder-channel-actions"><button type="button" disabled={channelSaving} onClick={() => { setAddingChannel(false); setChannelError(""); }}>{uiText("Cancel")}</button><button type="button" disabled={channelSaving || !channelName.trim() || !channelUrl.trim()} onClick={() => void addChannel()}><Check size={14} />{channelSaving ? uiText("Saving…") : uiText("Save destination")}</button></div>
            </div>}
          </fieldset>

          <details className="alert-builder-advanced"><summary><Settings size={15} />{uiText("Advanced settings")}<ChevronRight size={14} /></summary><div className="alert-builder-pair">
            <label>{uiText("Severity")}<select value={severity} onChange={event => setSeverity(event.target.value as AlertSeverity)}>{["INFO", "WARNING", "HIGH", "CRITICAL"].map(value => <option value={value} key={value}>{value}</option>)}</select></label>
            <label className="alert-builder-enabled"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} />{uiText("Enable rule on creation")}</label>
          </div></details>
          {error && <p className="alert-builder-error" role="alert"><AlertCircle size={15} />{error}</p>}
        </div>

        <aside className="alert-builder-preview" aria-label={uiText("Alert preview")}>
          <div className="alert-builder-preview-heading"><h3><Activity size={16} />{uiText("Alert preview")}</h3><button type="button" className="alert-builder-icon" aria-label={uiText("Refresh preview")} disabled={preview.isFetching} onClick={() => void preview.refetch()}><RefreshCw size={15} className={preview.isFetching ? "animate-spin" : ""} /></button></div>
          <div className="alert-builder-preview-range"><strong>{uiText(config.label)}</strong>{metric !== "failed_deployments" ? <select aria-label={uiText("Preview time range")} value={hours} onChange={event => setHours(Number(event.target.value) as typeof hours)}><option value={1}>{uiText("Last hour")}</option><option value={3}>{uiText("Last 3 hours")}</option><option value={24}>{uiText("Last 24 hours")}</option></select> : <span>{uiText("Current state")}</span>}</div>
          {preview.isPending ? <p className="alert-builder-empty" role="status">{uiText("Loading measurements…")}</p> : preview.isError ? <p className="alert-builder-error" role="alert">{predictionError(preview.error)}</p> : <>
            {metric !== "failed_deployments" && (chartData.length ? <div className="alert-builder-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={chartData} margin={{ top: 12, right: 10, bottom: 3, left: 0 }}>
              <CartesianGrid {...chartGridStyle} /><XAxis dataKey="timestamp" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={value => new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} minTickGap={35} {...chartAxisStyle} />
              <YAxis width={42} {...chartAxisStyle} /><Tooltip labelFormatter={value => new Date(Number(value)).toLocaleString()} formatter={(value: number, series: string) => [`${Number(value.toFixed(2))} ${config.unit}`, series]} />
              {validThreshold && <ReferenceLine y={displayThreshold} stroke="#c48a1b" strokeDasharray="4 4" ifOverflow="extendDomain" label={{ value: "Threshold", position: "insideTopRight", fontSize: 10, fill: "#936812" }} />}
              {seriesNames.map((item, index) => <Line key={item} dataKey={`series${index}`} name={resourceLabel(item)} stroke={["#00843d", "#479b7b", "#147d83", "#6ba83f"][index % 4]} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />)}
            </LineChart></ResponsiveContainer></div> : <p className="alert-builder-empty">{uiText("No measurements in this period.")}</p>)}
            <div className="alert-builder-preview-result"><strong>{observations.length ? `${matching} / ${observations.length}` : "—"}</strong><span>{uiText("models meet this condition")}</span></div>
            {observations.length > 0 && <div className="alert-builder-values"><table><thead><tr><th>{uiText("Model")}</th><th>{uiText("Window value")}</th></tr></thead><tbody>{observations.map(([item, value]) => <tr key={item}><td>{resourceLabel(item)}</td><td data-triggered={validThreshold && matches(value, operator, rawThreshold)}>{formatValue(value)}</td></tr>)}</tbody></table></div>}
            <p className="alert-builder-muted">{uiText(metric === "failed_deployments" ? "Current deployment state." : metric === "drift_share" ? "Latest drift evaluation within the analysis window. The chart shows evaluation history." : "Chart: complete analysis windows. Current value: rolling analysis window.")}</p>
            {preview.data?.history_truncated && <p className="alert-builder-muted">{uiText("Showing the latest 500 measurements.")}</p>}
            {new Set(preview.data?.points.map(point => point.model_name)).size > 8 && <p className="alert-builder-muted">{uiText("Chart limited to 8 models. Select a model for its full preview.")}</p>}
            <div className="alert-builder-schedule"><Clock size={15} /><span>{preview.data?.evaluation_interval_seconds ? `Rules checked every ${preview.data.evaluation_interval_seconds} seconds.` : uiText("Automatic checks are off. Use Evaluate Now on the Alerts page.")}</span></div>
          </>}
          <p className="alert-builder-preview-note"><Info size={14} />{uiText("Preview does not create alerts or send messages.")}</p>
        </aside>
      </div>
      <footer className="alert-builder-footer"><button type="button" className="secondary-action" disabled={saving || channelSaving} onClick={onClose}>{uiText("Cancel")}</button><button type="submit" className="primary-action" disabled={saving || channelSaving || Boolean(testing) || !name.trim() || !validThreshold || (routing === "selected" && !destinations.length)}><Bell size={15} />{saving ? uiText("Creating…") : uiText("Create Alert")}</button></footer>
    </form>
  </section></div>;
}
