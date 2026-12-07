import { chartAxisStyle, chartDateAxisStyle, chartGridStyle } from "../components/charts/axisStyle";
import { uiText, useUiLanguage } from "../i18n";
import { ChartTooltip as Tooltip } from "../components/charts/ChartTooltip";
import { resourceLabel } from "../utils/resourceNames";
import { ResourceName } from "../components/ResourceName";
import { BiTooltip } from "../components/charts/ChartKit";
import { displayMetrics, metricLabel, formatMetric, metricDirection } from "../utils/metrics";
import { useState, type FormEvent, type ReactNode } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity, AlertTriangle, ArrowRight, ArrowUpFromLine, ArrowUpRight, Box, CalendarDays,
  Check, ChevronRight, CircleCheck, CircleX, Clock, Copy, FolderGit2, Info, Layers, Minus, Monitor, Plus, RefreshCw,
  Rocket, Search, ShieldCheck, SquareCheck, Workflow, X,
} from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, XAxis, YAxis } from "recharts";
import {
  api, fetchAuditLogs, fetchDeployments, fetchModels, fetchProjects, promoteModelVersion, syncModelMetrics,
} from "../api/client";
import type { RegisteredModel } from "../api/types";
import { useActionFeedback } from "../components/ActionFeedback";
import { useAuth } from "../context/AuthContext";
import "./ModelsPage.css";

const stages = [
  { value: "PRODUCTION", label: "Production", color: "#088332" },
  { value: "STAGING", label: "Staging", color: "#39c849" },
  { value: "CANDIDATE", label: "Candidate", color: "#97e6a4" },
  { value: "DEVELOPMENT", label: "Development", color: "#c7f2ce" },
  { value: "ARCHIVED", label: "Archived", color: "#a5adbc" },
];
const lifecycle = [
  [Box, "Register"], [SquareCheck, "Validate"], [Layers, "Version"],
  [ArrowUpFromLine, "Promote"], [Rocket, "Deploy"], [Activity, "Monitor"],
] as const;
const dayMs = 86_400_000;
const modelKey = (model: RegisteredModel) => `${model.name}:v${model.version}`;
const stageName = (value: string) => stages.find(stage => stage.value === value)?.label ?? (value || "—");
const metricValue = formatMetric;
const boundedMetrics = new Set(["auc", "roc_auc", "f1", "f1_score", "accuracy", "precision", "recall"]);

function primaryMetric(model: RegisteredModel): [string, number] | undefined {
  const values = displayMetrics(model.metrics);
  const preferred = model.primary_metric;
  if (preferred && preferred in values) return [preferred, values[preferred]];
  const key = ["rmse", "mae", "mse", "r2_score", "r2", "f1_score", "f1", "roc_auc", "auc", "accuracy", "precision", "recall", "loss"]
    .find(key => key in values);
  return key ? [key, values[key]] : undefined;
}

function modelDescription(model: RegisteredModel) {
  if (model.description) return model.description;
  const metrics = displayMetrics(model.metrics);
  const task = ["rmse", "mae", "mse", "r2", "r2_score"].some(key => key in metrics) ? "Regression model"
    : ["f1", "f1_score", "accuracy", "auc", "roc_auc"].some(key => key in metrics) ? "Classification model" : "Registered model";
  return `${task}${model.framework ? ` · ${model.framework}` : ""}`;
}

function relativeTime(value?: string | null) {
  const elapsed = Date.now() - Date.parse(value ?? "");
  if (!Number.isFinite(elapsed)) return "—";
  if (elapsed >= dayMs) return `${Math.floor(elapsed / dayMs)} d ago`;
  if (elapsed >= 3_600_000) return `${Math.floor(elapsed / 3_600_000)} h ago`;
  if (elapsed >= 60_000) return `${Math.floor(elapsed / 60_000)} min ago`;
  return "Just now";
}

function errorMessage(error: unknown, fallback: string) {
  if (error && typeof error === "object" && "response" in error) {
    const detail = (error.response as { data?: { detail?: unknown } } | undefined)?.data?.detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object" && "message" in detail && typeof detail.message === "string") return detail.message;
  }
  return fallback;
}


