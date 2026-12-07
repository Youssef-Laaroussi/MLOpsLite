import { chartAxisStyle, chartDateAxisStyle, chartGridStyle } from "./charts/axisStyle";
import { uiText, useUiLanguage } from "../i18n";
import { ChartTooltip as Tooltip } from "./charts/ChartTooltip";
import { RolloutGuardrails } from "./RolloutGuardrails";
import { deploymentActivity } from "../utils/deploymentActivity";
import { resourceLabel } from "../utils/resourceNames";
import { ResourceName } from "./ResourceName";
import { CopyButton } from "./CopyButton";
import { PredictionTester } from "./PredictionTester";
import { BiTooltip } from "./charts/ChartKit";
import { useState, type ReactNode } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Activity, AlertTriangle, ArrowRight, ArrowUpRight, Box, CalendarDays, Check, ChevronRight, CircleCheck,
  Circle, CircleX, Code2, FolderGit2, Info, Layers, Monitor, Plus, RefreshCw, Rocket, RotateCcw,
  Search, ShieldCheck, StopCircle, Timer, TrendingUp, X,
} from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { api, deploymentPredictionUrl, fetchModels, fetchProjects, fetchSystemServices, pingDeployment } from "../api/client";
import type { AuditLog, Deployment, DeploymentMetric, DeploymentRollout, DeploymentReadiness } from "../api/types";

type Props = {
  deployments: Deployment[];
  loading: boolean;
  error: string | null;
  canDeploy: boolean;
  canRollback: boolean;
  canValidate?: boolean;
  canStop: boolean;
  onReload: () => Promise<void>;
  onCreate: () => void;
  onStop: (id: string) => Promise<void>;
  onRollback: (deployment: Deployment, targetVersion?: number) => void;
};

type Rollback = {
  id: string;
  deployment_id: string | null;
  model_name: string;
  from_version: number;
  to_version: number;
  status: string;
  created_at: string;
  completed_at: string | null;
};

type Probe = {
  status: "Healthy" | "Degraded" | "Unhealthy" | "Unknown";
  latency?: number;
  checkedAt: string;
};

type Artifact = { artifact_available: boolean; signature: { inputs?: unknown } | null; checks?: { signature_valid: boolean }; checked_at?: string };

const workflow = ["Registry", "Container Build", "Endpoint", "Monitor"] as const;
const healthColors = { Healthy: "#18a933", Degraded: "#ffbd22", Unhealthy: "#d95757", Unknown: "#a8b0bc" };
const dayMs = 86_400_000;
const dayKey = (timestamp: string) => new Date(timestamp).toDateString();
const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const ms = (value: number | null | undefined) => value == null ? "—" : `${Math.round(value)} ms`;
const stageLabel = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
const environment = (deployment: Deployment) => typeof deployment.config?.environment === "string"
  ? deployment.config.environment.trim().toLowerCase() : "";
const textConfig = (deployment: Deployment, key: string) =>
  typeof deployment.config?.[key] === "string" ? String(deployment.config[key]).trim() : "";
const percent = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
const traffic = (deployment: Deployment) => percent(deployment.config?.traffic_percent);
const updated = (deployment: Deployment) => deployment.updated_at || deployment.created_at;
const deploymentVersion = (deployment: Deployment) => `${deployment.id}:v${deployment.model_version}`;

