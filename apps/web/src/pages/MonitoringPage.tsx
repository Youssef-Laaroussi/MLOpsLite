import { useRefreshInterval } from "../context/AccountSettings";
import { FeatureDriftHeatmap, driftFeatures as features, driftValue } from "../components/FeatureDriftHeatmap";
import { OnlineMonitoringPanel } from "../components/OnlineMonitoringPanel";
import { predictionError } from "../utils/prediction";
import { boundedScore, performanceMetrics, performanceTime, trendDayValue, trendPoints } from "../utils/performanceTrend";
import { ChartTooltip as Tooltip } from "../components/charts/ChartTooltip";
import { resourceLabel } from "../utils/resourceNames";
import { BiTooltip } from "../components/charts/ChartKit";
import { ResourceName } from "../components/ResourceName";
import { displayMetrics, metricLabel } from "../utils/metrics";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  Activity, AlertCircle, AlertTriangle, ArrowRight, Bell, Box, Boxes, CalendarDays, Check, ChevronRight, CircuitBoard, Cpu,
  Database, Download, FileText, FolderGit2, Gauge, HardDrive, Heart, Info, Layers, MemoryStick, Monitor, RefreshCw,
  Network, Server, Settings, ShieldCheck, Timer, Workflow, X,
} from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, XAxis, YAxis, type LabelProps } from "recharts";
import {
  api, fetchAlerts, fetchAlertRules, fetchDatasets, fetchDeployments, fetchModels, fetchMonitoringSummary,
  fetchProjects, fetchSystemServices, fetchSystemStats, triggerDriftCheck,
} from "../api/client";
import type { AlertRule, AlertSeverity, DataHealth, Deployment, DriftEvaluationItem, SubsystemService, TrafficHistory } from "../api/types";
import { useAuth } from "../context/AuthContext";
import "./MonitoringPage.css";

const lifecycle = [[Database, "Ingest"], [ShieldCheck, "Validate"], [Boxes, "Serve"], [Monitor, "Observe"], [Bell, "Alert"]] as const;
const serviceIcons: Record<string, typeof Database> = { Database: Box, "Inference Gateway": Network };
const gatewayName = "Inference Gateway";
function serviceLabel(name: string) {
  if (/database/i.test(name)) return "Database";
  if (name.startsWith("Model Serving")) return "Docker";
  if (name.toLowerCase().startsWith(gatewayName.toLowerCase())) return gatewayName;
  return name.split(" ")[0];
}
const colors = ["#075522", "#36bd17", "#248578", "#7567a8", "#385e9d"];
const chartTick = { fontSize: 10, fill: "#37445b" };
const chartAxis = { stroke: "#d7dfe7" };
const trafficLatencyColor = "#075522";
const trafficErrorColor = "#27ae16";
const healthColors = { Healthy: "#1abb37", Degraded: "#ffc128", Unhealthy: "#db5959", Unknown: "#aab3bf" };
const metricLabels: Record<string, string> = { auc: "AUC", roc_auc: "AUC", f1: "F1", f1_score: "F1", accuracy: "Accuracy", rmse: "RMSE", mae: "MAE", mape: "MAPE", precision: "Precision", recall: "Recall" };
const ruleMetrics = {
  drift_share: { label: "Drift share", Icon: Layers, format: (value: number) => `${numeric(value * 100)}%` },
  latency_p95_ms: { label: "p95 latency", Icon: Timer, format: (value: number) => `${numeric(value)} ms` },
  failed_deployments: { label: "Failed deployments", Icon: AlertTriangle, format: (value: number) => numeric(value) },
} satisfies Record<AlertRule["metric"], { label: string; Icon: typeof Timer; format: (value: number) => string }>;
const severityStyles = {
  INFO: { tone: "good", Icon: Info },
  WARNING: { tone: "warning", Icon: AlertTriangle },
  HIGH: { tone: "danger", Icon: AlertCircle },
  CRITICAL: { tone: "danger", Icon: AlertCircle },
} as const satisfies Record<AlertSeverity, { tone: string; Icon: typeof AlertCircle }>;
const dateLabel = (date: Date) => date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
const titleCase = (value: string) => value.toLowerCase().split("_").map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
const numeric = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 4 });
const axisNumber = (value: number) => value.toLocaleString("en-US", { maximumSignificantDigits: 3 });
const environment = (deployment: Deployment) => typeof deployment.config?.environment === "string" ? deployment.config.environment.trim().toLowerCase() : "";
const dayKey = (date: string) => new Date(date).toDateString();

function relativeTime(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60_000));
  if (!Number.isFinite(minutes)) return "—";
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)} d ago`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)} h ago`;
  return minutes ? `${minutes} min ago` : "Just now";
}

function Panel({ title, children, id, action }: { title: string; children: ReactNode; id?: string; action?: ReactNode }) {
  return <section className="overview-card monitoring-panel" id={id}>
    <h2>{title}<Info size={14} aria-hidden="true" />{action}</h2>{children}
  </section>;
}