function MiniTrend({ values, label }: { values: number[]; label: string }) {
  useUiLanguage();
  const max = Math.max(1, ...values);
  const points = values.map((value, index) =>
    `${index * 78 / (values.length - 1) + 1},${18 - 15 * value / max}`).join(" ");
  return <svg className="models-kpi-trend" viewBox="0 0 80 22" role="img" aria-label={uiText(label)}>
    <title>{uiText(label)}</title>
    <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

function Panel({ title, children, action, id }: { title: string; children: ReactNode; action?: ReactNode; id?: string }) {
  useUiLanguage();
  return <section className="overview-card models-panel" id={id}>
    <h3>{uiText(title)}<Info aria-hidden="true" />{action}</h3>
    {children}
  </section>;
}

function RegistryTable({ headings, children }: { headings: ReactNode[]; children: ReactNode }) {
  useUiLanguage();
  return <div className="models-table-scroll"><table className="overview-table models-table">
    <thead><tr>{headings.map((heading, index) => <th key={index} scope="col">{uiText(heading)}</th>)}</tr></thead>
    <tbody>{children}</tbody>
  </table></div>;
}

function StagePill({ stage }: { stage: string }) {
  useUiLanguage();
  return <span className={`health-pill models-stage stage-${stage.toLowerCase()}`}>
    <i aria-hidden="true" />{stageName(stage)}
  </span>;
}

function Dialog({ title, onClose, children, creation = false, danger = false, wide = false }: { title: string; onClose: () => void; children: ReactNode; creation?: boolean; danger?: boolean; wide?: boolean }) {
  useUiLanguage();
  return <div className="models-dialog-backdrop" onKeyDown={event => {
    if (event.key === "Escape") onClose();
    if ((danger || wide) && event.key === "Tab") {
      const controls = event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href]');
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  }}>
    <section className={`overview-card models-dialog${creation ? " creation-dialog" : ""}${danger ? " models-danger-dialog" : ""}${wide ? " models-detail-dialog" : ""}`} role={danger ? "alertdialog" : "dialog"} aria-modal="true" aria-label={uiText(title)}>
      <div className="models-dialog-header"><div className="models-dialog-heading">{wide && <span className="models-dialog-model-icon"><Box size={23} /></span>}<div>{wide && <span className="models-detail-eyebrow">{uiText("Model details")}</span>}<h2>{uiText(title)}</h2></div></div><button type="button" aria-label={uiText("Close")} onClick={onClose}><X size={19} /></button></div>
      {children}
    </section>
  </div>;
}

type Validation = { artifact_available: boolean; signature: Record<string, unknown> | null;
  status: "not_checked" | "completed" | "failed"; checked_at: string | null;
  ready: boolean; passed: number; total: number;
  check_details: Record<string, string>;
  checks: { schema_valid: boolean | null; signature_valid: boolean | null; artifact_available: boolean | null; model_card_complete: boolean | null };
  model_card: { complete: boolean; missing: string[] } };

type Lineage = {
  run_id: string | null;
  metrics: Record<string, number>;
  git_commit: string | null;
  dataset_sha256: string | null;
  matching_datasets: { name: string; version: number }[];
  model_artifact_present: boolean | null;
  dependency_files: string[];
};

export function ModelsPage() {
  useUiLanguage();
  const { user } = useAuth();
  const { showSuccess } = useActionFeedback();
  const [params, setParams] = useSearchParams();
  const project = params.get("project") ?? "";
  const search = params.get("search") ?? "";
  const canRegister = Boolean(user && user.role !== "VIEWER");
  const canPromote = user?.role === "USER" || user?.role === "MAINTAINER" || user?.role === "ADMIN";
  const canViewAudit = Boolean(user);
  const [stageFilter, setStageFilter] = useState("");
  const [frameworkFilter, setFrameworkFilter] = useState("");
  const [days, setDays] = useState(30);
  const [showAll, setShowAll] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [detail, setDetail] = useState<RegisteredModel | null>(null);
  const [registering, setRegistering] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [formError, setFormError] = useState<string>();
  const [manualValidations, setValidations] = useState<Record<string, Validation & { checkedAt: string; sourceUpdatedAt?: string }>>({});
  const [lineage, setLineage] = useState<Lineage>();
  const [targetStage, setTargetStage] = useState("");
  const [forcePromotionOpen, setForcePromotionOpen] = useState(false);
  const [forceReason, setForceReason] = useState("");
  const [riskAccepted, setRiskAccepted] = useState(false);

  const registry = useQuery({ queryKey: ["model-registry", project], queryFn: () => fetchModels(project || undefined) });
  const projects = useQuery({ queryKey: ["model-registry-projects"], queryFn: fetchProjects });
  const deployments = useQuery({ queryKey: ["model-registry-deployments"], queryFn: fetchDeployments });
  const audit = useQuery({ queryKey: ["model-registry-audit", user?.id], queryFn: () => fetchAuditLogs(100), enabled: canViewAudit });
  const models = registry.data ?? [];
  const grouped = new Map<string, RegisteredModel[]>();
  for (const model of models) {
    const versions = grouped.get(model.name) ?? [];
    versions.push(model);
    grouped.set(model.name, versions);
  }
  for (const versions of grouped.values()) versions.sort((a, b) => b.version - a.version);
  const latest = [...grouped.values()].map(versions => versions[0]).sort((a, b) => a.name.localeCompare(b.name));
  const frameworks = [...new Set(latest.map(model => model.framework).filter(Boolean))].sort();
  const needle = search.trim().toLowerCase();
  const visible = latest.flatMap(model => {
    const versions = grouped.get(model.name)!;
    const match = versions.find(version =>
      (!stageFilter || version.stage === stageFilter) &&
      (!frameworkFilter || (frameworkFilter === "unknown" ? !version.framework : version.framework === frameworkFilter)));
    const searchable = [model.name, resourceLabel(model.name), model.description, ...versions.flatMap(version => [version.framework, version.mlflow_run_id])];
    return match && (!needle || searchable.some(value => value?.toLowerCase().includes(needle))) ? [match] : [];
  });
  const visibleNames = new Set(visible.map(model => model.name));
  const visibleVersions = models.filter(model => visibleNames.has(model.name));
  const rows = showAll ? visible : visible.slice(0, 4);
  const validationModels = detail && !visible.some(model => modelKey(model) === modelKey(detail)) ? [...visible, detail] : visible;
  const validationQueries = useQueries({ queries: validationModels.map(model => ({
    queryKey: ["model-validation-runtime", user?.id, model.name, model.version, model.updated_at],
    queryFn: async () => {
      const { data } = await api.get<Validation>(`/models/${encodeURIComponent(model.name)}/versions/${model.version}/validation`);
      return { ...data, checkedAt: data.checked_at ?? "", sourceUpdatedAt: model.updated_at };
    },
    staleTime: 60_000,
    retry: false,
  })) });
  const validations: Record<string, Validation & { checkedAt: string; sourceUpdatedAt?: string }> = {};
  validationModels.forEach((model, index) => {
    const manual = manualValidations[modelKey(model)];
    const result = validationQueries[index].data;
    const currentManual = manual?.sourceUpdatedAt === model.updated_at ? manual : undefined;
    if (result || currentManual) validations[modelKey(model)] = currentManual && (!result || currentManual.checkedAt >= result.checkedAt) ? currentManual : result!;
  });
  const active = deployments.data?.filter(deployment => deployment.status === "RUNNING" && visibleNames.has(deployment.model_name));
  const validated = visible.filter(model => validations[modelKey(model)]?.checks.signature_valid);
  const hasValidation = visible.some(model => validations[modelKey(model)] && validations[modelKey(model)].status !== "not_checked");
  const stageCounts = stages.map(stage => ({ ...stage, count: visible.filter(model => model.stage === stage.value).length }));
  let stageEnd = 0;
  const stageSlices = stageCounts.filter(stage => stage.count).map(stage => {
    const start = stageEnd;
    stageEnd += stage.count / visible.length * 100;
    return `${stage.color} ${start}% ${stageEnd}%`;
  });
  const timeline = Array.from({ length: days }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - days + index + 1);
    return { key: date.toDateString(), date: date.toLocaleDateString("en-US", { month: "short", day: "numeric" }), versions: 0, promotions: 0 };
  });
  const activityByDay = new Map(timeline.map(day => [day.key, day]));
  const trendByDay = (dates: string[]) => {
    const counts = new Map<string, number>();
    for (const date of dates) {
      const key = new Date(date).toDateString();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return timeline.map(day => counts.get(day.key) ?? 0);
  };
  const promotions = (canViewAudit ? audit.data ?? [] : []).filter(event =>
    event.action === "MODEL_PROMOTE" && event.resource_name &&
    visibleVersions.some(model => modelKey(model) === event.resource_name));
  for (const model of visibleVersions) {
    const day = activityByDay.get(new Date(model.created_at).toDateString());
    if (day) day.versions++;
  }
  for (const event of promotions) {
    const day = activityByDay.get(new Date(event.timestamp).toDateString());
    if (day) day.promotions++;
  }
  const hasPromotionHistory = canViewAudit && audit.isSuccess;
  const activityPeak = Math.max(...timeline.map(day => Math.max(day.versions, day.promotions)));
  const activityTickStep = Math.max(1, Math.ceil(activityPeak / 5));
  const activityTop = Math.max(activityTickStep, Math.ceil(activityPeak / activityTickStep) * activityTickStep);
  const activityTicks = Array.from({ length: activityTop / activityTickStep + 1 }, (_, index) => index * activityTickStep);
  const activityDateTicks = timeline.filter((_, index) => index % Math.max(1, Math.ceil(days / 9)) === 0 || index === days - 1).map(day => day.date);
  const activitySeen = new Set<string>();
  const activity = [
    ...visibleVersions.map(model => ({
      id: modelKey(model), date: model.created_at, label: model.version === 1 ? "Model registered" : "Version created",
      name: model.name, detail: model.version === 1 ? `v${model.version} registered` : `v${model.version}`, stage: "", icon: Box,
      resource: modelKey(model), context: "",
    })),
    ...promotions.map(event => {
      const stage = String(event.changes_json?.target_stage ?? "");
      const promoted = stage === "PRODUCTION";
      const forced = event.changes_json?.forced === true;
      const previous = event.changes_json?.previous_stage;
      return {
        id: event.id, date: event.timestamp, label: forced ? "Forced promotion" : promoted ? "Version promoted" : "Stage changed",
        name: event.resource_name!.replace(/:v\d+$/, ""),
        detail: !promoted && typeof previous === "string" ? stageName(previous) : event.resource_name!.split(":").pop(),
        stage, icon: forced ? AlertTriangle : promoted ? Box : Layers,
        resource: event.resource_name!, context: forced ? String(event.changes_json?.force_reason ?? "") : "",
      };
    }),
    ...(audit.data ?? []).filter(event =>
      ["MODEL_METRICS_SYNC", "MODEL_VALIDATE"].includes(event.action) &&
      !(event.changes_json?.reason === "production_promotion" &&
        ((event.changes_json?.validation as Validation | undefined)?.ready || event.changes_json?.override_requested)) &&
      visibleVersions.some(model => modelKey(model) === event.resource_name),
    ).map(event => {
      const name = event.resource_name!.replace(/:v\d+$/, "");
      const version = event.resource_name!.split(":").pop();
      const synced = event.action === "MODEL_METRICS_SYNC";
      const verified = Boolean(event.changes_json?.signature_present);
      const report = event.changes_json?.validation as Validation | undefined;
      const blocked = event.changes_json?.reason === "production_promotion" && report?.ready === false;
      const values = event.changes_json?.metrics;
      const recorded = values && typeof values === "object" ? displayMetrics(values as Record<string, unknown>) : {};
      const model = visibleVersions.find(model => modelKey(model) === event.resource_name);
      const main = model ? primaryMetric({ ...model, metrics: recorded })?.[0] : undefined;
      const ordered = [...new Set([main, "roc_auc", "auc", "accuracy", "f1_score", "f1", "rmse", "mae", ...Object.keys(recorded)])]
        .filter((key): key is string => Boolean(key && key in recorded && metricDirection(key)));
      const metricDetails = ordered.slice(0, 2).map(key => `${metricLabel(key)}: ${metricValue(recorded[key])}`).join(", ");
      const failedDetails = report ? Object.entries(report.check_details ?? {}).filter(([key]) => !report.checks[key as keyof Validation["checks"]]).map(([, reason]) => reason).join(" · ") : "";
      return {
        id: event.id, date: event.timestamp, name, stage: "",
        label: synced ? "Metrics synced" : blocked ? "Promotion blocked" : verified ? "Signature verified" : "Validation warning",
        detail: synced ? metricDetails || `${version} metrics synced` : blocked ? `${version} · ${report!.passed}/4 checks passed` : `${version} signature ${verified ? "validated" : "missing"}`,
        icon: synced ? RefreshCw : blocked ? AlertTriangle : verified ? ShieldCheck : AlertTriangle,
        resource: event.resource_name!, context: blocked ? failedDetails : "",
      };
    }),
  ].filter(event => activityByDay.has(new Date(event.date).toDateString()))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .filter(event => {
      const key = JSON.stringify([event.resource, event.label, event.detail, event.stage, event.context]);
      if (activitySeen.has(key)) return false;
      activitySeen.add(key);
      return true;
    }).slice(0, 5);
  const performance = visible.flatMap(model => {
    const primary = primaryMetric(model);
    return primary ? [{ name: model.name, version: model.version, key: primary[0], label: metricLabel(primary[0]), value: primary[1] }] : [];
  });
  const allChecked = rows.length > 0 && rows.every(model => selected.includes(model.name));

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setShowAll(false);
  }

  function openModel(model: RegisteredModel) {
    setForcePromotionOpen(false);
    setForceReason("");
    setRiskAccepted(false);
    setDetail(model);
    setTargetStage("");
    setLineage(undefined);
    setFormError(undefined);
  }

  async function submitRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name") ?? "").trim();
    if (!name || busy) return;
    setBusy(true);
    setFormError(undefined);
    try {
      await api.post("/models/register", {
        name,
        run_id: String(fields.get("run") ?? "").trim() || undefined,
        description: String(fields.get("description") ?? "").trim() || undefined,
        artifact_path: String(fields.get("artifact") ?? "").trim() || undefined,
        project_slug: String(fields.get("project") ?? "") || undefined,
      });
      setRegistering(false);
      showSuccess(`Registered ${name}.`);
      await registry.refetch();
    } catch (error) {
      setFormError(errorMessage(error, "Could not register the model."));
    } finally {
      setBusy(false);
    }
  }

  async function syncMetrics() {
    setSyncing(true);
    const candidates = visibleVersions.filter(model => model.mlflow_run_id);
    try {
      const results = await Promise.allSettled(candidates.map(async model => {
        const metrics = await syncModelMetrics(model.name, model.version);
        const detail = Object.entries(displayMetrics(metrics))
          .filter(([, value]) => Number.isFinite(value))
          .map(([name, value]) => `${metricLabel(name)}: ${metricValue(value)}`).join(", ");
        return [modelKey(model), { date: new Date().toISOString(), detail: detail || `v${model.version}` }] as const;
      }));
      const synced = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
      await Promise.all([registry.refetch(), deployments.refetch(), audit.refetch()]);
      setMessage(results.length
        ? `Synced metrics for ${synced.length} of ${results.length} versions.`
        : "No model versions with an MLflow run in this selection.");
    } finally {
      setSyncing(false);
    }
  }

  async function inspect(model: RegisteredModel, operation: "validation" | "lineage") {
    setBusy(true);
    setFormError(undefined);
    try {
      const url = `/models/${encodeURIComponent(model.name)}/versions/${model.version}/${operation}`;
      if (operation === "validation") {
        const { data } = await api.post<Validation>(url, undefined, { timeout: 120000 });
        setValidations(current => ({ ...current, [modelKey(model)]: { ...data, checkedAt: data.checked_at ?? "", sourceUpdatedAt: model.updated_at } }));
        await audit.refetch();
      } else {
        const { data } = await api.get<Lineage>(url);
        setLineage(data);
      }
    } catch (error) {
      setFormError(errorMessage(error, `Could not load model ${operation}.`));
    } finally {
      setBusy(false);
    }
  }

  async function promote(model: RegisteredModel, force = false) {
    if (!targetStage || busy) return;
    if (targetStage === "PRODUCTION" && !validations[modelKey(model)]?.ready && !force) {
      setFormError(undefined);
      setRiskAccepted(false);
      setForcePromotionOpen(true);
      return;
    }
    if (force && (!riskAccepted || forceReason.trim().length < 8)) return;
    setBusy(true);
    setFormError(undefined);
    try {
      await promoteModelVersion(model.name, model.version, targetStage, force ? { force: true, force_reason: forceReason.trim() } : undefined);
      showSuccess(force ? "Model promoted to Production with a recorded override." : `Model stage updated to ${stageName(targetStage)}.`);
      setDetail(null);
      setForcePromotionOpen(false);
      setForceReason("");
      setRiskAccepted(false);
      await Promise.all([registry.refetch(), ...(canViewAudit ? [audit.refetch()] : [])]);
    } catch (error) {
      const report = (error as { response?: { data?: { detail?: { validation?: Validation } } } }).response?.data?.detail?.validation;
      if (report) {
        setValidations(current => ({ ...current, [modelKey(model)]: { ...report, checkedAt: report.checked_at ?? "", sourceUpdatedAt: model.updated_at } }));
        if (!force && targetStage === "PRODUCTION") setForcePromotionOpen(true);
      }
      await audit.refetch();
      setFormError(errorMessage(error, error instanceof Error ? error.message : "Could not change the stage."));
    } finally {
      setBusy(false);
    }
  }

  const detailReport = detail ? validations[modelKey(detail)] : undefined;
  const detailMetrics = Object.entries(displayMetrics(detail?.metrics));
  const runtimeMetrics = new Set(["size_mb", "p95_latency_ms"]);

  const empty = <p className="models-empty">{registry.isPending ? uiText("Loading models…") : uiText("No models match this selection.")}</p>;
  const summary = [
    ["Registered Models", visible.length, Box, "model-registry", trendByDay(visibleVersions.filter(model => model.version === 1).map(model => model.created_at)), "Model registrations per day"],
    ["Model Versions", visibleVersions.length, Layers, "model-versions", timeline.map(day => day.versions), "Versions created per day"],
    ["Production Models", stageCounts[0].count, Rocket, "model-stages", audit.isSuccess ? trendByDay(promotions.filter(event => event.changes_json?.target_stage === "PRODUCTION").map(event => event.timestamp)) : null, "Production promotions per day"],
    ["Staging Models", stageCounts[1].count, Layers, "model-stages", audit.isSuccess ? trendByDay(promotions.filter(event => event.changes_json?.target_stage === "STAGING").map(event => event.timestamp)) : null, "Staging promotions per day"],
    ["Signature Verified", hasValidation ? `${validated.length} / ${visible.length}` : "—", ShieldCheck, "model-validation", hasValidation ? trendByDay(validated.map(model => validations[modelKey(model)].checkedAt)) : null, "Persisted signature validations per day"],
    ["Active Deployments", active?.length ?? "—", Monitor, "model-deployments", active ? trendByDay(active.map(deployment => deployment.created_at)) : null, "Creation dates of deployments that are active now"],
  ] as const;

  return <div className="models-dashboard">
    <div className="overview-hero models-hero">
      <div><h1>{uiText("Models")}</h1><p>{uiText("Manage registered models, versions, stages, signatures, metrics, and promotion workflows across your ML pipelines.")}</p></div>
      <div className="models-lifecycle" aria-hidden="true">{lifecycle.map(([Icon, label], index) => (
        <div key={label} className={`models-lifecycle-${label.toLowerCase()}`}>
          {label === "Register"
            ? <span className="models-lifecycle-icon iso-cube"><i /><b /><em /></span>
            : <span className="models-lifecycle-icon"><Icon size={30} strokeWidth={1.8} /></span>}
          <strong>{uiText(label)}</strong>
          {index < lifecycle.length - 1 && <ArrowRight className="models-lifecycle-arrow" size={16} />}
        </div>
      ))}</div>
    </div>

    <div className="models-toolbar workspace-toolbar" role="group" aria-label={uiText("Model filters")}>
      <label><Search size={15} /><input aria-label={uiText("Search models")} placeholder={uiText("Search models…")} value={search} onChange={event => setFilter("search", event.target.value)} /></label>
      <label><FolderGit2 size={15} /><select aria-label={uiText("Project")} value={project} onChange={event => setFilter("project", event.target.value)}>
        <option value="">{uiText("All Projects")}</option>
        {project && !projects.data?.some(item => item.slug === project || item.id === project) && <option value={project}>{project}</option>}
        {projects.data?.map(item => <option key={item.id} value={item.id === project ? item.id : item.slug}>{resourceLabel(item.name)}</option>)}
      </select></label>
      <label><Layers size={15} /><select aria-label={uiText("Stage")} value={stageFilter} onChange={event => setStageFilter(event.target.value)}>
        <option value="">{uiText("All Stages")}</option>{stages.map(stage => <option key={stage.value} value={stage.value}>{uiText(stage.label)}</option>)}
      </select></label>
      <label><Workflow size={15} /><select aria-label={uiText("Framework")} value={frameworkFilter} onChange={event => setFrameworkFilter(event.target.value)}>
        <option value="">{uiText("All Frameworks")}</option>{frameworks.map(framework => <option key={framework} value={framework}>{framework}</option>)}
        <option value="unknown">{uiText("Unknown framework")}</option>
      </select></label>
      <label><CalendarDays size={15} /><select aria-label={uiText("Activity date range")} value={days} onChange={event => setDays(Number(event.target.value))}>
        {[7, 30, 90].map(count => <option key={count} value={count}>{uiText("Last ")}{count}{uiText(" days")}</option>)}
      </select></label>
      <div className="models-toolbar-actions">
        <button className="secondary-action" type="button" disabled={registry.isFetching || syncing}
          onClick={() => canRegister ? void syncMetrics() : void Promise.all([registry.refetch(), deployments.refetch()])}>
          <RefreshCw size={14} />{syncing ? uiText("Syncing…") : canRegister ? uiText("Sync Metrics") : uiText("Refresh Registry")}
        </button>
        {canRegister && <button className="primary-action" type="button" onClick={() => { setFormError(undefined); setRegistering(true); }}><Plus size={16} />{uiText("Register Model")}</button>}
      </div>
    </div>
    <div className="overview-kpis models-kpis">
      {summary.map(([label, value, Icon, anchor, trend, trendLabel]) => <a className="overview-card kpi" href={`#${anchor}`} key={label}>
        <span><Icon size={18} /><strong>{uiText(label)}</strong></span><b>{registry.isPending ? "—" : value}<ChevronRight size={16} /></b>
        {registry.isSuccess && trend && <MiniTrend values={trend} label={uiText(trendLabel)} />}
      </a>)}
    </div>
    {registry.isError && <p role="alert" className="models-error">{uiText("Could not load the model registry.")}</p>}
    {message && <p role="status">{uiText(message)}</p>}

    <Panel id="model-registry" title={uiText(`Model Registry (${visible.length})`)} action={<button className="models-panel-action" onClick={() => setShowAll(current => !current)}>{showAll ? uiText("Show Fewer") : uiText("View All Models")} <ChevronRight size={14} /></button>}>
      {rows.length ? <RegistryTable headings={[
        <input type="checkbox" aria-label={uiText("Select visible models")} checked={allChecked} onChange={() => setSelected(current => allChecked ? current.filter(name => !rows.some(row => row.name === name)) : [...new Set([...current, ...rows.map(row => row.name)])])} />,
        "Model", stageFilter || frameworkFilter ? "Latest Matching Version" : "Latest Version", "Stage", "Framework", "Primary Metric", "Owner", "Last Updated", "Action",
      ]}>
        {rows.map(model => {
          const primary = primaryMetric(model);
          return <tr key={model.name}>
            <td><input type="checkbox" aria-label={uiText(`Select ${model.name}`)} checked={selected.includes(model.name)} onChange={() => setSelected(current => current.includes(model.name) ? current.filter(name => name !== model.name) : [...current, model.name])} /></td>
            <td><button type="button" className="models-name" onClick={() => openModel(model)}><Box size={17} /><span><strong><ResourceName name={model.name} /></strong><small title={modelDescription(model)}>{modelDescription(model)}</small></span></button></td>
            <td><span className="health-pill">v{model.version}</span></td><td><StagePill stage={model.stage} /></td>
            <td>{model.framework ? <span className="models-framework" data-framework={model.framework.toLowerCase()}>{model.framework}</span> : "—"}</td>
            <td>{primary ? <span className="health-pill models-primary-metric" title={uiText(`${metricLabel(primary[0])}: ${primary[1]}`)}>{metricLabel(primary[0])}: {metricValue(primary[1])}</span> : uiText("Not evaluated")}</td>
            <td>{model.owner ? <span className="models-inline models-owner"><i aria-hidden="true">{model.owner.trim().slice(0, 1).toUpperCase()}</i>{model.owner}</span> : "—"}</td>
            <td>{model.updated_at ? <span className="models-inline models-updated"><Clock size={12} />{relativeTime(model.updated_at)}</span> : "—"}</td>
            <td><button type="button" className="secondary-action" onClick={() => openModel(model)}>{uiText("View Model ")}<ArrowUpRight size={12} /></button></td>
          </tr>;
        })}
      </RegistryTable> : empty}
    </Panel>

    <div className="models-panel-grid">
      <Panel id="model-versions" title={uiText(`Version Activity (${days} days)`)}>
        <div className="models-chart-key">
          <span><i />{uiText("Versions Created")}</span>
          <span className={hasPromotionHistory ? undefined : "models-chart-key-unavailable"}
            title={hasPromotionHistory ? undefined : "Promotion history unavailable"}><i />{uiText("Stage Promotions")}</span>
        </div>
        <div className="models-version-chart"><ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={timeline} barCategoryGap="23%" margin={{ top: 12, right: 16, left: 0, bottom: 4 }}>
            <defs><linearGradient id="models-version-fill" x1="0" y1="0" x2="0" y2="100%">
              <stop offset="0%" stopColor="#d4f9d7" /><stop offset="100%" stopColor="#45ce64" />
            </linearGradient></defs>
            <CartesianGrid {...chartGridStyle} />
            <XAxis dataKey="date" ticks={activityDateTicks} minTickGap={22} {...chartAxisStyle} {...chartDateAxisStyle} {...{ interval: 0 }} />
            <YAxis allowDecimals={false} width={30} domain={[0, activityTop]} ticks={activityTicks} interval={0} {...chartAxisStyle} />
            <Tooltip content={<BiTooltip />} cursor={{ fill: "#087d3b", fillOpacity: 0.04 }} isAnimationActive={false} wrapperStyle={{ zIndex: 50, pointerEvents: "none" }} />
            <Bar dataKey="versions" name="Versions Created" fill="url(#models-version-fill)" maxBarSize={20} isAnimationActive={false} />
            {hasPromotionHistory && <Line dataKey="promotions" name="Stage Promotions" stroke="#087b30" strokeWidth={2}
              dot={{ r: 2.6, fill: "#fff", stroke: "#087b30", strokeWidth: 1.6 }} isAnimationActive={false} />}
          </ComposedChart>
        </ResponsiveContainer></div>
      </Panel>
      <Panel id="model-performance" title={uiText("Performance Comparison")}>
        {performance.length ? <RegistryTable headings={["Model", <span className="sr-only">{uiText("Value")}</span>, <span className="sr-only">{uiText("Relative value")}</span>, <span className="sr-only">{uiText("Displayed value")}</span>]}>
          {performance.map(metric => {
            const peers = performance.filter(item => item.key === metric.key).map(item => item.value);
            const bounded = boundedMetrics.has(metric.key) && peers.every(value => value >= 0 && value <= 1);
            const maximum = bounded ? 1 : Math.max(0, ...peers);
            const fill = maximum > 0 && metric.value >= 0 ? metric.value / maximum * 100 : metric.value === 0 ? 0 : null;
            const lowerIsBetter = metricDirection(metric.key) === "min";
            const scaleDescription = `${bounded ? "Scale: 0–1" : `Scale: 0–${metricValue(maximum)} for ${metric.label} only`}. ${lowerIsBetter ? "Lower is better" : "Higher is better"}. Different metrics are not directly comparable.`;
            const value = metricValue(metric.value);
            return <tr key={`${metric.name}:${metric.version}:${metric.key}`}><td><strong><ResourceName name={metric.name} /></strong> <small>({uiText(metric.label)})</small></td><td>{value}</td>
              <td>{fill === null ? "—" : <div className="models-metric-bar" data-direction={lowerIsBetter ? "min" : "max"} title={uiText(scaleDescription)} role="img" aria-label={uiText(`${metric.label}: ${value}. ${scaleDescription}`)}><i style={{ width: `${fill}%` }} /></div>}</td>
              <td aria-hidden="true">{fill !== null && value}</td>
            </tr>;
          })}
        </RegistryTable> : <p className="models-empty">{uiText("No recorded performance metrics.")}</p>}
      </Panel>
      <Panel id="model-stages" title={uiText("Registry by Stage")}>
        <div className="models-stage-chart">
          <div className="models-donut" style={{ background: stageSlices.length ? `conic-gradient(${stageSlices.join(", ")})` : "#e7ebef" }}>
            <div><strong>{visible.length}</strong><small>{uiText("Models")}</small></div>
          </div>
          <dl>{stageCounts.map(stage => <div key={stage.value}><dt><i style={{ background: stage.color }} />{uiText(stage.label)} ({stage.count})</dt><dd>{visible.length ? `${(stage.count / visible.length * 100).toFixed(1)}%` : "—"}</dd></div>)}</dl>
        </div>
      </Panel>
      <Panel id="model-validation" title={uiText("Validation & Signature Health")}>
        {rows.length ? <RegistryTable headings={["Model", "Schema Status", "Signature Validation", "Artifact Available", "Model Card"]}>
          {rows.map(model => {
            const stored = validations[modelKey(model)];
            const validation = stored?.status === "not_checked" ? undefined : stored;
            const schemaStatus = validation ? validation.checks.schema_valid ? "Valid" : "Invalid" : "—";
            const query = validationQueries[visible.findIndex(item => modelKey(item) === modelKey(model))];
            const checking = !stored && !query?.isError;
            const unknown = query?.isError ? <button type="button" className="models-validation-warning" title={uiText("The validation service could not complete this check. Click to retry.")} onClick={() => void query.refetch()}><AlertTriangle size={13} />{uiText("Retry check")}</button> : stored?.status === "not_checked" ? "Not checked" : "Checking…";
            const verified = validation?.checks.signature_valid;
            return <tr key={model.name}>
              <td><button className="models-text-action" title={uiText("Open model validation")} onClick={() => openModel(model)}><ResourceName name={model.name} /></button></td>
              <td>{schemaStatus === "Valid"
                ? <span className="models-validation-ok" title={uiText(validation?.check_details.schema_valid)}><Check size={14} aria-hidden="true" />{uiText("Valid")}</span>
                : validation ? <span className="models-validation-warning"><AlertTriangle size={13} />{schemaStatus === "—" ? uiText("Missing") : schemaStatus}</span> : unknown}</td>
              <td>{verified
                ? <span className="models-validation-ok" title={uiText(validation?.check_details.signature_valid)}><Check size={14} aria-hidden="true" />{uiText("Verified")}</span>
                : validation ? <span className="models-validation-warning"><AlertTriangle size={13} />{validation.signature ? uiText("Invalid") : uiText("Missing")}</span> : unknown}</td>
              <td>{validation?.artifact_available
                ? <span className="models-validation-ok"><Check size={14} aria-hidden="true" />{uiText("Available")}</span>
                : validation ? <span className="models-validation-warning"><AlertTriangle size={13} />{uiText("Unavailable")}</span> : unknown}</td>
              <td>{validation ? <span className={`health-pill ${validation.model_card.complete ? "models-card-complete" : "models-validation-warning"}`} title={validation.model_card.complete ? "Model-card document includes intended use, training data, evaluation and limitations, with recorded evaluation metrics." : `Missing: ${validation.model_card.missing.join(", ")}`}>
                {validation.model_card.complete ? <Check size={13} /> : <AlertTriangle size={13} />}{validation.model_card.complete ? uiText("Complete") : uiText("Incomplete")}
              </span> : checking ? uiText("Checking…") : unknown}</td>
            </tr>;
          })}
        </RegistryTable> : empty}
      </Panel>
      <Panel id="model-activity" title={uiText("Recent Model Activity")} action={<Link to="/app/settings?tab=activity">{uiText("View Activity & Logs ")}<ChevronRight size={14} /></Link>}>
        {activity.length ? <RegistryTable headings={["Time", "Activity", "Model", "Details"]}>
          {activity.map(({ icon: Icon, ...event }) => <tr key={event.id}><td title={new Date(event.date).toLocaleString()}>{relativeTime(event.date)}</td><td><span className={`models-inline${Icon === AlertTriangle ? " models-activity-warning" : ""}`}><Icon size={14} aria-hidden="true" />{uiText(event.label)}</span></td>
            <td><strong><ResourceName name={event.name} /></strong></td><td title={event.context || undefined}>{event.detail} {event.stage && <>→ <StagePill stage={event.stage} /></>}</td>
          </tr>)}
        </RegistryTable> : <p className="models-empty">{uiText("No recorded activity in this period.")}</p>}
      </Panel>
      <Panel id="model-promotion" title={uiText("Promotion Readiness")}>
        {rows.length ? <RegistryTable headings={["Model", "Current Stage", "Checks (4/4)", "Ready to Promote"]}>
          {rows.map(model => {
            const result = validations[modelKey(model)];
            const checkFailed = validationQueries[visible.findIndex(item => modelKey(item) === modelKey(model))]?.isError;
            const passed = result && result.status !== "not_checked" ? result.passed : null;
            const checkLabels = { schema_valid: "Schema", signature_valid: "Input/output signature", artifact_available: "Model files", model_card_complete: "Model card" };
            const checkDetails = result?.check_details ? Object.entries(result.check_details).map(([key, reason]) => `${checkLabels[key as keyof typeof checkLabels]}: ${reason}`).join(" · ") : "Checks not completed";
            return <tr key={model.name}>
              <td><button className="models-text-action" onClick={() => openModel(model)}><ResourceName name={model.name} /></button></td><td><StagePill stage={model.stage} /></td>
              <td><button type="button" className="models-text-action" onClick={() => openModel(model)} aria-label={uiText(`View validation checks for ${resourceLabel(model.name)}`)} title={uiText(checkDetails)}>{passed === null ? checkFailed ? uiText("Check failed") : result?.status === "not_checked" ? uiText("Not checked") : uiText("Checking…") : <span className="models-promotion-checks">
                {passed === 4 ? <Check size={14} aria-hidden="true" /> : <AlertTriangle size={13} aria-hidden="true" />}
                {passed} / 4
              </span>}</button></td>
              <td>{model.stage === "PRODUCTION" ? "—"
                : model.stage === "ARCHIVED" ? <span className="health-pill models-promotion-neutral"><Minus size={12} aria-hidden="true" />{uiText("Not Applicable")}</span>
                : passed === 4 ? <span className="health-pill" title={uiText(checkDetails)}><CircleCheck size={12} aria-hidden="true" />{uiText("Ready")}</span>
                : passed !== null ? <span className="health-pill models-promotion-neutral" title={uiText(checkDetails)}><CircleX size={12} aria-hidden="true" />{uiText("Not Ready")}</span>
                : checkFailed ? uiText("Check failed") : result?.status === "not_checked" ? uiText("Not checked") : uiText("Checking…")}</td>
            </tr>;
          })}
        </RegistryTable> : empty}
      </Panel>
      <Panel id="model-deployments" title={uiText("Deployment Readiness")}>
        <div className="models-deployment">
          <span aria-hidden="true"><Layers size={24} strokeWidth={2.2} /></span>
          <strong>{deployments.isError ? uiText("Deployment status unavailable") : deployments.isPending ? uiText("Loading deployments…") : active?.length ? `${active.length} active deployment${active.length === 1 ? "" : "s"}` : uiText("No active deployments")}</strong>
          {deployments.isSuccess && !active?.length && <p>{uiText("There are no active deployments for the selected models.")}{canPromote && <><br />{uiText("Select a model and version in the registry to deploy it.")}</>}
          </p>}
          <a className="secondary-action" href="#model-registry"><Rocket size={15} />{canPromote ? uiText("Deploy from Registry") : uiText("View Registry")}</a>
        </div>
      </Panel>
    </div>

    {registering && <Dialog creation title={uiText("Register Model")} onClose={() => { if (!busy) setRegistering(false); }}>
      <form className="models-form" onSubmit={submitRegistration}>
        <label>{uiText("Model name")}<input name="name" required maxLength={200} autoFocus /></label>
        <label>{uiText("Project")}<select name="project" defaultValue={project}>
          <option value="">{uiText("No project")}</option>
          {project && !projects.data?.some(item => item.slug === project || item.id === project) && <option value={project}>{project}</option>}
          {projects.data?.map(item => <option key={item.id} value={item.id === project ? item.id : item.slug}>{resourceLabel(item.name)}</option>)}
        </select></label>
        <label>{uiText("MLflow run ID")}<input name="run" /></label><label>{uiText("Artifact path")}<input name="artifact" /></label>
        <label>{uiText("Description")}<textarea name="description" rows={2} /></label>
        {formError && <p className="models-error" role="alert">{formError}</p>}
        <button type="submit" className="primary-action" disabled={busy}>{busy ? uiText("Registering…") : uiText("Register Model")}</button>
      </form>
    </Dialog>}

    {detail && !forcePromotionOpen && <Dialog wide title={resourceLabel(detail.name)} onClose={() => { if (!busy) setDetail(null); }}>
      <div className="models-detail-body">
        <div className="models-detail-summary">
          <label>{uiText("Version")}<select autoFocus disabled={busy} value={detail.version} onChange={event => {
            const version = grouped.get(detail.name)?.find(model => model.version === Number(event.target.value));
            if (version) openModel(version);
          }}>{grouped.get(detail.name)?.map(model => <option key={model.version} value={model.version}>v{model.version}</option>)}</select></label>
          <div><span>{uiText("Current stage")}</span><StagePill stage={detail.stage} /></div>
          <div><span>{uiText("Framework")}</span><strong>{detail.framework ?? uiText("Not specified")}</strong></div>
          {canPromote && <Link className="secondary-action" to={`../deployments?${new URLSearchParams({ model: detail.name, version: String(detail.version) })}`}><Rocket size={15} />{uiText("Deploy ")}<ArrowUpRight size={12} /></Link>}
        </div>
        <div className="models-detail-grid">
          <section className="models-detail-card" aria-label={uiText("Model information")}>
            <h3><Info size={17} />{uiText("Model information")}</h3>
            <p className="models-detail-description">{modelDescription(detail)}</p>
            <dl className="models-detail-metadata">
              <div><dt>{uiText("Technical name")}</dt><dd className="models-detail-copy"><code title={uiText(detail.name)}>{detail.name}</code><button type="button" className="secondary-action" aria-label={uiText("Copy technical model name")} title={uiText("Copy technical model name")} onClick={() => void navigator.clipboard.writeText(detail.name)}><Copy size={13} /></button></dd></div>
              <div><dt>{uiText("MLflow run")}</dt><dd><code>{detail.mlflow_run_id ?? uiText("Not linked")}</code></dd></div>
              <div><dt>{uiText("Owner")}</dt><dd>{detail.owner ?? uiText("Not assigned")}</dd></div>
              <div><dt>{uiText("Registered")}</dt><dd><time dateTime={detail.created_at} title={new Date(detail.created_at).toLocaleString()}>{new Date(detail.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</time></dd></div>
            </dl>
          </section>
          <section className="models-detail-card" aria-label={uiText("Model metrics")}>
            <h3><Activity size={17} />{uiText("Evaluation metrics")}</h3>
            <div className="models-detail-metric-grid">{detailMetrics.filter(([key]) => !runtimeMetrics.has(key)).map(([key, value]) => <div key={key} className="models-detail-metric"><span>{metricLabel(key)}</span><strong title={String(value)}>{metricValue(value)}</strong></div>)}</div>
            {!detailMetrics.some(([key]) => !runtimeMetrics.has(key)) && <p className="models-detail-description">{uiText("No evaluation metrics recorded.")}</p>}
            {detailMetrics.some(([key]) => runtimeMetrics.has(key)) && <div className="models-detail-runtime">{detailMetrics.filter(([key]) => runtimeMetrics.has(key)).map(([key, value]) => <div key={key}><span>{key === "size_mb" ? uiText("Model size") : uiText("P95 latency")}</span><strong title={String(value)}>{metricValue(value)} {key === "size_mb" ? uiText("MB") : uiText("ms")}</strong></div>)}</div>}
          </section>
          <section className="models-detail-card models-detail-checks" aria-label={uiText("Validation checks")}>
            <div className="models-detail-card-heading"><h3><ShieldCheck size={18} />{uiText("Validation checks ")}<span className="models-detail-count">{detailReport && detailReport.status !== "not_checked" ? `${detailReport.passed}/4` : uiText("Not checked")}</span></h3>
              <div className="models-toolbar-actions"><button type="button" className="secondary-action" disabled={busy} onClick={() => void inspect(detail, "lineage")}><Workflow size={14} />{uiText("View Lineage")}</button><button type="button" className="primary-action" disabled={busy} onClick={() => void inspect(detail, "validation")}><RefreshCw size={14} />{busy ? uiText("Working…") : uiText("Run Validation")}</button></div>
            </div>
            <p className="models-detail-checked-at">{detailReport?.checked_at ? `Last checked: ${new Date(detailReport.checked_at).toLocaleString()}` : uiText("Run validation to check this model before promotion.")}</p>
            <ul className="models-detail-check-grid">{Object.entries({ schema_valid: "Input schema", signature_valid: "Prediction & output signature", artifact_available: "Model files & loading", model_card_complete: "Model documentation" }).map(([key, label]) => {
              const passed = detailReport?.checks[key as keyof Validation["checks"]];
              const status = passed === true ? "passed" : passed === false ? "failed" : "pending";
              return <li key={key} data-result={status}><div className="models-detail-check-title"><span className="models-detail-check-icon">{passed === true ? <Check size={16} /> : passed === false ? <AlertTriangle size={16} /> : <Clock size={16} />}</span><strong>{uiText(label)}</strong><span className="models-detail-check-status">{passed === true ? uiText("Passed") : passed === false ? uiText("Needs attention") : uiText("Not checked")}</span></div><p>{detailReport?.check_details[key] ?? uiText("Run validation to check this model.")}</p></li>;
            })}</ul>
            {detail.stage === "PRODUCTION" && detailReport && !detailReport.ready && <p className="models-detail-production-note"><Info size={14} />{uiText("This model is already in Production. Failed checks do not stop its deployment.")}</p>}
          </section>
          {lineage && <section className="models-detail-card models-detail-lineage"><h3><Workflow size={17} />{uiText("Training lineage")}</h3><dl className="models-detail-metadata">
            <div><dt>{uiText("Git commit")}</dt><dd><code>{lineage.git_commit ?? uiText("Not recorded")}</code></dd></div>
            <div><dt>{uiText("Dataset SHA-256")}</dt><dd><code>{lineage.dataset_sha256 ?? uiText("Not recorded")}</code></dd></div>
            <div><dt>{uiText("Dataset versions")}</dt><dd>{lineage.matching_datasets.map(dataset => `${resourceLabel(dataset.name)} · v${dataset.version}`).join(", ") || uiText("None found")}</dd></div>
            <div><dt>{uiText("Model artifact")}</dt><dd>{lineage.model_artifact_present == null ? uiText("Not checked") : lineage.model_artifact_present ? uiText("Found") : uiText("Missing")}</dd></div>
            <div><dt>{uiText("Dependencies")}</dt><dd>{lineage.dependency_files.join(", ") || uiText("Not recorded")}</dd></div>
          </dl></section>}
          {canPromote && <section className="models-detail-card models-detail-transition"><h3><ArrowUpFromLine size={17} />{uiText("Stage transition")}</h3>
            <form onSubmit={event => { event.preventDefault(); void promote(detail); }}>
              <label>{uiText("Target stage")}<select disabled={busy} required value={targetStage} onChange={event => setTargetStage(event.target.value)}><option value="">{uiText("Select a stage")}</option>{stages.filter(stage => stage.value !== detail.stage).map(stage => <option key={stage.value} value={stage.value}>{uiText(stage.label)}</option>)}</select></label>
              <button className="primary-action" disabled={!targetStage || busy}>{targetStage === "PRODUCTION" && !detailReport?.ready ? uiText("Review Risks and Continue") : uiText("Confirm Stage Transition")}</button>
              {targetStage === "PRODUCTION" && <p>{uiText("Production requires 4/4 checks by default. A forced promotion requires explicit risk acceptance and a justification.")}</p>}
            </form>
          </section>}
        </div>
        {formError && <p className="models-error" role="alert">{formError}</p>}
      </div>
    </Dialog>}
    {detail && forcePromotionOpen && <Dialog danger title={uiText("Force Production Promotion")} onClose={() => { if (!busy) setForcePromotionOpen(false); }}>
      <form className="models-form" onSubmit={event => { event.preventDefault(); void promote(detail, true); }}>
        <p className="models-force-warning"><AlertTriangle size={20} />{uiText("This model has not passed all required checks. Forcing promotion can cause prediction failures or unreliable results.")}</p>
        <p><strong>{resourceLabel(detail.name)} · v{detail.version}</strong>{uiText(" → Production")}</p>
        <ul className="models-force-failures">{Object.entries({ schema_valid: "Input schema", signature_valid: "Trial prediction and output signature", artifact_available: "Model files and loading", model_card_complete: "Model documentation" }).filter(([key]) => validations[modelKey(detail)]?.checks[key as keyof Validation["checks"]] !== true).map(([key, label]) => <li key={key}><strong>{uiText(label)}</strong><span>{validations[modelKey(detail)]?.check_details[key] ?? uiText("Not checked")}</span></li>)}</ul>
        <p>{uiText("The backend reruns validation. This override accepts any remaining failed checks and is recorded with your identity and justification. The current Production version of this model, if any, will be archived.")}</p>
        <label>{uiText("Required justification")}<textarea autoFocus value={forceReason} onChange={event => setForceReason(event.target.value)} minLength={8} maxLength={1000} required disabled={busy} placeholder={uiText("Explain why this model must go to Production despite the failed checks.")} /></label>
        <label className="models-risk-acceptance"><input type="checkbox" checked={riskAccepted} onChange={event => setRiskAccepted(event.target.checked)} disabled={busy} required />{uiText("I understand the risks and accept responsibility for this forced promotion.")}</label>
        <div className="models-toolbar-actions"><button type="button" className="secondary-action" disabled={busy} onClick={() => setForcePromotionOpen(false)}>{uiText("Cancel")}</button><button type="submit" className="models-force-confirm" disabled={busy || !riskAccepted || forceReason.trim().length < 8}>{busy ? uiText("Validating and promoting…") : uiText("Force Promotion to Production")}</button></div>
        {formError && <p className="models-error" role="alert">{formError}</p>}
      </form>
    </Dialog>}
  </div>;
}