function age(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60_000));
  if (!Number.isFinite(minutes)) return "—";
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)} d ago`;
  if (minutes >= 60) return `${Math.floor(minutes / 60)} h ago`;
  return minutes ? `${minutes} min ago` : "Just now";
}

function Panel({ title, children, id, action, help }: { title: string; children: ReactNode; id?: string; action?: ReactNode; help?: string }) {
  useUiLanguage();
  return <section id={id} className="overview-card deployment-panel">
    <h2>{uiText(title)}<Info size={14} aria-hidden="true">{help && <title>{help}</title>}</Info>{action}</h2>{children}
  </section>;
}

function chartAxis(values: (number | null)[]) {
  const peak = Math.max(0, ...values.filter((value): value is number => value !== null && Number.isFinite(value)));
  if (peak === 0) return { top: 1, ticks: [0, 1] };
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, peak) / 5));
  const step = ([1, 2, 2.5, 5, 10].find(value => value * magnitude >= peak / 5) ?? 10) * magnitude;
  const top = Math.max(step, Math.ceil(peak * 1.05 / step) * step);
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, index) => Number((index * step).toPrecision(10))) };
}

function Table({ headings, children }: { headings: ReactNode[]; children: ReactNode }) {
  useUiLanguage();
  return <div className="deployment-table-scroll"><table className="overview-table deployment-table">
    <thead><tr>{headings.map((label, index) => <th key={index} scope="col">{uiText(label)}</th>)}</tr></thead>
    <tbody>{children}</tbody>
  </table></div>;
}

function Status({ value }: { value: string }) {
  useUiLanguage();
  return <span className={`deployment-status deployment-status-${value.toLowerCase().replace(/\s+/g, "-")}`}>
    {value === "Ready" ? <Check size={12} aria-hidden="true" />
      : value === "Degraded" || value === "Warning" ? <AlertTriangle size={11} aria-hidden="true" />
      : <i aria-hidden="true" />}{value}
  </span>;
}

function RolloutBar({ rollout }: { rollout: DeploymentRollout }) {
  useUiLanguage();
  if (rollout.mode !== "staging" && rollout.available === false) return <span className="deployment-rollout-unavailable" title={rollout.unavailable_reason ?? undefined}><AlertTriangle size={13} />{uiText(" Routing unavailable")}</span>;
  if (rollout.mode === "staging") return <span className="deployment-rollout-track" title={uiText("Staging only: the production rollout endpoint is disabled. Use the direct endpoint for tests.")}><span className="deployment-rollout-light">{uiText("Staging only")}</span></span>;
  if (rollout.mode === "canary") return <span className="deployment-rollout-track" role="img" aria-label={uiText(`Canary ${rollout.canary_percent}%, Stable ${rollout.stable_percent}%`)}>
    {rollout.canary_percent > 0 && <span className="deployment-rollout-light" style={{ flex: `0 0 ${rollout.canary_percent}%` }} title={uiText(`Canary v${rollout.canary_version}: ${rollout.canary_percent}%`)}>{uiText("Canary ")}{rollout.canary_percent}%</span>}
    {rollout.stable_percent > 0 && <span className="deployment-rollout-dark" style={{ flex: `0 0 ${rollout.stable_percent}%` }} title={uiText(`Stable v${rollout.stable_version}: ${rollout.stable_percent}%`)}>{uiText("Stable ")}{rollout.stable_percent}%</span>}
  </span>;
  return <><span className="deployment-rollout-track" title={uiText(`All shared-endpoint requests go to Stable v${rollout.stable_version}.`)}><span className="deployment-rollout-dark">{uiText("Stable")}</span></span><span className="deployment-rollout-share">100%</span></>;
}

function CheckCell({ value }: { value: boolean | undefined }) {
  useUiLanguage();
  return value === undefined ? <>—</> : value
    ? <Check className="deployment-check" size={15} aria-label={uiText("Passed")} />
    : <CircleX className="deployment-check-failed" size={14} aria-label={uiText("Failed")} />;
}

function Trend({ values, bars }: { values: (number | null)[]; bars: boolean }) {
  useUiLanguage();
  const bucketCount = Math.min(7, values.length);
  const buckets = bars ? Array.from({ length: bucketCount }, (_, index) => {
    const start = Math.floor(index * values.length / bucketCount);
    const end = Math.floor((index + 1) * values.length / bucketCount);
    return values.slice(start, end).reduce<number>((count, value) => count + (value ?? 0), 0);
  }) : [];
  if (bars) {
    const peak = Math.max(1, ...buckets);
    return <svg className="deployment-kpi-trend deployment-kpi-bars" viewBox="0 0 76 20" aria-hidden="true">
      {buckets.map((count, index) => {
        const height = 16 * count / peak;
        return <rect key={index} x={3 + index * 10.5} y={18 - height} width={5} height={height} fill="currentColor" />;
      })}
    </svg>;
  }
  const max = Math.max(1, ...values.flatMap(value => value ?? []));
  const path = values.map((value, index) => value === null ? "" :
    `${index && values[index - 1] !== null ? "L" : "M"}${1 + index * 74 / (values.length - 1)},${16 - 13 * value / max}`).join(" ");
  return <svg className="deployment-kpi-trend" viewBox="0 0 76 20" aria-hidden="true">
    <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

function WorkflowCube() {
  useUiLanguage();
  return <span className="iso-cube"><i /><b /><em /></span>;
}

function statusOf(deployment: Deployment, probe?: Probe) {
  if (deployment.status === "STOPPED") return "Inactive";
  if (deployment.status !== "RUNNING") return stageLabel(deployment.status);
  return probe && probe.status !== "Unknown" ? probe.status : "Running";
}

async function readProbe(deployment: Deployment): Promise<Probe> {
  const checkedAt = new Date().toISOString();
  try {
    const { prediction, latency_ms } = await pingDeployment(deployment.id);
    const status = String(prediction?.status ?? "").toLowerCase();
    return { checkedAt, latency: latency_ms,
      status: status === "unknown" ? "Unknown" : status === "degraded" ? "Degraded" : prediction?.healthy === true ? "Healthy"
        : prediction?.healthy === false ? "Unhealthy" : "Unknown" };
  } catch {
    return { checkedAt, status: "Unknown" };
  }
}

export function DeploymentDashboard({
  deployments, loading, error, canDeploy, canRollback, canValidate = false, canStop, onReload, onCreate, onStop, onRollback,
}: Props) {
  useUiLanguage();
  const queryClient = useQueryClient();
  const [refreshingReadiness, setRefreshingReadiness] = useState(false);
  const [readinessError, setReadinessError] = useState("");
  const [search, setSearch] = useState("");
  const [project, setProject] = useState("");
  const [env, setEnv] = useState("");
  const [status, setStatus] = useState("");
  const [days, setDays] = useState(30);
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [detailId, setDetailId] = useState<string>();
  const [predictionId, setPredictionId] = useState<string>();
  const [manualProbes, setProbes] = useState<Record<string, Probe>>({});
  const [artifacts, setArtifacts] = useState<Record<string, Artifact>>({});
  const [healthSyncError, setHealthSyncError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [validationError, setValidationError] = useState("");
  const [rolloutOpen, setRolloutOpen] = useState(false);
  const [rolloutStableId, setRolloutStableId] = useState("");
  const [rolloutMode, setRolloutMode] = useState<DeploymentRollout["mode"]>("stable");
  const [rolloutCanaryId, setRolloutCanaryId] = useState("");
  const [rolloutPercent, setRolloutPercent] = useState(20);
  const [rolloutAnalysis, setRolloutAnalysis] = useState({ window_seconds: 300, min_requests: 20,
    error_rate_threshold: 0.05, latency_p95_ms: 500, failure_limit: 3, health_failure_limit: 3 });
  const [rolloutSaving, setRolloutSaving] = useState(false);
  const [rolloutError, setRolloutError] = useState("");
  const rollouts = useQuery({ queryKey: ["deployment-traffic-rollouts"], queryFn: async () =>
    (await api.get<{ rollouts: DeploymentRollout[] }>("/deployments/rollouts/configurations")).data.rollouts, staleTime: 15000, refetchInterval: 15000 });
  const projects = useQuery({ queryKey: ["deployment-projects"], queryFn: fetchProjects });
  const registry = useQuery({ queryKey: ["deployment-model-metadata"], queryFn: () => fetchModels(), staleTime: 60_000 });
  const healthQueries = useQueries({ queries: deployments.map(deployment => ({
    queryKey: ["deployment-live-health", deployment.id, deployment.status],
    queryFn: () => readProbe(deployment), enabled: deployment.status === "RUNNING",
    staleTime: 30_000, refetchInterval: 60_000, retry: false,
  })) });
  const probes: Record<string, Probe> = { ...manualProbes };
  deployments.forEach((deployment, index) => {
    const result = healthQueries[index].data;
    if (result && (!probes[deployment.id] || result.checkedAt > probes[deployment.id].checkedAt)) probes[deployment.id] = result;
  });
  const services = useQuery({ queryKey: ["deployment-services"], queryFn: fetchSystemServices, staleTime: 60_000 });
  const rollbacks = useQuery({
    queryKey: ["deployment-rollbacks"],
    queryFn: async () => (await api.get<{ rollbacks: Rollback[] }>("/rollbacks", { params: { limit: 100 } })).data.rollbacks,
  });
  const activityStart = new Date();
  activityStart.setHours(0, 0, 0, 0);
  activityStart.setDate(activityStart.getDate() - days + 1);
  const activityLogs = useQuery({
    queryKey: ["deployment-activity", days, deployments.map(item => `${item.id}:${item.status}`).sort().join(",")],
    queryFn: async () => (await api.get<{ logs: AuditLog[] }>("/audit/me/logs", {
      params: { resource_type: "deployment", from_date: activityStart.toISOString(), limit: 500 },
    })).data.logs,
    refetchInterval: 30_000,
  });
  const environments = [...new Set(deployments.map(environment).filter(Boolean))].sort();
  const searchTerm = search.trim().toLowerCase();
  const scope = deployments.filter(deployment => {
    const projectName = projects.data?.find(item => item.id === deployment.project_id)?.name ?? "";
    return (!project || (project === "unassigned" ? !deployment.project_id : deployment.project_id === project)) &&
      (!env || (env === "unassigned" ? !environment(deployment) : environment(deployment) === env)) &&
      (!status || statusOf(deployment, probes[deployment.id]) === status) &&
      (!searchTerm || [deployment.model_name, resourceLabel(deployment.model_name), deployment.id, deployment.endpoint_url, projectName, resourceLabel(projectName), String(deployment.port)]
        .some(value => value?.toLowerCase().includes(searchTerm)));
  }).sort((a, b) => Date.parse(updated(b)) - Date.parse(updated(a)));
  const rows = expanded ? scope : scope.slice(0, 4);
  const running = scope.filter(deployment => deployment.status === "RUNNING");
  const detail = deployments.find(deployment => deployment.id === detailId);
  const metrics = useQueries({
    queries: scope.map(deployment => ({
      queryKey: ["deployment-telemetry", deployment.id],
      queryFn: async () => (await api.get<DeploymentMetric[]>(`/deployments/${encodeURIComponent(deployment.id)}/metrics`, { params: { limit: 500 } })).data,
      staleTime: 30_000,
    })),
  });
  const readinessQueries = useQueries({ queries: scope.map(deployment => ({
    queryKey: ["deployment-readiness", deployment.id, deployment.model_version, deployment.status],
    queryFn: async () => (await api.post<DeploymentReadiness>(`/deployments/${encodeURIComponent(deployment.id)}/readiness`, undefined, { timeout: 240000 })).data,
    enabled: deployment.status === "RUNNING" && !refreshingReadiness, staleTime: 30000, refetchInterval: 60000, retry: false,
  })) });
  const timeline = Array.from({ length: days }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - days + index + 1);
    return { key: date.toDateString(), date: date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) };
  });
  const period = new Set(timeline.map(day => day.key));
  const byDay = new Map<string, DeploymentMetric[]>();
  const byDeployment = new Map(scope.map((deployment, index) => {
    const samples = (metrics[index].data ?? []).filter(sample => period.has(dayKey(sample.timestamp)));
    for (const sample of samples) {
      const key = dayKey(sample.timestamp);
      const existing = byDay.get(key);
      if (existing) existing.push(sample);
      else byDay.set(key, [sample]);
    }
    return [deployment.id, samples] as const;
  }));
  const latencies = (samples: DeploymentMetric[], key: "latency_p50_ms" | "latency_p95_ms") =>
    samples.flatMap(sample => sample.requests_count > 0 && sample[key] !== null ? [sample[key]] : []);
  const daily = timeline.map(day => {
    const samples = byDay.get(day.key) ?? [];
    return {
      date: day.date,
      requests: samples.length ? samples.reduce((total, sample) => total + sample.requests_count, 0) : null,
      p50: average(latencies(samples, "latency_p50_ms")),
      p95: average(latencies(samples, "latency_p95_ms")),
    };
  });
  const displayThousands = daily.some(day => (day.requests ?? 0) >= 1000);
  const requestsLabel = displayThousands ? "Requests (k)" : "Requests";
  const requestAxis = chartAxis(daily.map(day => day.requests));
  const latencyAxis = chartAxis(daily.flatMap(day => [day.p50, day.p95]));
  const requestTicks = [...new Set(requestAxis.ticks.map(value => Math.ceil(value)))];
  const dateTicks = daily.filter((_, index) => index % Math.max(1, Math.ceil(days / 9)) === 0 || index === days - 1).map(day => day.date);
  const runningSamples = running.flatMap(deployment => byDeployment.get(deployment.id) ?? []);
  const inferenceP95 = average(latencies(runningSamples, "latency_p95_ms"));
  const completed = scope.filter(deployment => period.has(dayKey(deployment.created_at)) && deployment.status !== "PENDING");
  const scopedNames = new Set(scope.map(deployment => deployment.model_name));
  const scopedIds = new Set(scope.map(deployment => deployment.id));
  const trafficRollouts = (rollouts.data ?? []).filter(route => scopedIds.has(route.stable_id) || Boolean(route.canary_id && scopedIds.has(route.canary_id)));
  const selectedRollout = (rollouts.data ?? []).find(route => route.id === rolloutStableId);
  const canaryCandidates = deployments.filter(item => selectedRollout && item.status === "RUNNING" && item.id !== selectedRollout.stable_id && item.model_name === selectedRollout.model_name && item.project_id === selectedRollout.project_id && item.model_version !== selectedRollout.stable_version);
  function editRollout(route?: DeploymentRollout) {
    const selected = route ?? trafficRollouts[0];
    if (!selected) return;
    setRolloutStableId(selected.id); setRolloutMode(selected.mode);
    setRolloutCanaryId(selected.canary_id ?? ""); setRolloutPercent(selected.canary_percent || 20);
    setRolloutAnalysis(selected.analysis ?? { window_seconds: 300, min_requests: 20, error_rate_threshold: 0.05,
      latency_p95_ms: 500, failure_limit: 3, health_failure_limit: 3 });
    setRolloutError(""); setRolloutOpen(true);
  }
  async function saveRollout() {
    if (!selectedRollout || rolloutSaving) return;
    setRolloutSaving(true); setRolloutError("");
    try {
      await api.put(`/deployments/${encodeURIComponent(selectedRollout.id)}/rollout`, { mode: rolloutMode,
        analysis: rolloutAnalysis, canary_id: rolloutMode === "canary" ? rolloutCanaryId : null, canary_percent: rolloutMode === "canary" ? rolloutPercent : 0 }, { timeout: 45000 });
      await Promise.all([rollouts.refetch(), activityLogs.refetch(), onReload()]);
      setRolloutOpen(false);
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: unknown } } }).response?.data?.detail;
      setRolloutError(typeof detail === "string" ? detail : "Could not update the rollout. Check the selected versions and try again.");
    } finally { setRolloutSaving(false); }
  }
  const recentRollbacks = (rollbacks.data ?? []).filter(rollback =>
    (rollback.deployment_id ? scopedIds.has(rollback.deployment_id) : scopedNames.has(rollback.model_name)) &&
    period.has(dayKey(rollback.completed_at ?? rollback.created_at)));
  const health = Object.entries(healthColors).map(([label, color]) => ({
    label, color, count: running.filter(deployment => (probes[deployment.id]?.status ?? "Unknown") === label).length,
  }));
  let healthEnd = 0;
  const healthSlices = health.filter(item => item.count > 0).map(item => {
    const start = healthEnd;
    healthEnd += item.count / running.length * 100;
    return `${item.color} ${start}% ${healthEnd}%`;
  });
  const activity = [
    ...deploymentActivity(activityLogs.data ?? [], scope),
    ...recentRollbacks.map(rollback => ({
      id: `rollback:${rollback.id}`, date: rollback.completed_at ?? rollback.created_at,
      title: `Rollback ${rollback.status.toLowerCase().replace(/_/g, " ")}`,
      description: `${resourceLabel(rollback.model_name)} v${rollback.from_version} → v${rollback.to_version}`,
      status: rollback.status === "COMPLETED" ? "complete" : ["FAILED", "ABORTED"].includes(rollback.status) ? "error" : "pending",
    })),
  ].filter(event => period.has(dayKey(event.date))).sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 4);
  const selectedRunning = running.filter(deployment => selected.includes(deployment.id));
  const readiness = new Map(scope.map((deployment, index) => {
    const query = readinessQueries[index];
    const report = query.data;
    const fresh = report && Date.parse(report.expires_at) > Date.now() && !query.isError;
    const values = fresh ? [report.checks.health, report.checks.schema, report.checks.signature, report.checks.artifact].map(value => value ?? undefined) : [undefined, undefined, undefined, undefined];
    const status = deployment.status !== "RUNNING" ? "Not Applicable" : fresh ? report.status : "Pending Checks";
    return [deployment.id, { values, status, report, query, fresh }] as const;
  }));
  const checkCounts = ([
    ["Health Checks Passed", CircleCheck], ["Schema Compatibility", Layers],
    ["Signature Verified", ShieldCheck], ["Artifact Available", Box],
  ] as const).map(([title, Icon], index) => {
    const results = running.map(deployment => readiness.get(deployment.id)?.values[index]);
    return { title, Icon, count: results.filter(value => value === true).length, available: results.some(value => value !== undefined), tone: !results.length || results.every(value => value === undefined) ? "pending" : results.every(value => value === true) ? "success" : "warning" };
  });
  const readinessNotices = running.flatMap(deployment => {
    const result = readiness.get(deployment.id)!;
    const messages = result.query.isError ? ["Readiness checks unavailable. Use Refresh Checks to retry."]
      : !result.fresh ? ["Checking current model and rollback target…"]
      : [...Object.entries(result.report!.checks).flatMap(([key, value]) => value !== true ? [result.report!.details[key]] : []),
         ...result.report!.rollback.reasons];
    const route = (rollouts.data ?? []).find(item => item.canary_id === deployment.id);
    const latency = route?.signals?.latency;
    const recent = route?.checked_at && Date.now() - Date.parse(route.checked_at) <= 60000 && route.last_window_end && Date.now() - Date.parse(route.last_window_end) <= 2 * (route.analysis?.window_seconds ?? 300) * 1000;
    const latencyWarning = recent && latency?.state === "failed" && latency.value !== null
      ? `Elevated sampled p95: ${Math.round(latency.value)} ms (configured limit: ${latency.threshold} ms). Monitor closely; automatic rollback follows the configured alarm windows.` : "";
    return [...(messages.length ? [{ deployment, text: messages.join(" "), tone: result.fresh || result.query.isError ? "warning" : "pending" }]
      : [{ deployment, text: `All required checks passed. Deployment is healthy and ready for rollback to v${result.report!.rollback.version}.`, tone: "success" }]),
      ...(latencyWarning ? [{ deployment, text: latencyWarning, tone: "warning" }] : [])];
  });
  const stats = [
    ["Active Deployments", running.length, Layers, "deployment-control"],
    ["Production Endpoints", environments.includes("production") ? running.filter(deployment => environment(deployment) === "production").length : "—", Monitor, "deployment-control"],
    ["Staging Endpoints", environments.includes("staging") ? running.filter(deployment => environment(deployment) === "staging").length : "—", Layers, "deployment-control"],
    ["Deployment Success Rate", completed.length ? `${(completed.filter(deployment => deployment.status !== "FAILED").length / completed.length * 100).toFixed(1)}%` : "—", Rocket, "deployment-activity"],
    ["Avg p95 Latency", ms(inferenceP95), Timer, "deployment-traffic"],
    ["Recent Rollbacks", rollbacks.isSuccess ? recentRollbacks.filter(rollback => rollback.status === "COMPLETED").length : "—", RotateCcw, "deployment-readiness"],
  ] as const;
  const trends = [
    timeline.map(day => running.filter(deployment => dayKey(deployment.created_at) === day.key).length),
    ...["production", "staging"].map(name => environments.includes(name) ? timeline.map(day =>
      running.filter(deployment => environment(deployment) === name && dayKey(deployment.created_at) === day.key).length) : null),
    timeline.map(day => {
      const finished = completed.filter(deployment => dayKey(deployment.created_at) === day.key);
      return finished.length ? finished.filter(deployment => deployment.status !== "FAILED").length / finished.length * 100 : null;
    }),
    daily.map(day => day.p95),
    rollbacks.isSuccess ? timeline.map(day => recentRollbacks.filter(rollback =>
      rollback.status === "COMPLETED" && dayKey(rollback.completed_at ?? rollback.created_at) === day.key).length) : null,
  ];
  const serviceRows = [
    ...(services.data ?? []).map(service => ({
      ...service, name: service.name.split(" ")[0] === "Model" ? "Docker" : service.name.split(" ")[0],
      duration: /^\s*\d+(\.\d+)?\s*ms\s*$/.test(service.latency) ? parseFloat(service.latency) : null,
      measurement: "Latest connectivity probe",
      highlight: service.name.startsWith("MLflow"),
    })),
    ...(inferenceP95 === null ? [] : [{ name: "Inference (avg p95)", status: "online", duration: inferenceP95, measurement: "Average of p95 values reported by running endpoints", highlight: true }]),
  ];
  const maxServiceTime = Math.max(1, ...serviceRows.map(service => service.status === "online" ? service.duration ?? 0 : 0));
  const checkedAll = rows.length > 0 && rows.every(deployment => selected.includes(deployment.id));

  async function probe(deployment: Deployment) {
    const result = await readProbe(deployment);
    setProbes(current => ({ ...current, [deployment.id]: result }));
    return result;
  }

  async function syncHealth() {
    setSyncing(true);
    setHealthSyncError("");
    try {
      const targets = selectedRunning.length ? selectedRunning : running;
      if (targets.length) {
        const { data } = await api.post<{ results: { deployment_id: string; status: string; checked_at: string; latency_ms: number }[] }>(
          "/deployments/health/sync", { deployment_ids: targets.map(target => target.id) }, { timeout: 90000 });
        setProbes(current => ({ ...current, ...Object.fromEntries(data.results.map(result => [result.deployment_id, {
          checkedAt: result.checked_at, latency: result.latency_ms,
          status: result.status === "healthy" ? "Healthy" : result.status === "degraded" ? "Degraded"
            : result.status === "unknown" ? "Unknown" : "Unhealthy",
        } as Probe])) }));
      }
      // Fetch history only after the sync action has committed on the backend.
      await Promise.all([onReload(), services.refetch(), rollbacks.refetch(), activityLogs.refetch(),
        rollouts.refetch(), ...metrics.map(query => query.refetch())]);
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: unknown } } }).response?.data?.detail;
      setHealthSyncError(typeof detail === "string" ? detail : "Could not sync endpoint health. Try again.");
    } finally {
      setSyncing(false);
    }
  }

  async function refreshReadiness() {
    setRefreshingReadiness(true);
    setReadinessError("");
    const results = await Promise.allSettled(scope.filter(item => item.status === "RUNNING").map(async deployment => {
      const key = ["deployment-readiness", deployment.id, deployment.model_version, deployment.status];
      try {
        const { data } = await api.post<DeploymentReadiness>(`/deployments/${encodeURIComponent(deployment.id)}/readiness`, undefined,
          { params: { force_validation: true }, timeout: 240000 });
        queryClient.setQueryData(key, data);
      } catch (error) {
        queryClient.setQueryData(key, null);
        throw error;
      }
    }));
    if (results.some(result => result.status === "rejected")) setReadinessError("Some checks could not finish. Results remain pending or expire; retry Refresh Checks.");
    setRefreshingReadiness(false);
  }

  async function checkArtifact(deployment: Deployment) {
    setChecking(true);
    setValidationError("");
    try {
      const { data } = await api.post<Artifact>(`/models/${encodeURIComponent(deployment.model_name)}/versions/${deployment.model_version}/validation`, undefined, { timeout: 120000 });
      setArtifacts(previous => ({ ...previous, [deploymentVersion(deployment)]: data }));
      await Promise.all(readinessQueries.map(query => query.refetch()));
    } catch {
      setValidationError("Could not verify the model artifact or signature.");
    } finally { setChecking(false); }
  }

  return <>
    <header className="overview-hero deployment-hero">
      <div><h1>{uiText("Deployments")}</h1><p>{uiText("Manage live endpoints, rollout strategy, deployment health, latency, and rollback readiness across your ML workloads.")}</p></div>
      <div className="deployment-workflow" aria-hidden="true">{workflow.map((title, index) => <div key={title}>
        <div className="deployment-workflow-art">
          {title === "Registry" && <WorkflowCube />}
          {title === "Container Build" && <span className="deployment-workflow-stack"><WorkflowCube /><WorkflowCube /><WorkflowCube /><WorkflowCube /></span>}
          {title === "Endpoint" && <span className="deployment-workflow-window"><Code2 size={27} strokeWidth={1.9} /></span>}
          {title === "Monitor" && <span className="deployment-workflow-screen"><TrendingUp size={28} strokeWidth={1.9} /></span>}
        </div><strong>{uiText(title)}</strong>
        {index < workflow.length - 1 && <ArrowRight className="deployment-workflow-arrow" size={20} />}
      </div>)}</div>
    </header>

    <div className="deployment-toolbar workspace-toolbar" role="group" aria-label={uiText("Deployment filters")}>
      <label><Search size={15} /><input aria-label={uiText("Search deployments")} placeholder={uiText("Search deployments…")} value={search} onChange={event => setSearch(event.target.value)} /></label>
      <label><FolderGit2 size={15} /><select aria-label={uiText("Project")} value={project} onChange={event => setProject(event.target.value)}>
        <option value="">{uiText("All Projects")}</option>{projects.data?.map(item => <option key={item.id} value={item.id}>{resourceLabel(item.name)}</option>)}<option value="unassigned">{uiText("Unassigned")}</option>
      </select></label>
      <label><Layers size={15} /><select aria-label={uiText("Environment")} value={env} onChange={event => setEnv(event.target.value)}>
        <option value="">{uiText("All Environments")}</option>{environments.map(item => <option key={item} value={item}>{stageLabel(item)}</option>)}<option value="unassigned">{uiText("Unassigned")}</option>
      </select></label>
      <label><Activity size={15} /><select aria-label={uiText("Status")} value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">{uiText("All Statuses")}</option>{["Running", "Healthy", "Degraded", "Unhealthy", "Pending", "Failed", "Inactive"].map(item => <option key={item}>{item}</option>)}
      </select></label>
      <label><CalendarDays size={15} /><select aria-label={uiText("Activity date range")} value={days} onChange={event => setDays(Number(event.target.value))}>
        {[7, 30, 90].map(value => <option key={value} value={value}>{uiText("Last ")}{value}{uiText(" days")}</option>)}
      </select></label>
      <div className="deployment-actions">
        <button className="secondary-action" type="button" disabled={syncing || loading} onClick={() => void syncHealth()}>
          <RefreshCw size={15} />{syncing ? uiText("Syncing…") : uiText("Sync Health")}
        </button>
        {canDeploy && <button className="primary-action" type="button" onClick={onCreate}><Plus size={16} />{uiText("New Deployment")}</button>}
      </div>
    </div>
    {error && <p className="deployment-error" role="alert">{error} <button onClick={() => void onReload()}>{uiText("Retry")}</button></p>}

    <div className="overview-kpis deployment-kpis">{stats.map(([title, value, Icon, link], index) => <a className="overview-card kpi" href={`#${link}`} key={title}>
      <span><Icon size={19} /><strong>{uiText(title)}</strong></span><b>{loading && !deployments.length ? "—" : value}<ChevronRight size={15} /></b>
      {!loading && value !== "—" && trends[index] && <Trend values={trends[index]} bars={link === "deployment-readiness"} />}
    </a>)}</div>

    <Panel id="deployment-control" title={uiText("Deployment Control Center")} action={scope.length > 4 && <button type="button" onClick={() => setExpanded(value => !value)}>
      {expanded ? uiText("Show Fewer") : uiText("View All Deployments")} <ChevronRight size={14} />
    </button>}>
      {rows.length ? <Table headings={[
        <input type="checkbox" aria-label={uiText("Select visible deployments")} checked={checkedAll} onChange={() => setSelected(current => checkedAll
          ? current.filter(id => !rows.some(deployment => deployment.id === id))
          : [...new Set([...current, ...rows.map(deployment => deployment.id)])])} />,
        <span className="deployment-identity-head"><span>{uiText("Deployment")}</span><span>{uiText("Description")}</span></span>, "Version", "Environment", "Endpoint Path", "Replicas", "Traffic", "p95 Latency", "Error Rate", "Status", "Updated", "Action",
      ]}>
        {rows.map(deployment => {
          const samples = byDeployment.get(deployment.id) ?? [];
          const telemetry = metrics[scope.findIndex(item => item.id === deployment.id)];
          const requests = samples.reduce((total, sample) => total + sample.requests_count, 0);
          const errors = samples.reduce((total, sample) => total + sample.error_count, 0);
          const latestP95 = latencies(samples, "latency_p95_ms")[0];
          const route = (rollouts.data ?? []).find(route => route.stable_id === deployment.id || route.canary_id === deployment.id);
          const trafficShare = route ? route.mode === "staging" ? 0 : route.canary_id === deployment.id ? route.canary_percent : route.stable_percent : traffic(deployment);
          const directRouting = !route && deployment.rollout?.strategy === "direct";
          const endpoint = route?.endpoint_path ?? deploymentPredictionUrl(deployment.id);
          const environmentName = environment(deployment);
          const model = registry.data?.find(model => model.name === deployment.model_name && model.version === deployment.model_version);
          const regression = model?.metrics && ["rmse", "mae", "mse", "r2", "r2_score"].some(key => key in model.metrics!);
          const classification = model?.metrics && ["accuracy", "f1", "f1_score", "roc_auc", "auc"].some(key => key in model.metrics!);
          const description = textConfig(deployment, "description") || model?.description || (regression ? "Regression inference endpoint" : classification ? "Classification inference endpoint" : "Model inference endpoint");
          const live = deployment.status === "RUNNING";
          return <tr key={deployment.id}>
            <td><input type="checkbox" aria-label={uiText(`Select ${deployment.model_name} v${deployment.model_version}`)} checked={selected.includes(deployment.id)} onChange={() => setSelected(current =>
              current.includes(deployment.id) ? current.filter(id => id !== deployment.id) : [...current, deployment.id])} /></td>
            <td><button className="deployment-table-name" onClick={() => { setDetailId(deployment.id); setValidationError(""); }}>
              <Box size={17} /><span><strong><ResourceName name={deployment.model_name} /></strong>
                {description && <small className="deployment-description" title={uiText(description)}>{uiText(description)}</small>}
              </span>
            </button></td>
            <td><span className="health-pill">v{deployment.model_version}</span></td>
            <td>{environmentName ? <Status value={stageLabel(environmentName)} /> : <span className="deployment-unconfigured" title={uiText("No environment was configured for this deployment.")}>{uiText("Not set")}</span>}</td>
            <td><span className="deployment-inline" title={uiText(endpoint)}><Code2 size={13} />{uiText("/predict")}</span></td>
            <td title={uiText("Each deployment runs a single Docker container.")}>{deployment.status === "RUNNING" && deployment.container_id ? 1 : deployment.status === "STOPPED" ? 0 : "—"}</td>
            <td title={directRouting || trafficShare === null ? "Direct endpoint; no traffic split configured." : "Configured share of requests through the shared rollout endpoint."}>{!live ? "0%" : directRouting || trafficShare === null ? uiText("Direct") : `${trafficShare}%`}</td>
            <td>{!live ? uiText("No live traffic") : telemetry?.isError ? uiText("Unavailable") : !telemetry?.isSuccess ? uiText("Loading…") : requests === 0 ? uiText("No live traffic") : latestP95 == null ? uiText("Not measured") : ms(latestP95)}</td><td>{!live ? "—" : telemetry?.isError ? uiText("Unavailable") : !telemetry?.isSuccess ? uiText("Loading…") : requests > 0 ? `${(errors / requests * 100).toFixed(2)}%` : "—"}</td>
            <td title={probes[deployment.id]?.checkedAt ? `Health checked: ${new Date(probes[deployment.id].checkedAt).toLocaleString()}` : undefined}><Status value={statusOf(deployment, probes[deployment.id])} /></td><td title={new Date(updated(deployment)).toLocaleString()}>{age(updated(deployment))}</td>
            <td><button className="secondary-action" onClick={() => { setDetailId(deployment.id); setValidationError(""); }}>
              {live ? <>{uiText("Open Deployment ")}<ArrowUpRight size={12} /></> : <>{uiText("View Details ")}<ChevronRight size={13} /></>}
            </button></td>
          </tr>;
        })}
      </Table> : <p className="deployment-empty">{loading ? uiText("Loading deployments…") : uiText("No deployments match this selection.")}</p>}
    </Panel>

    <div className="deployment-reports">
      <Panel id="deployment-traffic" title={uiText("Request Volume & Latency")} help="Daily request totals and mean reported p50/p95 latency across the selected deployments. Days without latency measurements remain blank. These are averages of reported percentiles, not percentiles computed over all requests.">
        <div className="deployment-legend"><span><i />{requestsLabel}</span><span><i />{uiText("p50 Latency (ms)")}</span><span><i />{uiText("p95 Latency (ms)")}</span></div>
        {byDay.size ? <div className="deployment-plot"><ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={daily} barCategoryGap="24%" margin={{ top: 12, left: 4, right: 4, bottom: 4 }}>
            <defs><linearGradient id="deployment-request-fill" x1="0" y1="0" x2="0" y2="100%">
              <stop offset="0%" stopColor="#d4f9d8" /><stop offset="100%" stopColor="#53cf6a" />
            </linearGradient></defs>
            <CartesianGrid {...chartGridStyle} />
            <XAxis dataKey="date" ticks={dateTicks} minTickGap={20} {...chartAxisStyle} {...chartDateAxisStyle} {...{ interval: 0 }} />
            <YAxis yAxisId="requests" width={56} domain={[0, Math.ceil(requestAxis.top)]} ticks={requestTicks} allowDecimals={false} interval={0}
              tickFormatter={value => new Intl.NumberFormat("en", { maximumFractionDigits: displayThousands ? 2 : 0 }).format(displayThousands ? value / 1000 : value)}
              label={{ value: requestsLabel, angle: -90, position: "insideLeft", offset: 0, fontSize: 10, fill: "#8795aa" }} {...chartAxisStyle} />
            <YAxis yAxisId="latency" width={60} domain={[0, latencyAxis.top]} ticks={latencyAxis.ticks} interval={0} orientation="right"
              label={{ value: "Latency (ms)", angle: -90, position: "insideRight", offset: 0, fontSize: 10, fill: "#8795aa" }} {...chartAxisStyle} />
            <Tooltip content={<BiTooltip valueFormatter={(value, name) => name === "Requests" ? `${value.toLocaleString()} requests` : `${value.toLocaleString("en", { maximumFractionDigits: 2 })} ms`} />} cursor={{ fill: "#087d3b", fillOpacity: 0.04 }} isAnimationActive={false} wrapperStyle={{ zIndex: 50, pointerEvents: "none" }} />
            <Bar yAxisId="requests" dataKey="requests" name="Requests" fill="url(#deployment-request-fill)" maxBarSize={20} isAnimationActive={false} />
            <Line yAxisId="latency" dataKey="p50" name="Mean reported p50" stroke="#076d2a" strokeWidth={2.4} connectNulls={false}
              dot={{ r: 3, fill: "#076d2a", stroke: "#076d2a", strokeWidth: 1.7 }} activeDot={{ r: 4.5 }} isAnimationActive={false} />
            <Line yAxisId="latency" dataKey="p95" name="Mean reported p95" stroke="#2fbd3f" strokeWidth={2.4} connectNulls={false}
              dot={{ r: 3, fill: "#fff", stroke: "#2fbd3f", strokeWidth: 2 }} activeDot={{ r: 4.5 }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer></div> : <p className="deployment-empty">{metrics.some(query => query.isPending) ? uiText("Loading telemetry…") :
          metrics.some(query => query.isError) ? uiText("Telemetry unavailable.") : uiText("No recorded telemetry in this period.")}</p>}
      </Panel>

      <Panel id="deployment-health" title={uiText("Endpoint Health")}>
        <div className="deployment-health-chart">
          <div className="deployment-donut" style={{ background: healthSlices.length ? `conic-gradient(${healthSlices.join(", ")})` : "#e7ebef" }}>
            <div><strong>{running.length}</strong><small>{uiText("Endpoints")}</small></div>
          </div>
          <dl>{health.filter(item => item.label !== "Unknown" || item.count > 0).map(item => <div key={item.label}><dt><i style={{ background: item.color }} />{uiText(item.label)} ({item.count})</dt><dd>{running.length ? `${(item.count / running.length * 100).toFixed(1)}%` : "—"}</dd></div>)}</dl>
        </div>
      </Panel>

      <Panel id="deployment-rollouts" title={uiText("Rollout Status")} help="Live allocation for the shared rollout prediction endpoint. Stable serves all traffic, Staging disables production routing, and Canary splits requests between compatible model versions." action={canDeploy && trafficRollouts.length > 0 && <button type="button" onClick={() => editRollout()}>{uiText("Configure ")}<ChevronRight size={13} /></button>}>
        {trafficRollouts.length ? <ul className="deployment-rollouts">{trafficRollouts.slice(0, 4).map(route => (
          <li key={route.id} className="deployment-rollout-row"><div className="deployment-rollout-allocation"><strong title={uiText(`${route.model_name} · Stable v${route.stable_version}`)}><button className="deployment-table-name" aria-label={uiText(`View rollout for ${resourceLabel(route.model_name)}`)} onClick={() => editRollout(route)}><ResourceName name={route.model_name} /></button></strong><RolloutBar rollout={route} /></div>
            {(route.state === "aborted" || route.state === "blocked" || route.state === "degraded") && <p className="deployment-rollout-state" role="status">{route.state === "aborted" ? uiText("Canary aborted · Stable 100%") : route.state === "blocked" ? uiText("Rollback blocked") : uiText("Readiness degraded")}{route.reason ? ` — ${route.reason}` : ""}</p>}
            {route.mode === "canary" && <p className="deployment-rollout-analysis">{uiText("Analysis: ")}{route.analysis_state ?? uiText("pending")} · {route.checked_at ? `Checked ${age(route.checked_at)}` : uiText("Awaiting first check")}{uiText(" · Errors ≤ ")}{((route.analysis?.error_rate_threshold ?? 0.05) * 100).toFixed(1)}{uiText("% · Sampled p95 ≤ ")}{route.analysis?.latency_p95_ms ?? 500}{uiText(" ms")}</p>}
          </li>
        ))}</ul> : <p className="deployment-empty">{rollouts.isPending ? uiText("Loading rollouts…") : rollouts.isError ? uiText("Rollout configuration unavailable.") : uiText("No active rollouts.")}</p>}
      </Panel>

      <Panel id="deployment-services" title={uiText("Service Response Time")}>
        {serviceRows.length ? <dl className="deployment-services">{serviceRows.map(service => <div key={service.name} title={uiText(service.measurement)} className={service.highlight ? "deployment-service-highlight" : undefined}>
          <dt><ResourceName name={service.name} /></dt><span className="deployment-service-bar" aria-hidden="true">
            {service.status === "online" && service.duration !== null && <i style={{ width: `${service.duration / maxServiceTime * 100}%` }} />}
          </span><dd>{service.status === "online" ? ms(service.duration) : uiText("Offline")}</dd>
        </div>)}</dl> : <p className="deployment-empty">{services.isPending ? uiText("Checking services…") : uiText("Service timings unavailable.")}</p>}
      </Panel>

      <Panel id="deployment-activity" title={uiText("Recent Deployment Activity")} help="Latest recorded deployment actions from your personal journal and workspace rollback records. Manual health sync is saved in the journal. Filters and the selected period apply." action={<Link to="../settings?tab=activity">{uiText("View Activity ")}<ChevronRight size={14} /></Link>}>
        {healthSyncError && <p className="deployment-error" role="alert">{healthSyncError}</p>}
        {(activityLogs.isError || rollbacks.isError) && <p className="deployment-empty" role="alert">{uiText("Some activity could not be loaded. ")}<button type="button" onClick={() => { void activityLogs.refetch(); void rollbacks.refetch(); }}>{uiText("Retry")}</button></p>}
        {activity.length ? <ul className="deployment-activity">{activity.map(event => {
          const Icon = event.status === "complete" ? Check : event.status === "error" ? CircleX : Circle;
          return <li key={event.id}>
            <span className={`deployment-event-marker deployment-event-${event.status}`}><Icon size={event.status === "complete" ? 12 : 17} aria-hidden="true" /></span>
            <span><strong>{event.title}</strong> — <ResourceName name={event.description} /></span><time dateTime={event.date} title={new Date(event.date).toLocaleString()}>{age(event.date)}</time>
          </li>;
        })}</ul> : <p className="deployment-empty">{activityLogs.isPending || rollbacks.isPending ? uiText("Loading activity…") : activityLogs.isError || rollbacks.isError ? uiText("Activity unavailable.") : uiText("No activity recorded in this period.")}</p>}
      </Panel>
    </div>

    <Panel id="deployment-readiness" title={uiText("Rollback & Readiness")} help="Checks apply to the current deployment. Ready also requires an eligible earlier rollback target. Warning can appear with four passed checks when no safe target exists." action={<><button type="button" disabled={refreshingReadiness || readinessQueries.some(query => query.isFetching)} onClick={() => void refreshReadiness()}>{refreshingReadiness || readinessQueries.some(query => query.isFetching) ? uiText("Checking…") : uiText("Refresh Checks")}</button>{canRollback && running.length > 0 && <button type="button" disabled={!readiness.get((selectedRunning[0] ?? running[0]).id)?.fresh || !readiness.get((selectedRunning[0] ?? running[0]).id)?.report?.rollback.version} onClick={() => { const deployment = selectedRunning[0] ?? running[0]; onRollback(deployment, readiness.get(deployment.id)?.report?.rollback.version ?? undefined); }}>{uiText("Rollback ")}<ChevronRight size={14} /></button>}</>}>
      {readinessError && <p role="alert" className="deployment-error">{readinessError}</p>}
      <div className="deployment-readiness">
        {rows.length ? <Table headings={["Deployment", "Readiness", "Health Check", "Schema", "Signature", "Artifact"]}>
          {rows.map(deployment => {
            const result = readiness.get(deployment.id)!;
            return <tr key={deployment.id}>
              <td><button className="deployment-table-name" onClick={() => { setDetailId(deployment.id); setValidationError(""); }}><Box size={15} className={deployment.status !== "RUNNING" ? "deployment-inactive-icon" : undefined} /><ResourceName name={deployment.model_name} /><small>v{deployment.model_version} · :{deployment.port}</small></button></td>
              <td title={deployment.status !== "RUNNING" ? "Not applicable: deployment is not running." : result.query.isError ? "Checks unavailable" : result.fresh ? `Checked ${new Date(result.report!.checked_at).toLocaleString()}. ${result.report!.rollback.reasons.join(" ")}` : "Checks are pending or expired"}><Status value={result.status} /></td>
              {result.values.map((value, index) => <td key={index} title={result.report?.details[(["health", "schema", "signature", "artifact"] as const)[index]] ?? "Not checked"}>
                <CheckCell value={deployment.status === "RUNNING" ? value : undefined} />
              </td>)}
            </tr>;
          })}
        </Table> : <p className="deployment-empty">{uiText("No deployment checks available.")}</p>}
        <div className="deployment-readiness-summary">
          <div className="deployment-checks">{checkCounts.map(({ title, count, Icon, available, tone }) => <div key={title} data-tone={tone} title={uiText("Passed checks / running deployments in the current filters")}>
            <Icon size={21} /><span>{uiText(title)}<strong>{available ? `${count} / ${running.length}` : "—"}</strong></span>
          </div>)}</div>
          <div className="deployment-readiness-notes" data-tone={readinessNotices.some(item => item.tone === "warning") ? "warning" : readinessNotices.some(item => item.tone === "pending") || !readinessNotices.length ? "pending" : "success"}><Info size={15} aria-hidden="true" />
            {readinessNotices.length ? <ul>{readinessNotices.map(({ deployment, text, tone }, index) => <li key={`${deployment.id}:${index}`} data-tone={tone} aria-label={uiText(`${tone === "warning" ? "Warning" : tone === "pending" ? "Pending" : "Success"}: ${resourceLabel(deployment.model_name)}. ${text}`)}><strong><ResourceName name={deployment.model_name} /></strong> · {text}</li>)}</ul>
              : <p>{running.length ? uiText("Checks run automatically for running deployments. Use Refresh Checks to retry.") : uiText("Readiness checks are available for running endpoints.")}</p>}
          </div>
        </div>
      </div>
    </Panel>

    {rolloutOpen && selectedRollout && <div className="deployment-dialog-backdrop"><section className="overview-card deployment-rollout-dialog" role="dialog" aria-modal="true" aria-label={uiText("Configure traffic rollout")} onKeyDown={event => { if (event.key === "Escape" && !rolloutSaving) setRolloutOpen(false); }}>
      <header><h2>{uiText("Configure rollout")}</h2><button type="button" aria-label={uiText("Close")} disabled={rolloutSaving} onClick={() => setRolloutOpen(false)}><X size={19} /></button></header>
      <form onSubmit={event => { event.preventDefault(); void saveRollout(); }}>
        <label>{uiText("Stable deployment")}<select autoFocus disabled={rolloutSaving} value={rolloutStableId} onChange={event => editRollout((rollouts.data ?? []).find(route => route.id === event.target.value))}>{trafficRollouts.map(route => <option key={route.id} value={route.id}>{resourceLabel(route.model_name)} · v{route.stable_version}</option>)}</select></label>
        <label>{uiText("Rollout strategy")}<select disabled={rolloutSaving || !canDeploy} value={rolloutMode} onChange={event => setRolloutMode(event.target.value as DeploymentRollout["mode"])}><option value="stable">{uiText("Stable — 100% to the stable version")}</option><option value="staging">{uiText("Staging only — no production traffic")}</option><option value="canary">{uiText("Canary — split production traffic")}</option></select></label>
        {rolloutMode === "canary" && <><label>{uiText("Canary deployment")}<select disabled={rolloutSaving || !canDeploy} required value={rolloutCanaryId} onChange={event => setRolloutCanaryId(event.target.value)}><option value="">{uiText("Choose another running version")}</option>{canaryCandidates.map(candidate => <option key={candidate.id} value={candidate.id}>v{candidate.model_version}{uiText(" · port ")}{candidate.port}</option>)}</select></label>
          {!canaryCandidates.length && <p className="deployment-rollout-note">{uiText("Deploy another version of this same model to enable Canary routing. ")}<Link to={`../models?${new URLSearchParams({ search: selectedRollout.model_name })}`}>{uiText("Open Model Registry →")}</Link></p>}
          <fieldset disabled={rolloutSaving || !canDeploy} className="deployment-guardrails"><legend>{uiText("Automatic rollback guardrails")}</legend>
            <label>{uiText("Maximum error rate (%)")}<input type="number" min={0} max={100} step="any" value={Number((rolloutAnalysis.error_rate_threshold * 100).toFixed(4))} onChange={e => setRolloutAnalysis({ ...rolloutAnalysis, error_rate_threshold: Number(e.target.value) / 100 })} required /></label>
            <label>{uiText("Analysis window (seconds)")}<input type="number" min={30} max={3600} value={rolloutAnalysis.window_seconds} onChange={e => setRolloutAnalysis({ ...rolloutAnalysis, window_seconds: Number(e.target.value) })} required /></label>
            <label>{uiText("Minimum requests per window")}<input type="number" min={1} max={100000} value={rolloutAnalysis.min_requests} onChange={e => setRolloutAnalysis({ ...rolloutAnalysis, min_requests: Number(e.target.value) })} required /></label>
            <label>{uiText("Consecutive failed windows")}<input type="number" min={1} max={20} value={rolloutAnalysis.failure_limit} onChange={e => setRolloutAnalysis({ ...rolloutAnalysis, failure_limit: Number(e.target.value) })} required /></label>
            <label>{uiText("Maximum sampled p95 (ms)")}<input type="number" min={0.001} step="any" value={rolloutAnalysis.latency_p95_ms} onChange={e => setRolloutAnalysis({ ...rolloutAnalysis, latency_p95_ms: Number(e.target.value) })} required /></label>
            <label>{uiText("Consecutive failed readiness checks")}<input type="number" min={1} max={10} value={rolloutAnalysis.health_failure_limit} onChange={e => setRolloutAnalysis({ ...rolloutAnalysis, health_failure_limit: Number(e.target.value) })} required /></label>
          </fieldset>
          <p className="deployment-rollout-note">{uiText("Background checks run approximately every 15 seconds. Metric windows do not overlap. Insufficient data stays inconclusive. Stable must remain ready for rollback. No automatic promotion.")}</p>
          <label>{uiText("Canary allocation: ")}{rolloutPercent}%<input disabled={rolloutSaving || !canDeploy} type="range" min={1} max={100} step={1} value={rolloutPercent} onChange={event => setRolloutPercent(Number(event.target.value))} /></label>
        </>}
        <div className="deployment-rollout-preview"><RolloutBar rollout={{ ...selectedRollout, mode: rolloutMode, canary_version: canaryCandidates.find(item => item.id === rolloutCanaryId)?.model_version ?? selectedRollout.canary_version, canary_percent: rolloutMode === "canary" ? rolloutPercent : 0, stable_percent: rolloutMode === "canary" ? 100 - rolloutPercent : rolloutMode === "staging" ? 0 : 100, available: true, state: "running" }} /></div>
        {selectedRollout.analysis && <RolloutGuardrails rollout={selectedRollout} />}
        <p className="deployment-rollout-note">{uiText("Error and latency protection are both enabled for Canary. Defaults (5% and 500 ms) are project settings; adjust them to your service requirements.")}</p>
        <label>{uiText("Shared prediction endpoint")}<div className="deployment-detail-endpoint"><code>{selectedRollout.endpoint_path}</code><CopyButton text={selectedRollout.endpoint_path} label={uiText("Copy shared endpoint")} /></div></label>
        <p className="deployment-rollout-note">{uiText("Send requests to this shared endpoint to apply the split. Direct deployment endpoints remain available for tests. Canary percentages apply per request; small batches can vary.")}</p>
        {rolloutMode === "staging" && <p className="deployment-rollout-note">{uiText("Staging only rejects production requests on the shared endpoint. Use the direct deployment endpoint for tests.")}</p>}
        {rolloutError && <p className="deployment-error" role="alert">{rolloutError}</p>}
        <footer><button className="secondary-action" type="button" disabled={rolloutSaving} onClick={() => setRolloutOpen(false)}>{uiText("Cancel")}</button>{canDeploy && <button className="primary-action" disabled={rolloutSaving || (rolloutMode === "canary" && !canaryCandidates.some(item => item.id === rolloutCanaryId))}>{rolloutSaving ? uiText("Checking and saving…") : uiText("Apply Rollout")}</button>}</footer>
      </form>
    </section></div>}

    {detail && <div className="deployment-dialog-backdrop">
      <section className="overview-card deployment-dialog" role="dialog" aria-modal="true" aria-label={uiText("Deployment details")}
        onKeyDown={event => {
          if (event.key === "Escape" && !checking) setDetailId(undefined);
          if (event.key === "Tab") {
            const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
              'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])',
            )).filter(control => !control.closest("fieldset:disabled") && control.getClientRects().length > 0);
            const first = controls[0], last = controls[controls.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
          }
        }}>
        <header className="deployment-detail-header"><div className="deployment-detail-heading"><span className="deployment-detail-icon"><Rocket size={23} /></span><div><span className="deployment-detail-eyebrow">{uiText("Deployment details")}</span><h2><ResourceName name={detail.model_name} /> <span className="health-pill">v{detail.model_version}</span></h2></div></div><button type="button" aria-label={uiText("Close")} onClick={() => setDetailId(undefined)} disabled={checking} autoFocus><X size={20} /></button></header>
        <div className="deployment-detail-body">
          <div className="deployment-detail-summary"><div><span>{uiText("Status")}</span><Status value={statusOf(detail, probes[detail.id])} /></div><div><span>{uiText("Created")}</span><strong><time dateTime={detail.created_at} title={new Date(detail.created_at).toLocaleString()}>{new Date(detail.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</time></strong></div><div><span>{uiText("Port")}</span><strong>{detail.port || uiText("Not assigned")}</strong></div></div>
          <div className="deployment-detail-grid">
            <section className="deployment-detail-card"><h3><Code2 size={17} />{uiText("Prediction endpoint")}</h3><p>{uiText("Send a POST request with a JSON body and authentication. This URL is an API endpoint, not a web page.")}</p><div className="deployment-detail-endpoint"><span>{uiText("POST")}</span><code>{deploymentPredictionUrl(detail.id)}</code><CopyButton text={deploymentPredictionUrl(detail.id)} label={uiText("Copy prediction endpoint")} /></div><div className="deployment-detail-auth"><ShieldCheck size={15} /><div><strong>{uiText("Authentication required")}</strong><span>{uiText("Bearer token or ")}<code>{uiText("X-API-Key")}</code>{uiText(" header")}</span></div></div></section>
            <section className="deployment-detail-card"><h3><Monitor size={17} />{uiText("Infrastructure")}</h3><dl className="deployment-detail-metadata"><div><dt>{uiText("Container ID")}</dt><dd><code>{detail.container_id || uiText("Not assigned")}</code></dd></div><div><dt>{uiText("Deployment ID")}</dt><dd><code>{detail.id}</code></dd></div><div><dt>{uiText("Model version")}</dt><dd>v{detail.model_version}</dd></div></dl></section>
            <section className="deployment-detail-card deployment-detail-health"><div className="deployment-detail-card-heading"><h3><ShieldCheck size={17} />{uiText("Health & model checks")}</h3><span>{probes[detail.id]?.checkedAt ? `Endpoint checked: ${new Date(probes[detail.id].checkedAt).toLocaleTimeString()}` : uiText("Endpoint not checked yet")}</span></div><div className="deployment-detail-check-grid">
              <div><span className="deployment-detail-check-icon"><Timer size={18} /></span><span>{uiText("Health probe round-trip")}</span><strong>{probes[detail.id]?.latency == null ? uiText("Not checked") : ms(probes[detail.id].latency)}</strong><small>{uiText("Time taken to contact the endpoint.")}</small></div>
              <div><span className="deployment-detail-check-icon"><Box size={18} /></span><span>{uiText("Model artifact")}</span><strong data-state={artifacts[deploymentVersion(detail)] ? artifacts[deploymentVersion(detail)].artifact_available ? "passed" : "failed" : "pending"}>{artifacts[deploymentVersion(detail)] ? artifacts[deploymentVersion(detail)].artifact_available ? uiText("Available") : uiText("Unavailable") : uiText("Not checked")}</strong><small>{uiText("Model files and runtime loading.")}</small></div>
              <div><span className="deployment-detail-check-icon"><ShieldCheck size={18} /></span><span>{uiText("Input / output signature")}</span><strong data-state={artifacts[deploymentVersion(detail)] ? (artifacts[deploymentVersion(detail)].checks?.signature_valid ?? Boolean(artifacts[deploymentVersion(detail)].signature)) ? "passed" : "failed" : "pending"}>{artifacts[deploymentVersion(detail)] ? (artifacts[deploymentVersion(detail)].checks?.signature_valid ?? Boolean(artifacts[deploymentVersion(detail)].signature)) ? uiText("Verified") : uiText("Needs attention") : uiText("Not checked")}</strong><small>{uiText("Trial prediction and output format.")}</small></div>
            </div></section>
          </div>
          {predictionId === detail.id && <PredictionTester key={detail.id} deployment={detail} />}
          {(detail.error_message || validationError) && <p className="deployment-error deployment-detail-error" role="alert"><AlertTriangle size={16} />{validationError || detail.error_message}</p>}
        </div>
        <footer className="deployment-detail-footer"><div className="deployment-actions">
          {detail.status === "RUNNING" && <button type="button" className="primary-action" aria-expanded={predictionId === detail.id} onClick={() => setPredictionId(current => current === detail.id ? undefined : detail.id)}><Code2 size={14} />{uiText("Test prediction")}</button>}
          {detail.status === "RUNNING" && <button type="button" className="secondary-action" disabled={syncing || checking} onClick={async () => {
            setChecking(true);
            try { await probe(detail); } finally { setChecking(false); }
          }}><Activity size={14} />{uiText("Check health")}</button>}
          {canValidate && <button type="button" className="secondary-action" disabled={checking} onClick={() => void checkArtifact(detail)}><ShieldCheck size={14} />{checking ? uiText("Checking…") : uiText("Check Artifact")}</button>}
        </div><div className="deployment-actions deployment-detail-management">
          {canRollback && detail.status === "RUNNING" && <button type="button" className="secondary-action" disabled={checking || !readiness.get(detail.id)?.fresh || !readiness.get(detail.id)?.report?.rollback.version} onClick={() => { setDetailId(undefined); onRollback(detail, readiness.get(detail.id)?.report?.rollback.version ?? undefined); }}><RotateCcw size={14} />{uiText("Rollback")}</button>}
          {canStop && detail.status === "RUNNING" && <button type="button" className="secondary-action deployment-detail-stop" disabled={loading || checking} onClick={() => void onStop(detail.id)}><StopCircle size={14} />{uiText("Stop")}</button>}
        </div></footer>
      </section>
    </div>}

  </>;
}