function Table({ headings, children }: { headings: string[]; children: ReactNode }) {
  return <div className="monitoring-scroll"><table className="overview-table monitoring-table">
    <thead><tr>{headings.map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead><tbody>{children}</tbody>
  </table></div>;
}

function Badge({ label, tone = "neutral", icon: Icon }: { label: string; tone?: "good" | "warning" | "danger" | "neutral"; icon?: typeof Info }) {
  return <span className={`monitoring-badge monitoring-badge-${tone}`}>
    {Icon ? <Icon size={12} aria-hidden="true" /> : <i aria-hidden="true" />}{label}
  </span>;
}

function ChartKeyItem({ label, color }: { label: string; color?: string }) {
  return <span>
    {color ? <i className="monitoring-key-line" style={{ color }} aria-hidden="true" /> : <i className="monitoring-key-bars" aria-hidden="true" />}
    {resourceLabel(label)}
  </span>;
}

function Trend({ values }: { values: (number | null)[] }) {
  const numbers = values.filter((value): value is number => value !== null);
  if (numbers.length < 2) return null;
  const min = Math.min(...numbers);
  const delta = Math.max(0.01, Math.max(...numbers) - min);
  const path = values.map((value, index) => value === null ? ""
    : `${index > 0 && values[index - 1] !== null ? "L" : "M"}${1 + index * 74 / (values.length - 1)},${16 - 13 * (value - min) / delta}`).join(" ");
  return <svg className="monitoring-sparkline" viewBox="0 0 76 19" aria-hidden="true"><path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;
}

type PerformanceSample = { model_name: string; model_version?: number | null; dataset_version_id?: string | null; deployment_id: string | null; created_at: string; metrics: Record<string, number> | null };

export function MonitoringTrafficPanel({ traffic, loading = false, error = false }: {
  traffic: TrafficHistory["series"]; loading?: boolean; error?: boolean;
}) {
  const requestGradient = useId();
  const requestScale = traffic.some(day => (day.requests ?? 0) >= 1000) ? 1000 : 1;
  const requestLabel = requestScale === 1000 ? "Requests (k)" : "Requests";
  const noData = (text: string) => <p className="monitoring-empty">{text}</p>;
  return (<Panel id="monitoring-traffic" title="Traffic, Latency & Error Rate">
        <div className="monitoring-chart-key">
          <ChartKeyItem label="Request Volume" />
          <ChartKeyItem label="p95 Latency (ms)" color={trafficLatencyColor} />
          <ChartKeyItem label="Error Rate (%)" color={trafficErrorColor} />
        </div>
        {traffic.some(day => day.requests !== null) && !error ? <div className="monitoring-chart monitoring-traffic-chart"><ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={traffic} margin={{ top: 8, left: 0, right: 5, bottom: 0 }}>
            <defs><linearGradient id={requestGradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#d1f8d3" /><stop offset="100%" stopColor="#9ae99f" />
            </linearGradient></defs>
            <CartesianGrid vertical={false} stroke="#edf0f3" />
            <XAxis dataKey="date" height={23} minTickGap={6} tickLine={false} axisLine={chartAxis} tick={chartTick} />
            <YAxis yAxisId="requests" width={53} tickLine={false} axisLine={chartAxis} tick={chartTick} tickFormatter={value => axisNumber(value / requestScale)}
              label={{ value: requestLabel, angle: -90, position: "insideLeft", offset: 4, fontSize: 10, fill: chartTick.fill }} />
            <YAxis yAxisId="latency" width={47} orientation="right" unit=" ms" tickLine={false} axisLine={false} tick={chartTick} tickFormatter={axisNumber} />
            <YAxis yAxisId="error" width={68} orientation="right" unit="%" tickLine={false} axisLine={chartAxis} tick={chartTick} tickFormatter={axisNumber}
              label={{ content: ({ viewBox }: LabelProps) => {
                const box = viewBox as { x: number; y: number; width: number; height: number };
                if (!box?.height) return null;
                const x = box.x + box.width - 10, y = box.y + box.height / 2;
                return <text x={x} y={y} transform={`rotate(-90 ${x} ${y})`} textAnchor="middle" dominantBaseline="middle" fontSize={10} fontWeight={600} fill={chartTick.fill}>Latency (ms) / Error Rate (%)</text>;
              } }} />
            <Tooltip content={<BiTooltip valueFormatter={(value, name) => name === "Request Volume" ? value.toLocaleString("en-US") : `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}${name.includes("p95") ? " ms" : " %"}`} />} cursor={{ fill: "#edf7ef" }} isAnimationActive={false} wrapperStyle={{ zIndex: 50, pointerEvents: "none" }} />
            <Bar yAxisId="requests" dataKey="requests" name="Request Volume" fill={`url(#${requestGradient})`} maxBarSize={28} isAnimationActive={false} />
            <Line yAxisId="latency" dataKey="p95" name="p95 Latency (ms)" stroke={trafficLatencyColor} strokeWidth={2} dot={{ r: 2.8, fill: trafficLatencyColor }} isAnimationActive={false} />
            <Line yAxisId="error" dataKey="rate" name="Error Rate (%)" stroke={trafficErrorColor} strokeWidth={2} dot={{ r: 2.8, fill: "#fff" }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer></div> : noData(loading ? "Loading recorded traffic…" : error ? "Telemetry unavailable. Retry using Refresh." : "No recorded telemetry in this period.")}
      </Panel>);
}

export function ModelPerformancePanel({ performance, series, activeMetric, metricOptions, onMetricChange, loading = false, error = false }: {
  performance: { date: string; [key: string]: string | number | null }[]; series: string[]; activeMetric?: string;
  metricOptions: string[]; onMetricChange: (metric: string) => void; loading?: boolean; error?: boolean;
}) {
  const performanceLabel = activeMetric ? metricLabel(activeMetric) : "";
  const unitScale = Boolean(activeMetric && boundedScore(activeMetric));
  const noData = (text: string) => <p className="monitoring-empty">{text}</p>;
  return (<Panel id="monitoring-performance" title="Model Performance Trends" action={<label className="monitoring-metric">
        <span>Metric:</span><select aria-label="Performance metric" value={activeMetric ?? ""} disabled={!metricOptions.length} onChange={event => onMetricChange(event.target.value)}>
          {!activeMetric && <option value="">—</option>}{metricOptions.map(key => <option key={key} value={key}>{metricLabel(key)}</option>)}
        </select>
      </label>}>
        {!loading && !error && series.length ? <>
          <div className="monitoring-chart-key">{series.map((name, index) => <ChartKeyItem key={name} label={name} color={colors[index % colors.length]} />)}</div>
          <div className="monitoring-chart monitoring-performance-chart"><ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={performance} margin={{ top: 8, left: 0, right: 9, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#edf0f3" />
              <XAxis dataKey="date" height={23} minTickGap={6} tickLine={false} axisLine={chartAxis} tick={chartTick} />
              <YAxis width={57} domain={unitScale ? [0, 1] : ["auto", "auto"]} ticks={unitScale ? [0, 0.25, 0.5, 0.75, 1] : undefined} allowDataOverflow={unitScale} tickCount={5} tick={chartTick} tickLine={false} axisLine={chartAxis}
                tickFormatter={value => unitScale ? value.toFixed(2) : numeric(value)}
                label={{ value: performanceLabel, angle: -90, position: "insideLeft", offset: 4, fontSize: 10, fill: chartTick.fill }} />
              <Tooltip content={<BiTooltip valueFormatter={numeric} />} cursor={chartAxis} isAnimationActive={false} wrapperStyle={{ zIndex: 50, pointerEvents: "none" }} />
              {series.map((name, index) => <Line key={name} dataKey={`series${index}`} name={resourceLabel(name)} stroke={colors[index % colors.length]} strokeWidth={2}
                dot={{ r: 2.5, fill: "#fff" }} connectNulls={false} isAnimationActive={false} />)}
            </ComposedChart>
          </ResponsiveContainer></div>
        </> : noData(loading ? "Loading performance history…" : error ? "Performance history unavailable. Retry using Refresh." : "No performance metrics in this period.")}
      </Panel>);
}

function DockerIcon() {
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <path d="M2 12h16c2 0 3-1 4-3 1 5-3 11-10 11-6 0-9-3-10-8Z" />
    <path d="M4 8h4v4H4zM9 8h4v4H9zM14 8h4v4h-4zM9 3h4v4H9zM14 3h4v4h-4z" />
  </svg>;
}

function StorageBucketIcon() {
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
    <ellipse cx="12" cy="5" rx="8" ry="3" /><path d="m4 5 2 15c2 3 10 3 12 0l2-15" />
  </svg>;
}

export function ServiceHealthPanel({ services, loading = false, error = false }: {
  services: SubsystemService[]; loading?: boolean; error?: boolean;
}) {
  return <Panel id="monitoring-services" title="Service Health">
    {!error && services.length ? <Table headings={["Service", "Status", "p95 Response Time"]}>
      {services.map(service => {
        const name = serviceLabel(service.name);
        const Icon = serviceIcons[name] ?? Server;
        const status = {
          online: { label: "Healthy", tone: "good" }, offline: { label: "Offline", tone: "danger" },
          degraded: { label: "Degraded", tone: "warning" }, unavailable: { label: "Unavailable", tone: "neutral" },
        }[service.status] as { label: string; tone: "good" | "danger" | "warning" | "neutral" };
        return <tr key={service.name}><td><span className="monitoring-inline" title={service.name}>
          {name === "MLflow" ? <span className="monitoring-mlflow-icon" aria-hidden="true">ml</span>
            : name === "Docker" ? <DockerIcon /> : name === "MinIO" ? <StorageBucketIcon /> : <Icon size={21} aria-hidden="true" />}{name}
        </span></td>
          <td><Badge label={status.label} tone={status.tone} /></td>
          <td>{service.status === "online" && typeof service.p95_response_time_ms === "number"
            ? `${service.p95_response_time_ms.toLocaleString("en-US", { maximumFractionDigits: 1 })} ms` : "—"}</td>
        </tr>;
      })}
    </Table> : <p className="monitoring-empty">{loading ? "Checking services…" : "Service health unavailable."}</p>}
  </Panel>;
}

export function DataFreshnessPanel({ data, loading = false, error = false }: { data?: DataHealth; loading?: boolean; error?: boolean }) {
  const freshness = (error ? [] : data?.series ?? []).map(day => ({ date: dateLabel(new Date(`${day.date}T12:00:00`)), age: day.freshness_minutes }));
  return <Panel id="monitoring-freshness" title="Data Freshness & Validation">
    <div className="monitoring-freshness">
      <div>
        <div className="monitoring-chart-key"><ChartKeyItem label="Freshness (min)" color="#088b21" /></div>
        {freshness.some(day => day.age !== null) ? <div className="monitoring-chart monitoring-freshness-chart"><ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={freshness} margin={{ top: 8, left: 0, right: 14, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#edf0f3" />
            <XAxis dataKey="date" height={23} tick={chartTick} minTickGap={8} tickLine={false} axisLine={chartAxis} />
            <YAxis width={64} tickCount={5} domain={[0, "auto"]} tick={chartTick} tickLine={false} axisLine={chartAxis} tickFormatter={numeric}
              label={{ value: "Freshness (min)", angle: -90, position: "insideLeft", offset: 4, fontSize: 10, fill: chartTick.fill }} />
            <Tooltip content={<BiTooltip valueFormatter={value => `${Math.round(value).toLocaleString()} min`} />} />
            <Line dataKey="age" name="Freshness (min)" stroke="#088b21" strokeWidth={2} dot={{ r: 3, fill: "#fff" }} connectNulls={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer></div> : <p className="monitoring-empty">{loading ? "Loading dataset history…" : error ? "Dataset history unavailable." : "No dataset version history in this period."}</p>}
      </div>
      <Table headings={["Dataset", "Validation Pass Rate"]}>
        {!error && data?.datasets.length ? data.datasets.map(dataset => <tr key={dataset.dataset_id}>
          <td><ResourceName name={dataset.name} /></td><td>{dataset.validation_pass_rate !== null
            ? <Badge label={`${dataset.validation_pass_rate.toFixed(2)}%`} tone={dataset.validation_status === "PASS" ? "good" : dataset.validation_status === "FAIL" ? "danger" : "warning"} /> : "—"}</td>
        </tr>) : <tr><td colSpan={2} className="monitoring-validation-empty">{loading ? "Loading validation…" : error ? "Validation unavailable." : "No datasets in this project."}</td></tr>}
      </Table>
    </div>
  </Panel>;
}

type MonitoringFilterValues = { project: string; env: string; model: string; days: number };
export function MonitoringFilters({ filters, options, onChange, onRefresh, refreshing = false }: {
  filters: MonitoringFilterValues; options: { projects: { id: string; name: string }[]; environments: string[]; models: string[] };
  onChange: (value: MonitoringFilterValues) => void; onRefresh: () => void; refreshing?: boolean;
}) {
  const { project, env, model, days } = filters;
  return (<div className="monitoring-toolbar" role="group" aria-label="Monitoring filters" aria-busy={refreshing}>
      <label><FolderGit2 size={15} /><b>Project:</b><select aria-label="Project" value={project} onChange={event => {
        onChange({ ...filters, project: event.target.value, env: "", model: "" });
      }}><option value="">All Projects</option>{options.projects.map(item => <option key={item.id} value={item.id}>{resourceLabel(item.name)}</option>)}</select></label>
      <label><Layers size={15} /><b>Environment:</b><select aria-label="Environment" value={env} onChange={event => {
        onChange({ ...filters, env: event.target.value, model: "" });
      }}><option value="">All Environments</option>{options.environments.map(item => <option key={item} value={item}>{titleCase(item)}</option>)}<option value="unassigned">Unassigned</option></select></label>
      <label><Box size={15} /><b>Model:</b><select aria-label="Model" value={model} onChange={event => onChange({ ...filters, model: event.target.value })}>
        <option value="">All Models</option>{options.models.map(name => <option key={name} value={name}>{resourceLabel(name)}</option>)}</select></label>
      <label><CalendarDays size={15} /><b>Time Range:</b><select aria-label="Time Range" value={days} onChange={event => onChange({ ...filters, days: Number(event.target.value) })}>
        {[7, 14, 30, 90].map(value => <option key={value} value={value}>Last {value} days</option>)}</select></label>
      <button className="primary-action" disabled={refreshing} onClick={() => onRefresh()}><RefreshCw size={15} aria-hidden="true" />{refreshing ? "Refreshing…" : "Refresh Metrics"}</button>
    </div>);
}

export function MonitoringPage() {
  const { user } = useAuth();
  const refreshInterval = useRefreshInterval();
  const [project, setProject] = useState("");
  const [env, setEnv] = useState("");
  const [model, setModel] = useState("");
  const [days, setDays] = useState(14);
  const [metric, setMetric] = useState("");
  const [showAllActivity, setShowAllActivity] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showEvaluation, setShowEvaluation] = useState(false);
  const [evaluationModel, setEvaluationModel] = useState("");
  const [reference, setReference] = useState("");
  const [current, setCurrent] = useState("");
  const [featureSelection, setFeatureSelection] = useState("");
  const [driftThreshold, setDriftThreshold] = useState(0.2);
  const [evaluating, setEvaluating] = useState(false);
  const [message, setMessage] = useState("");
  const [report, setReport] = useState<DriftEvaluationItem>();
  const [downloading, setDownloading] = useState(false);
  const canEvaluate = user?.role !== "VIEWER" && Boolean(user);

  const projects = useQuery({ queryKey: ["monitoring-projects"], queryFn: fetchProjects });
  const registry = useQuery({ queryKey: ["monitoring-models", project], queryFn: () => fetchModels(project || undefined) });
  const deployments = useQuery({ queryKey: ["monitoring-deployments"], queryFn: fetchDeployments, refetchInterval: refreshInterval });
  const datasets = useQuery({ queryKey: ["monitoring-datasets"], queryFn: fetchDatasets });
  const services = useQuery({ queryKey: ["monitoring-services"], queryFn: fetchSystemServices, staleTime: 30_000, refetchInterval: refreshInterval });
  const stats = useQuery({ queryKey: ["monitoring-system"], queryFn: () => fetchSystemStats() });
  const alerts = useQuery({ queryKey: ["monitoring-alerts"], queryFn: () => fetchAlerts({ limit: 100 }) });
  const rules = useQuery({ queryKey: ["monitoring-alert-rules"], queryFn: fetchAlertRules });
  const driftIndex = useQuery({
    queryKey: ["monitoring-drift-index"],
    refetchInterval: refreshInterval,
    queryFn: async () => (await api.get<{ reports: DriftEvaluationItem[] }>("/monitoring/")).data.reports,
  });
  const selectedProject = projects.data?.find(item => item.id === project);
  const projectDeployments = (deployments.data ?? []).filter(deployment => !project || deployment.project_id === project);
  const environments = [...new Set(projectDeployments.map(environment).filter(Boolean))].sort();
  const envDeployments = projectDeployments.filter(deployment => !env || (env === "unassigned" ? !environment(deployment) : environment(deployment) === env));
  const modelNames = [...new Set([...(registry.data ?? []).map(item => item.name), ...envDeployments.map(item => item.model_name)])]
    .filter(name => !env || envDeployments.some(deployment => deployment.model_name === name)).sort();
  const scope = envDeployments.filter(deployment => !model || deployment.model_name === model);
  const running = scope.filter(deployment => deployment.status === "RUNNING");
  const endpointHealth = useQuery({
    queryKey: ["monitoring-endpoint-health-snapshot"],
    queryFn: async () => (await api.get<{ endpoints: { deployment_id: string; state: string; checked_at: string | null; reason: string }[] }>("/monitoring/endpoints/health")).data,
    staleTime: 10_000, refetchInterval: refreshInterval, retry: false,
  });
  const probes = Object.fromEntries((endpointHealth.isError ? [] : endpointHealth.data?.endpoints ?? [])
    .map(item => [item.deployment_id, titleCase(item.state)]));
  const dataScope = (datasets.data ?? []).filter(dataset => !project || dataset.project_id === project);
  const dataHealth = useQuery({
    queryKey: ["monitoring-data-health", project, days, Intl.DateTimeFormat().resolvedOptions().timeZone],
    queryFn: async () => (await api.get<DataHealth>("/monitoring/data-health", { params: {
      days, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(project ? { project_id: project } : {}),
    } })).data,
    staleTime: 30_000, refetchInterval: refreshInterval, retry: false,
  });
  const visibleNames = new Set(modelNames.filter(name => !model || name === model));
  const scopeIds = new Set(scope.map(deployment => deployment.id));
  const performanceSources = useQueries({ queries: [...visibleNames].map(name => ({
    queryKey: ["monitoring-performance", name, days, Intl.DateTimeFormat().resolvedOptions().timeZone],
    queryFn: async () => (await api.get<PerformanceSample[]>(`/monitoring/performance/${encodeURIComponent(name)}`, { params: { days, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } })).data,
    staleTime: 30000, refetchInterval: refreshInterval, retry: false,
  })) });
  const versions = (registry.data ?? []).filter(item => visibleNames.has(item.name));
  const latest = modelNames.filter(name => visibleNames.has(name)).flatMap(name =>
    versions.filter(item => item.name === name).sort((a, b) => b.version - a.version).slice(0, 1));
  const latestModelDrifts = useQueries({ queries: latest.slice(0, 5).map(item => ({
    queryKey: ["monitoring-latest-drift", item.name],
    queryFn: async () => (await api.get<DriftEvaluationItem[]>(`/monitoring/drift/${encodeURIComponent(item.name)}`, { params: { limit: 1 } })).data[0] ?? null,
    staleTime: 15000, refetchInterval: refreshInterval, retry: false,
  })) });
  const indexedReports = (driftIndex.data ?? []).filter(item => visibleNames.has(item.model_name));
  const reportModel = model || indexedReports[0]?.model_name || modelNames[0];
  const summary = useQuery({
    queryKey: ["monitoring-detail", reportModel ?? "", days],
    queryFn: () => fetchMonitoringSummary(reportModel, days),
    refetchInterval: refreshInterval,
  });
  const telemetryTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const trafficHistory = useQuery({
    queryKey: ["monitoring-traffic", days, telemetryTimezone, scope.map(item => item.id).sort().join(",")],
    enabled: deployments.isSuccess && scope.length > 0,
    queryFn: async () => {
      const params = new URLSearchParams({ days: String(days), timezone: telemetryTimezone });
      scope.forEach(item => params.append("deployment_ids", item.id));
      return (await api.get<TrafficHistory>("/monitoring/traffic/history", { params, timeout: 60000 })).data;
    }, staleTime: 30000, refetchInterval: refreshInterval, retry: false,
  });

  const now = Date.now();
  const period = Array.from({ length: days }, (_, index) => {
    const date = new Date(now);
    date.setDate(date.getDate() - days + index + 1);
    const key = date.toDateString();
    const label = dateLabel(date);
    const end = date.setHours(23, 59, 59, 999);
    return { key, date: label, observedAt: Math.min(end, now) };
  });
  const dayKeys = new Set(period.map(day => day.key));
  const traffic = (trafficHistory.data?.series ?? []).map(day => ({ ...day, date: dateLabel(new Date(`${day.date}T12:00:00`)) }));
  const averageP95 = trafficHistory.isError ? null : trafficHistory.data?.average_p95 ?? null;
  const errorRate = trafficHistory.isError ? null : trafficHistory.data?.error_rate ?? null;
  const health = Object.entries(healthColors).map(([name, color]) => ({
    name, color, count: running.filter(deployment => (probes[deployment.id] ?? "Unknown") === name).length,
  }));
  let offset = 0;
  const healthSlices = health.filter(item => item.count).map(item => {
    const start = offset;
    offset += item.count / running.length * 100;
    return `${item.color} ${start}% ${offset}%`;
  });
  const scopedAlerts = (alerts.data ?? []).filter(alert =>
    (!project || alert.project_id === project || Boolean(alert.deployment_id && scope.some(item => item.id === alert.deployment_id))) &&
    (!model && !env || Boolean(alert.model_name && visibleNames.has(alert.model_name)) || Boolean(alert.deployment_id && scope.some(item => item.id === alert.deployment_id))));
  const incidentScope = scopedAlerts.filter(alert => dayKeys.has(dayKey(alert.created_at)))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const driftAlerts = incidentScope.filter(alert => alert.event_type.toLowerCase().includes("drift")).length;
  const driftTrend = alerts.isSuccess ? period.map(day =>
    incidentScope.filter(alert => dayKey(alert.created_at) === day.key && alert.event_type.toLowerCase().includes("drift")).length) : null;
  const rulesInScope = (rules.data ?? []).filter(rule => !rule.model_name || visibleNames.has(rule.model_name));
  const reports = (summary.data?.drift_history ?? []).filter(item => dayKeys.has(dayKey(item.created_at)));
  const measured = performanceSources.flatMap(query => query.data ?? []).filter(item =>
    (!project && !env || (item.deployment_id !== null && scopeIds.has(item.deployment_id))) && dayKeys.has(new Date(performanceTime(item.created_at)).toDateString()));
  const versionSamples = versions.filter(item => dayKeys.has(new Date(performanceTime(item.created_at)).toDateString()));
  const metricOptions = [...new Set([...measured, ...versionSamples].flatMap(item => Object.keys(performanceMetrics(item.metrics))))].sort();
  const activeMetric = metricOptions.includes(metric) ? metric
    : ["auc", "f1", "accuracy", "precision", "recall", "rmse", "mae", "mse"].find(key => metricOptions.includes(key)) ?? metricOptions[0];
  const sampled = trendPoints(measured.map(item => ({ ...item, name: item.model_name, source: "live" as const })),
    versionSamples.map(item => ({ ...item, source: "registry" as const })), activeMetric);
  const series = [...new Set(sampled.map(item => item.name))];
  const performance = period.map<{ date: string; [key: `series${number}`]: number | null }>(day => ({
    date: day.date,
    ...Object.fromEntries(series.map((name, index) => [`series${index}`, trendDayValue(sampled, name, day.key, activeMetric)])),
  }));
  const performanceLoading = registry.isPending || performanceSources.some(query => query.isPending);
  const performanceUnavailable = registry.isError || performanceSources.some(query => query.isError);
  const activity = [
    ...indexedReports.map(item => ({ id: `report-${item.id}`, date: item.created_at, title: "Drift report generated", Icon: FileText,
      text: `${item.model_name} (${(item.drift_share * 100).toFixed(1)}% drift share)` })),
    ...scopedAlerts.flatMap(item => item.resolved_at ? [{ id: `alert-${item.id}`, date: item.resolved_at, title: "Alert resolved", Icon: Check, text: item.title }] : []),
    ...rulesInScope.map(item => ({ id: `rule-${item.id}`, date: item.created_at, title: "Monitoring rule created", Icon: Settings, text: item.name })),
  ].filter(item => dayKeys.has(dayKey(item.date))).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const kpis = [
    ["Monitored Endpoints", deployments.isSuccess ? running.length : "—", Layers, "monitoring-endpoints", null],
    ["Healthy Services", services.isSuccess && services.data.length ? `${services.data.filter(service => service.status === "online").length} / ${services.data.length}` : "—", Heart, "monitoring-services", null],
    ["Avg p95 Latency", averageP95 === null ? "—" : `${Math.round(averageP95)} ms`, Gauge, "monitoring-traffic", traffic.map(day => day.p95)],
    ["Error Rate", errorRate === null ? "—" : `${errorRate.toFixed(2)}%`, AlertTriangle, "monitoring-traffic", traffic.map(day => day.rate)],
    ["Drift Alerts", alerts.isSuccess ? driftAlerts : "—", Layers, "monitoring-incidents", driftTrend],
    ["Uptime (30d)", "—", Timer, "monitoring-services", null],
  ] as const;

  function openEvaluation() {
    setEvaluationModel(reportModel ?? "");
    setReference("");
    setCurrent("");
    setFeatureSelection("");
    setDriftThreshold(0.2);
    setMessage("");
    setShowEvaluation(true);
  }

  async function refresh() {
    setRefreshing(true);
    setMessage("");
    try {
      await Promise.all([
        endpointHealth.refetch(),
        projects.refetch(), registry.refetch(), deployments.refetch(), datasets.refetch(), services.refetch(), stats.refetch(),
        alerts.refetch(), rules.refetch(), driftIndex.refetch(), summary.refetch(),
        dataHealth.refetch(),
        ...(scope.length ? [trafficHistory.refetch()] : []), ...performanceSources.map(query => query.refetch()),
        ...latestModelDrifts.map(query => query.refetch()),
      ]);
    } finally {
      setRefreshing(false);
    }
  }

  async function evaluate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!evaluationModel || !reference || !current || evaluating) return;
    setEvaluating(true);
    setMessage("");
    try {
      await triggerDriftCheck({ model_name: evaluationModel, reference_dataset_id: reference, current_dataset_id: current,
        ...(featureSelection.trim() ? { feature_columns: featureSelection.split(",").map(value => value.trim()).filter(Boolean) } : {}), drift_threshold: driftThreshold });
      setModel(evaluationModel);
      setShowEvaluation(false);
      setMessage("Drift evaluation completed.");
      await Promise.all([driftIndex.refetch(), ...(evaluationModel === reportModel ? [summary.refetch()] : [])]);
    } catch (reason) {
      setMessage(predictionError(reason));
    } finally {
      setEvaluating(false);
    }
  }

  async function download(item: DriftEvaluationItem) {
    setDownloading(true);
    setMessage("");
    try {
      const { data } = await api.get<Blob>(`/monitoring/reports/${encodeURIComponent(item.id)}/html`, { responseType: "blob" });
      const url = URL.createObjectURL(data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `drift-report-${item.id}.html`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setMessage("Could not download the drift report.");
    } finally {
      setDownloading(false);
    }
  }

  const noData = (text: string) => <p className="monitoring-empty">{text}</p>;
  const evaluatedDatasets = dataScope.filter(dataset => dataset.latest_version || dataset.version_num);

  return <div className="monitoring-dashboard">
    <header className="overview-hero monitoring-hero">
      <div><h1>Monitoring</h1><p>Observe model health, latency, drift, data quality, and service reliability across your ML workloads.</p></div>
      <div className="monitoring-lifecycle" aria-hidden="true">{lifecycle.map(([Icon, label], index) => <div key={label}>
        <span className="monitoring-stage-icon">
          <Icon size={38} strokeWidth={1.5} />
          {label === "Observe" && <Activity className="monitoring-screen-trend" size={21} strokeWidth={1.8} />}
        </span>
        <strong>{label}</strong>
        {index < lifecycle.length - 1 && <ArrowRight className="monitoring-arrow" size={22} />}
      </div>)}</div>
    </header>
    <MonitoringFilters filters={{ project, env, model, days }} options={{ projects: projects.data ?? [], environments, models: modelNames }}
      onChange={value => { setProject(value.project); setEnv(value.env); setModel(value.model); setDays(value.days); }}
      refreshing={refreshing} onRefresh={() => void refresh()} />

    <div className="overview-kpis monitoring-kpis">{kpis.map(([label, value, Icon, anchor, trend]) => <a className="overview-card kpi" href={`#${anchor}`} key={label}
      title={label === "Uptime (30d)" ? "30-day uptime history is unavailable" : undefined}>
      <span><Icon size={18} /><strong>{label}</strong></span><b>{value}<ChevronRight size={15} /></b>{trend && <Trend values={trend} />}
    </a>)}</div>
    {(message || registry.isError || deployments.isError) && <p role="status" className="monitoring-message">{message || `Could not load ${registry.isError ? "the model registry" : "deployments"}${selectedProject ? ` for ${selectedProject.name}` : ""}.`}</p>}

    <div className="monitoring-panels">
      <MonitoringTrafficPanel traffic={traffic} loading={deployments.isPending || (scope.length > 0 && trafficHistory.isPending)} error={trafficHistory.isError || deployments.isError} />

      <ModelPerformancePanel performance={performance} series={series} activeMetric={activeMetric} metricOptions={metricOptions}
        onMetricChange={setMetric} loading={performanceLoading} error={performanceUnavailable} />

      <ServiceHealthPanel services={services.data ?? []} loading={services.isPending} error={services.isError} />

      <Panel id="monitoring-endpoints" title="Endpoint Health">
        <div className="monitoring-health">
          <div className="monitoring-ring" style={{ backgroundImage: healthSlices.length ? `conic-gradient(${healthSlices.join(", ")})` : undefined }}>
            <div><strong>{deployments.isSuccess ? running.length : "—"}</strong><small>Endpoints</small></div>
          </div>
          <dl>{health.filter(item => item.name !== "Unknown" || item.count).map(item => <div key={item.name}>
            <dt><i aria-hidden="true" style={{ background: item.count || item.name !== "Unhealthy" ? item.color : healthColors.Unknown }} />
              {item.name} ({deployments.isSuccess ? item.count : "—"})
            </dt>
            <dd>{deployments.isSuccess && running.length ? `${(item.count / running.length * 100).toFixed(1)}%` : "—"}</dd>
          </div>)}</dl>
        </div>
      </Panel>

      <DataFreshnessPanel data={dataHealth.data} loading={dataHealth.isPending} error={dataHealth.isError} />

      <Panel id="monitoring-drift" title="Feature Drift Heatmap" action={canEvaluate && <button onClick={openEvaluation}>Run Evaluation <ChevronRight size={13} /></button>}>
        {!model && reportModel && <p className="monitoring-caption">{resourceLabel(reportModel)}</p>}
        <FeatureDriftHeatmap reports={reports} period={period} onReport={setReport} loading={summary.isFetching} error={summary.isError} truncated={summary.data?.drift_history_truncated} />
        {summary.data?.latest_drift && <button className="monitoring-text-action" onClick={() => setReport(summary.data!.latest_drift!)}>View latest drift report <ChevronRight size={12} /></button>}
      </Panel>

      <Panel id="monitoring-rules" title="Monitoring Rules Status">
        {rulesInScope.length ? <Table headings={["Rule", "Type", "Threshold", "Status"]}>
          {rulesInScope.slice(0, 5).map(rule => {
            const metric = ruleMetrics[rule.metric];
            const Icon = metric?.Icon ?? AlertTriangle;
            return <tr key={rule.id}>
              <td><span className="monitoring-inline"><Icon size={15} aria-hidden="true" /><ResourceName name={rule.name} /></span></td>
              <td>{metric?.label ?? titleCase(rule.metric)}</td>
              <td>{rule.operator} {metric?.format(rule.threshold) ?? numeric(rule.threshold)}</td>
              <td><Badge label={rule.enabled ? "Active" : "Disabled"} tone={rule.enabled ? "good" : "neutral"} /></td>
            </tr>;
          })}
        </Table> : noData(rules.isPending ? "Loading rules…" : rules.isError ? "Monitoring rules unavailable." : "No monitoring rules configured.")}
      </Panel>

      <Panel id="monitoring-incidents" title="Recent Alerts & Incidents">
        {incidentScope.length ? <Table headings={["Severity", "Model / Endpoint", "Description", "Status", "Time"]}>
          {incidentScope.slice(0, 4).map(alert => {
            const severity = severityStyles[alert.severity];
            return <tr key={alert.id}>
              <td><Badge label={titleCase(alert.severity)} tone={severity?.tone} icon={severity?.Icon} /></td>
              <td><strong>{alert.model_name ?? scope.find(item => item.id === alert.deployment_id)?.model_name ?? "—"}</strong></td>
              <td className="monitoring-ellipsis" title={alert.title}>{alert.title}</td>
              <td><Badge label={titleCase(alert.status)} tone={alert.status === "RESOLVED" ? "good" : "warning"} /></td>
              <td><time dateTime={alert.created_at}>{relativeTime(alert.created_at)}</time></td>
            </tr>;
          })}
        </Table> : noData(alerts.isPending ? "Loading incidents…" : alerts.isError ? "Alert history unavailable." : "No recorded incidents in this period.")}
      </Panel>

      <Panel id="monitoring-resources" title="Resource Utilization">
        <div className="monitoring-resources">{([["CPU", "cpu", Cpu], ["Memory", "memory", MemoryStick], ["Storage", "storage", Database], ["GPU", null, CircuitBoard]] as const).map(([label, key, Icon]) => {
          const reading = key ? stats.data?.infrastructure?.[key] : null;
          const percent = typeof reading === "number" && Number.isFinite(reading) ? Math.min(100, Math.max(0, reading)) : null;
          return <div key={label}>
            <Icon size={20} aria-hidden="true" />
            <span>{label}<strong>{percent === null ? <span aria-label={key && stats.isPending ? "Loading" : "Unavailable"}>—</span> : `${Math.round(percent)}%`}</strong></span>
            {percent === null ? <span className="monitoring-resource-track" aria-hidden="true" /> :
              <span className="monitoring-resource-track" role="meter" aria-label={`${label} utilization`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                <i style={{ width: `${percent}%` }} />
              </span>}
          </div>;
        })}</div>
      </Panel>

      <Panel id="monitoring-models" title="Monitored Models">
        {latest.length ? <Table headings={["Model", "Stage", "Registry Metric", "Drifted Features", "Endpoint Status", "Last Evaluated"]}>
          {latest.slice(0, 5).map((item, index) => {
            const driftSource = latestModelDrifts[index];
            const latestPoint = driftSource.data;
            const points = latestPoint && dayKeys.has(dayKey(latestPoint.created_at)) ? latestPoint : null;
            const availableMetrics = Object.entries(displayMetrics(item.metrics)).filter(([, value]) => Number.isFinite(value));
            const preferredMetric = Object.keys(metricLabels).find(key => Number.isFinite(displayMetrics(item.metrics)[key]));
            const currentMetric = availableMetrics.find(([key]) => key === preferredMetric) ?? availableMetrics[0];
            const itemDeployments = running.filter(deployment => deployment.model_name === item.name);
            const states = itemDeployments.map(deployment => probes[deployment.id] ?? "Unknown");
            const status = item.stage === "ARCHIVED" && !states.length ? "Inactive"
              : states.includes("Unhealthy") ? "Unhealthy" : states.includes("Degraded") ? "Degraded"
              : states.length && states.every(state => state === "Healthy") ? "Healthy" : "Unknown";
            return <tr key={item.name}><td><span className="monitoring-inline"><Box size={17} aria-hidden="true" /><ResourceName name={item.name} /></span></td>
              <td><Badge label={titleCase(item.stage)} tone={item.stage === "PRODUCTION" ? "good" : "neutral"} /></td>
              <td>{currentMetric ? `${metricLabel(currentMetric[0])}: ${numeric(currentMetric[1])}` : "—"}</td>
              <td>{points ? <span title="Share of evaluated features drifting; this is not a PSI score or accuracy loss">{(points.drift_share * 100).toFixed(1)}%</span> : <span title={driftSource.isError ? "Drift history unavailable" : driftSource.isPending ? "Loading drift history" : "No evaluation in this period"}>—</span>}</td>
              <td><Badge label={status} tone={status === "Healthy" ? "good" : status === "Degraded" ? "warning" : status === "Unhealthy" ? "danger" : "neutral"}
                icon={status === "Degraded" ? AlertTriangle : status === "Unhealthy" ? AlertCircle : undefined} /></td>
              <td>{points ? <time dateTime={points.created_at}>{relativeTime(points.created_at)}</time> : "—"}</td></tr>;
          })}
        </Table> : noData(registry.isPending ? "Loading models…" : registry.isError ? "Model registry unavailable." : "No models match this selection.")}
      </Panel>

      <Panel id="monitoring-activity" title="Recent Monitoring Activity" action={activity.length > 4 &&
        <button type="button" aria-expanded={showAllActivity} aria-controls="monitoring-activity-list" onClick={() => setShowAllActivity(expanded => !expanded)}>
          {showAllActivity ? "Show Less" : "View All Activity"} <ChevronRight size={14} aria-hidden="true" />
        </button>}>
        {activity.length ? <ul className="monitoring-activity" id="monitoring-activity-list">{(showAllActivity ? activity : activity.slice(0, 4)).map(item => <li key={item.id}>
          <span className={`monitoring-activity-icon${item.Icon === Check ? " monitoring-activity-check" : ""}`}><item.Icon size={14} aria-hidden="true" /></span>
          <span><strong>{item.title}</strong> — {item.text}</span>
          <time dateTime={item.date} title={new Date(item.date).toLocaleString()}>{relativeTime(item.date)}</time>
        </li>)}</ul> : noData("No monitoring activity in this period.")}
      </Panel>

      <OnlineMonitoringPanel deployments={scope} datasets={dataScope} canWrite={canEvaluate} onReport={setReport} />
    </div>

    {showEvaluation && <div className="monitoring-overlay"><section className="overview-card monitoring-dialog" role="dialog" aria-modal="true" aria-label="Run Drift Evaluation">
      <header><h2>Run Drift Evaluation</h2><button aria-label="Close" disabled={evaluating} onClick={() => setShowEvaluation(false)}><X size={18} /></button></header>
      <form onSubmit={evaluate}>
        <label>Model<select value={evaluationModel} required onChange={event => setEvaluationModel(event.target.value)}><option value="">Select a model</option>{modelNames.map(name => <option key={name} value={name}>{resourceLabel(name)}</option>)}</select></label>
        <label>Reference dataset<select value={reference} required onChange={event => setReference(event.target.value)}><option value="">Select a dataset (latest version)</option>{evaluatedDatasets.map(dataset => <option key={dataset.id} value={dataset.id} >{resourceLabel(dataset.name)}</option>)}</select></label>
        <label>Current dataset<select value={current} required onChange={event => setCurrent(event.target.value)}><option value="">Select a dataset (latest version)</option>{evaluatedDatasets.map(dataset => <option key={dataset.id} value={dataset.id} >{resourceLabel(dataset.name)}</option>)}</select></label>
        <p>Compare a training/reference dataset with a current dataset. Both use their latest uploaded version; exact version IDs and SHA-256 hashes are recorded in the report. Choose the same dataset to check a stable baseline.</p>
        <label>Feature columns (optional, comma-separated)<input value={featureSelection} onChange={event => setFeatureSelection(event.target.value)} placeholder="Use the registered model input signature" /></label>
        <p>Leave blank to use the model's recorded input signature. Without a recorded signature, all shared columns are compared; explicitly omit target/label columns when testing input drift.</p>
        <label>Dataset drift threshold (share of features)<input type="number" min="0.01" max="1" step="0.01" value={driftThreshold} onChange={event => setDriftThreshold(Number(event.target.value))} required /></label>
        <p>This threshold controls Evidently's dataset-level decision. Each feature has its own statistical test and threshold.</p>
        {datasets.isError && <p role="alert">Could not load the datasets.</p>}
        {message && <p role="alert">{message}</p>}
        <button className="primary-action" disabled={evaluating || !evaluationModel || !reference || !current}>{evaluating ? "Evaluating…" : "Run Drift Evaluation"}</button>
      </form>
    </section></div>}

    {report && <div className="monitoring-overlay"><section className="overview-card monitoring-dialog monitoring-report-dialog" role="dialog" aria-modal="true" aria-label="Drift Report">
      <header><h2>Drift Report · {resourceLabel(report.model_name)}</h2><button aria-label="Close" onClick={() => setReport(undefined)}><X size={18} /></button></header>
      <p>{new Date(report.created_at).toLocaleString()} · {(report.drift_share * 100).toFixed(1)}% drift share</p>
      <p>Engine: {report.metrics?.mlite_engine ?? "Not recorded"} {report.metrics?.mlite_engine_version ?? ""}. A p-value below its threshold indicates drift; distance scores use the test’s own rule. Decisions below are returned by the engine.</p>
      {report.metrics?.mlite_context && <details><summary>Datasets, versions and evaluated features</summary><pre className="drift-context">{JSON.stringify(report.metrics.mlite_context, null, 2)}</pre></details>}
      {report.metrics?.mlite_summary && <p>Dataset decision: {report.metrics.mlite_summary.dataset_drift ? "Drift detected" : "No dataset drift detected"} · threshold {(report.metrics.mlite_summary.dataset_threshold * 100).toFixed(1)}% · rows {report.metrics.mlite_summary.reference_rows} reference / {report.metrics.mlite_summary.current_rows} current</p>}
      <Table headings={["Feature", "Statistical Test", "Measured Score", "Score Type", "Threshold", "Status"]}>
        {Object.entries(features(report)).map(([name, result]) => <tr key={name}><td>{name}</td><td>{result.stat_test ?? result.stattest_name ?? "—"}</td>
          <td>{driftValue(result)}</td><td>{result.score_kind ?? (result.p_value != null ? "p_value" : "Test-specific score")}</td><td>{result.stattest_threshold ?? "—"}</td>
          <td>{result.drift_detected === true ? "Drift detected" : result.drift_detected === false ? "Stable" : "—"}</td></tr>)}
      </Table>
      {message && <p role="status">{message}</p>}
      <button className="secondary-action" disabled={downloading} onClick={() => void download(report)}><Download size={14} />{downloading ? "Downloading…" : "Download HTML Report"}</button>
    </section></div>}
  </div>;
}
