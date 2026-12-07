import { chartAxisStyle, chartDateAxisStyle, chartGridStyle } from "./charts/axisStyle";
import { uiText, useUiLanguage } from "../i18n";
import { ChartTooltip as Tooltip } from "./charts/ChartTooltip";
import { dateBuckets } from "../utils/dateRanges";
import { resourceLabel } from "../utils/resourceNames";
import { formatMetric, metricLabel, numericMetrics, displayMetrics, metricDirection } from "../utils/metrics";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Award, FlaskConical, Rocket } from "lucide-react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { fetchAuditLogs, fetchExperimentRuns, fetchProjects } from "../api/client";
import type { AuditLog, Deployment, Experiment, ExperimentRun, RegisteredModel } from "../api/types";
import { useAuth } from "../context/AuthContext";

type RunRow = { experiment: Experiment; run: ExperimentRun };
function runMetrics(run: ExperimentRun) {
  return displayMetrics(run.metrics);
}


function dateLabel(value: string | number | undefined, time = false) {
  return value ? new Date(value).toLocaleString("en-US", {
    month: "short", day: "numeric", ...(time ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  }) : "—";
}

export function OverviewActivity({ deployments, experiments, models, deploymentsUnavailable, experimentsUnavailable, infrastructure }: {
  deployments: Deployment[];
  experiments: Experiment[];
  models: RegisteredModel[];
  deploymentsUnavailable: boolean;
  experimentsUnavailable: boolean;
  infrastructure: ReactNode;
}) {
  useUiLanguage();
  const { user } = useAuth();
  const [period, setPeriod] = useState(30);
  const [historyHover, setHistoryHover] = useState<{ index: number; key: "success" | "failed" | "rolledBack" } | null>(null);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [runsUnavailable, setRunsUnavailable] = useState(false);
  const [audit, setAudit] = useState<AuditLog[]>([]);
  const [auditUnavailable, setAuditUnavailable] = useState(false);
  const [projectNames, setProjectNames] = useState<Record<string, string>>({});
  const [selectedProject, setSelectedProject] = useState("");
  const [showOtherMetrics, setShowOtherMetrics] = useState(false);
  useEffect(() => {
    let active = true;
    fetchProjects().then(projects => {
      if (active) setProjectNames(Object.fromEntries(projects.flatMap(project => [[project.slug, project.name], [project.id, project.name]])));
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const results = await Promise.allSettled(experiments.map(async experiment =>
        (await fetchExperimentRuns(experiment.experiment_id)).map(run => ({ experiment, run }))
      ));
      if (!active) return;
      setRunsUnavailable(results.some(result => result.status === "rejected"));
      setRuns(results.flatMap(result => result.status === "fulfilled" ? result.value : [])
        .sort((a, b) => (b.run.start_time ?? 0) - (a.run.start_time ?? 0)));
    })();
    return () => { active = false; };
  }, [experiments]);

  useEffect(() => {
    let active = true;
    setAudit([]);
    setAuditUnavailable(false);
    void (async () => {
      try {
        const logs = await fetchAuditLogs(100);
        if (active) setAudit(logs);
      } catch {
        if (active) setAuditUnavailable(true);
      }
    })();
    return () => { active = false; };
  }, [user?.id]);

  const now = Date.now();
  const deploymentDates = deployments.map(item => Date.parse(item.created_at));
  const rollbackDates = audit.filter(item => item.action === "DEPLOYMENT_ROLLBACK").map(item => Date.parse(item.timestamp));
  const history = dateBuckets(period || null, [...deploymentDates, ...rollbackDates], now).map(({ start, end, date }) => {
    const records = deployments.filter(item => {
      const created = Date.parse(item.created_at);
      return created >= start && created < end && created <= now;
    });
    return {
      date,
      success: records.filter(item => item.status === "RUNNING").length,
      failed: records.filter(item => item.status === "FAILED").length,
      rolledBack: audit.filter(item => {
        const timestamp = Date.parse(item.timestamp);
        return item.action === "DEPLOYMENT_ROLLBACK" && (!item.status || item.status.toUpperCase() === "SUCCESS") && timestamp >= start && timestamp < end && timestamp <= now;
      }).length,
    };
  });
  const historyMaximum = Math.max(1, ...history.flatMap(item => [item.success, item.failed, ...(auditUnavailable ? [] : [item.rolledBack])]));
  const historyTickStep = Math.max(1, Math.ceil(historyMaximum / 4));
  const historyUpper = Math.ceil(historyMaximum / historyTickStep) * historyTickStep;
  const historyTicks = Array.from({ length: historyUpper / historyTickStep + 1 }, (_, index) => index * historyTickStep);
  const series = [
    { key: "success", label: "Running", color: "#087d3b" },
    { key: "failed", label: "Failed", color: "#b4e99b" },
    { key: "rolledBack", label: "Rolled Back", color: "#c5cdd0" },
  ] as const;
  const promotions = audit.filter(item => item.action === "MODEL_PROMOTE" && (!item.status || item.status.toUpperCase() === "SUCCESS"))
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, 3);

  const projectKey = ({ experiment, run }: RunRow) => experiment.tags?.["mlite.project"] ?? run.tags?.["mlite.project"] ?? "unassigned";
  const projectKeys = [...new Set(runs.map(projectKey))];
  const activeProject = projectKeys.includes(selectedProject) ? selectedProject : projectKeys[0] ?? "";
  const projectRuns = runs.filter(row => projectKey(row) === activeProject);
  const availableMetrics = [...new Set(projectRuns.flatMap(({ run }) => Object.keys(runMetrics(run))))];
  const regression = ["mae", "mse", "rmse", "r2", "r2_score"].some(key => availableMetrics.includes(key));
  const classification = ["accuracy", "precision", "recall", "f1", "f1_score"].some(key => availableMetrics.includes(key));
  const primaryMetrics = regression ? ["mae", "mse", "rmse", availableMetrics.includes("r2_score") ? "r2_score" : "r2"]
    : classification ? ["accuracy", "precision", "recall", availableMetrics.includes("f1_score") ? "f1_score" : "f1"] : availableMetrics;
  const otherMetrics = availableMetrics.filter(key => !primaryMetrics.includes(key));
  const metricColumns = showOtherMetrics ? [...primaryMetrics, ...otherMetrics] : primaryMetrics;
  const visibleRuns = projectRuns.slice(0, 5);

  return <div className="overview-activity reference-activity">
    <section className="overview-card">
      <h3 className="recent-experiments-heading"><FlaskConical />{uiText("Recent Experiments")}{projectKeys.length > 0 && <label className="recent-experiments-project">{uiText("Project")}<select aria-label={uiText("Recent experiments project")} value={activeProject} onChange={event => { setSelectedProject(event.target.value); setShowOtherMetrics(false); }}>
            {projectKeys.map(key => <option key={key} value={key}>{key === "unassigned" ? uiText("Unassigned") : projectNames[key] ?? resourceLabel(runs.find(row => projectKey(row) === key)?.experiment.name)}</option>)}
          </select>
        </label>}{otherMetrics.length > 0 && <button type="button" className="recent-metrics-toggle" aria-pressed={showOtherMetrics} onClick={() => setShowOtherMetrics(value => !value)}>{showOtherMetrics ? uiText("Primary metrics") : `Other metrics (${otherMetrics.length})`}</button>}<Link to="/app/experiments">{uiText("View All →")}</Link>
      </h3>
      <div className="recent-experiments-table-wrap"><table className="overview-table recent-experiments-table">
        <colgroup><col style={{ width: "18%" }} /><col style={{ width: "20%" }} /><col style={{ width: "12%" }} />
          {metricColumns.map(key => <col key={key} style={{ width: `${40 / Math.max(1, metricColumns.length)}%` }} />)}
          <col style={{ width: "10%" }} /></colgroup>
        <thead><tr><th>{uiText("Experiment")}</th><th>{uiText("Model (Run)")}</th><th>{uiText("Status")}</th>{metricColumns.map(key => <th key={key} className="run-metric-cell" title={uiText(`${key}${metricDirection(key) === "min" ? " · Lower is better" : metricDirection(key) === "max" ? " · Higher is better" : ""}`)}>
          {metricLabel(key)}{metricDirection(key) && <span className="metric-direction"> {metricDirection(key) === "min" ? "↓" : "↑"}</span>}
        </th>)}<th>{uiText("Started")}</th></tr></thead>
        <tbody>{visibleRuns.map(({ experiment, run }) => {
          const model = models.find(item => item.mlflow_run_id === run.run_id);
          const complete = run.status === "FINISHED";
          const metrics = runMetrics(run);
          return <tr key={run.run_id}>
            <td><Link to="/app/experiments">{resourceLabel(experiment.name)}</Link></td>
            <td>{resourceLabel(model?.name)} <small style={{ display: "block", color: "#647186" }}>{resourceLabel(run.run_name || "Training run")}</small></td>
            <td><span className={complete ? "health-pill" : "activity-status"}>{complete ? uiText("Completed") : uiText(run.status)}</span></td>
            {metricColumns.map(key => <td key={key} className="run-metric-cell" title={key in metrics ? `${metricLabel(key)}: ${metrics[key]}${key === "mse" && !("mse" in numericMetrics(run.metrics)) ? " · Derived from RMSE²" : ""}` : "Not recorded"}>
              {key in metrics ? formatMetric(metrics[key]) : "—"}
            </td>)}<td>{dateLabel(run.start_time, true)}</td>
          </tr>;
        })}</tbody>
      </table></div>
      {runs.length === 0 && <p className="activity-empty">{experimentsUnavailable || runsUnavailable ? uiText("Experiment runs unavailable") : uiText("No experiment runs recorded")}</p>}
    </section>
    <section className="overview-card">
      <h3><Award />{uiText("Recent Model Promotions")}<Link to="/app/models">{uiText("View All →")}</Link></h3>
      <div className="overflow-x-auto"><table className="overview-table">
        <thead><tr><th>{uiText("Model")}</th><th>{uiText("From → To")}</th><th>{uiText("Changed By")}</th><th>{uiText("When")}</th></tr></thead>
        <tbody>{promotions.map(item => {
          const changes = item.changes_json ?? item.details;
          return <tr key={item.id}>
            <td>{resourceLabel(item.resource_name)}</td>
            <td><span className="promotion-check" aria-hidden="true">✓</span>{typeof changes?.previous_stage === "string" ? changes.previous_stage : "—"} → {typeof changes?.target_stage === "string" ? changes.target_stage : "—"}</td>
            <td>{item.user_email ?? "—"}</td><td>{dateLabel(item.timestamp, true)}</td>
          </tr>;
        })}</tbody>
      </table></div>
      {promotions.length === 0 && <p className="activity-empty">{auditUnavailable ? uiText("Promotion history unavailable") : uiText("No promotions recorded")}</p>}
    </section>
    <div className="activity-resources">
    <section className="overview-card">
      <h3><Rocket />{uiText("Deployment History")}<select className="chart-period" aria-label={uiText("Deployment history period")} value={period} onChange={event => setPeriod(Number(event.target.value))}>
          <option value={30}>{uiText("Last 30 Days")}</option><option value={7}>{uiText("Last 7 Days")}</option><option value={90}>{uiText("Last 90 Days")}</option><option value={0}>{uiText("All Time")}</option>
        </select>
      </h3>
      {deploymentsUnavailable ? <p className="activity-empty">{uiText("Deployment history unavailable")}</p> : <>
        <div className="deployment-history-layout" onMouseLeave={() => setHistoryHover(null)}>
        <div className="h-[110px] min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={history} margin={{ left: -10, right: 5 }}>
              <CartesianGrid {...chartGridStyle} />
              <XAxis dataKey="date" minTickGap={12} {...chartAxisStyle} {...chartDateAxisStyle} />
              <YAxis allowDecimals={false} domain={[0, historyUpper]} ticks={historyTicks} interval={0} width={30} {...chartAxisStyle} />
              <Tooltip shared={false} content={() => null} cursor={false} isAnimationActive={false} />
              {series.filter(item => item.key !== "rolledBack" || !auditUnavailable).map(item =>
                <Bar key={item.key} dataKey={item.key} name={item.label} fill={item.color} maxBarSize={27} isAnimationActive={false}
                  onMouseEnter={(_data: unknown, index: number) => setHistoryHover({ index, key: item.key })}
                  onMouseLeave={() => setHistoryHover(null)} />
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <aside className="deployment-history-inspector" aria-live="polite">
          {historyHover !== null && history[historyHover.index] ? <>
            <span>{history[historyHover.index].date}</span>
            {series.filter(item => item.key === historyHover.key).map(item => <span key={item.key} className="deployment-history-reading"><i style={{ background: item.color }} />{uiText(item.label)}<strong>{history[historyHover.index][item.key]}</strong></span>)}
          </> : <span>{uiText("Hover over a bar to view its value.")}</span>}
        </aside>
        </div>
        <div className="chart-legend activity-legend">
          {series.map(item => <span key={item.key}><i style={{ background: item.color }} />
            {uiText(item.label)} ({item.key === "rolledBack" && auditUnavailable ? "—" : history.reduce((sum, bucket) => sum + bucket[item.key], 0)})
          </span>)}
        </div>
      </>}
    </section>
      {infrastructure}
    </div>
  </div>;
}
