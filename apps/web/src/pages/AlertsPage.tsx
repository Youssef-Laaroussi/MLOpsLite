import { chartAxisStyle, chartDateAxisStyle, chartGridStyle } from "../components/charts/axisStyle";
import { AlertInboxTable } from "../components/AlertInboxTable";
import { uiText, useUiLanguage } from "../i18n";
import { AlertRuleDialog } from "../components/AlertRuleDialog";
import { ChartTooltip as Tooltip } from "../components/charts/ChartTooltip";
import { resourceLabel } from "../utils/resourceNames";
import { ResourceName } from "../components/ResourceName";
import { useActionFeedback } from "../components/ActionFeedback";
import React, { useEffect, useId, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, XAxis, YAxis } from "recharts";
import {
  AlertCircle, AlertTriangle, ArrowRight, ArrowDown, ArrowUp, BadgeCheck, Bell, Box, Boxes, CalendarDays, CheckCircle2,
  ChevronRight, Database, EllipsisVertical, FolderGit2, Hash, Info, Layers, Mail, Play, Plus, RefreshCw,
  Rocket, Search, Settings, ShieldAlert, Slack, Trash2, Webhook, X,
} from "lucide-react";
import {
  Alert,
  AlertRule,
  NotificationChannel,
  Project,
  AlertSeverity,
} from "../api/types";
import {
  fetchAlerts,
  fetchProjects,
  fetchAlertRules,
  toggleAlertRule,
  deleteAlertRule,
  evaluateAlertRules,
  fetchNotificationChannels,
  createNotificationChannel,
  deleteNotificationChannel,
  testNotificationChannel,
} from "../api/client";

import "./AlertsPage.css";

const severities = {
  CRITICAL: {label: "Critical", color: "#e52d27", tone: "danger", Icon: AlertTriangle},
  HIGH: {label: "High", color: "#ae2988", tone: "danger", Icon: AlertTriangle},
  WARNING: {label: "Warning", color: "#f59e0b", tone: "warning", Icon: AlertTriangle},
  INFO: {label: "Info", color: "#15ae35", tone: "good", Icon: Info},
} as const;
const statuses = {
  OPEN: {label: "Open", tone: "danger"},
  ACKNOWLEDGED: {label: "In Progress", tone: "info"},
  RESOLVED: {label: "Resolved", tone: "good"},
} as const;
const sources = {
  Model: {Icon: Box, color: "#13ad34"},
  Deployment: {Icon: Rocket, color: "#90d992"},
  Dataset: {Icon: Database, color: "#ffc14e"},
  Service: {Icon: Layers, color: "#b9c0cb"},
} as const;
type AlertSource = keyof typeof sources;

function alertSource(alert: Alert): AlertSource {
  const event = alert.event_type.toUpperCase();
  if (alert.deployment_id || /DEPLOYMENT|LATENCY/.test(event)) return "Deployment";
  if (/DATASET|QUALITY|FRESHNESS|SCHEMA/.test(event)) return "Dataset";
  if (alert.model_name || event.includes("DRIFT")) return "Model";
  return "Service";
}

function AlertsPanel({title, action, children}: {title: string; action?: React.ReactNode; children: React.ReactNode}) {
  useUiLanguage();
  return <section className="overview-card alerts-panel">
    <h2>{uiText(title)}<Info size={14} aria-hidden="true" />{action}</h2>
    {children}
  </section>;
}

function AlertPill({label, tone, severity = false}: {label: string; tone: string; severity?: boolean}) {
  useUiLanguage();
  return <span className={`alerts-pill alerts-pill-${tone}`}>
    {severity ? <span aria-hidden="true" className="alerts-severity-mark">!</span> : <i aria-hidden="true" />}{uiText(label)}
  </span>;
}

function AlertBreakdown({title, rows, percentageWithLabel = false}: {
  title: string; rows: {label: string; count: number; color: string}[]; percentageWithLabel?: boolean;
}) {
  useUiLanguage();
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  let offset = 0;
  const slices = rows.filter(row => row.count).map(row => {
    const start = offset;
    offset += row.count / total * 100;
    return `${row.color} ${start}% ${offset}%`;
  });
  return <AlertsPanel title={uiText(title)}>
    <div className="alerts-breakdown">
      <div className="alerts-ring" style={{backgroundImage: total ? `conic-gradient(${slices.join(", ")})` : undefined}}>
        <span><strong>{total}</strong>{uiText("Alerts")}</span>
      </div>
      <dl>{rows.map(row => {
        const percentage = total > 0 ? ` (${(row.count / total * 100).toFixed(percentageWithLabel ? 0 : 1)}%)` : "";
        return <div key={row.label}>
          <dt><i style={{backgroundColor: row.color}} aria-hidden="true" />{uiText(row.label)}{percentageWithLabel ? percentage : ""}</dt>
          <dd>{row.count}{percentageWithLabel ? "" : percentage}</dd>
        </div>;
      })}</dl>
    </div>
  </AlertsPanel>;
}

function AlertTrend({values}: {values: number[]}) {
  useUiLanguage();
  const max = Math.max(1, ...values);
  const points = values.map((value, index) => `${index * 70 / (values.length - 1)},${20 - value * 17 / max}`).join(" ");
  return <svg className="alerts-sparkline" viewBox="0 0 70 23" aria-hidden="true">
    <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.6" />
  </svg>;
}

function localDay(date: Date) {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
}

export const AlertsPage: React.FC = () => {
  useUiLanguage();
  const { confirmAction, showSuccess } = useActionFeedback();
  const barGradient = useId();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [channels, setChannels] = useState<NotificationChannel[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);

  const [loading, setLoading] = useState(true);
  const [alertsLoaded, setAlertsLoaded] = useState(false);
  const [channelsLoaded, setChannelsLoaded] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [project, setProject] = useState("");
  const [source, setSource] = useState("");
  const [severity, setSeverity] = useState("");
  const [days, setDays] = useState(7);
  const [showAllRules, setShowAllRules] = useState(false);
  const [showChannels, setShowChannels] = useState(false);
  const [channelTesting, setChannelTesting] = useState<string | null>(null);
  const [channelTestResult, setChannelTestResult] = useState<{ id: string; ok: boolean; msg: string } | null>(null);

  // Modal: New Rule
  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);
  // Modal: New Channel
  const [isChannelModalOpen, setIsChannelModalOpen] = useState(false);
  const [newChanName, setNewChanName] = useState("");
  const [newChanKind, setNewChanKind] = useState<"SLACK" | "DISCORD" | "WEBHOOK">("SLACK");
  const [newChanUrl, setNewChanUrl] = useState("");

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [alertsResult, rulesResult, channelsResult, projectsResult] = await Promise.allSettled([
        fetchAlerts({limit: 200}),
        fetchAlertRules(),
        fetchNotificationChannels(),
        fetchProjects(),
      ]);
      if (alertsResult.status === "fulfilled") {
        setAlerts(alertsResult.value);
        setAlertsLoaded(true);
      }
      if (rulesResult.status === "fulfilled") setRules(rulesResult.value);
      if (channelsResult.status === "fulfilled") {
        setChannels(channelsResult.value);
        setChannelsLoaded(true);
      }
      if (projectsResult.status === "fulfilled") setProjects(projectsResult.value);
      const failures = [[alertsResult, "alerts"], [rulesResult, "rules"], [channelsResult, "channels"], [projectsResult, "projects"]] as const;
      const unavailable = failures.flatMap(([result, label]) => result.status === "rejected" ? [label] : []);
      if (unavailable.length) setError(`Could not load ${unavailable.join(", ")}.`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleToggleRule = async (rule: AlertRule) => {
    try {
      const updated = await toggleAlertRule(rule.id, !rule.enabled);
      setRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
      showSuccess("Alert rule updated.");
    } catch (err: any) {
      setError(err?.response?.data?.detail || "Failed to update alert rule");
    }
  };

  const handleDeleteRule = async (id: string) => {
    if (!(await confirmAction("Delete alert rule?", "This rule will no longer be evaluated.", "Delete rule"))) return;
    try {
      await deleteAlertRule(id);
      showSuccess("Alert rule deleted.");
      setRules((prev) => prev.filter((r) => r.id !== id));
    } catch (err: any) {
      setError(err?.response?.data?.detail || "Failed to delete alert rule");
    }
  };

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChanName.trim() || !newChanUrl.trim()) return;
    try {
      const created = await createNotificationChannel({
        name: newChanName.trim(),
        kind: newChanKind,
        url: newChanUrl.trim(),
      });
      setChannels((prev) => [created, ...prev]);
      showSuccess("Notification channel created.");
      setNewChanName("");
      setNewChanUrl("");
      setIsChannelModalOpen(false);
    } catch (err: any) {
      setError(err?.response?.data?.detail || "Failed to create notification channel");
    }
  };

  const handleDeleteChannel = async (id: string) => {
    if (!(await confirmAction("Remove notification channel?", "Alerts will no longer be sent through this channel.", "Remove channel"))) return;
    try {
      await deleteNotificationChannel(id);
      showSuccess("Notification channel removed.");
      setChannels((prev) => prev.filter((c) => c.id !== id));
    } catch (err: any) {
      setError(err?.response?.data?.detail || "Failed to delete notification channel");
    }
  };

  const handleTestChannel = async (channel: NotificationChannel) => {
    setChannelTesting(channel.id);
    setChannelTestResult(null);
    try {
      const res = await testNotificationChannel(channel.id);
      setChannelTestResult({
        id: channel.id,
        ok: res.delivered,
        msg: res.delivered
          ? "Test delivered successfully ✓"
          : (res.error || "Dispatch failed (destination unreachable or rejected)"),
      });
      // reload channel to reflect last_test status
      const updatedChannels = await fetchNotificationChannels();
      setChannels(updatedChannels);
    } catch (err: any) {
      setChannelTestResult({
        id: channel.id,
        ok: false,
        msg: err?.response?.data?.detail || "Webhook test request failed",
      });
    } finally {
      setChannelTesting(null);
    }
  };

  const handleEvaluateRules = async () => {
    setEvaluating(true);
    setEvalResult(null);
    try {
      const res = await evaluateAlertRules();
      setEvalResult(`Evaluated ${res.evaluated} rule(s) — ${res.triggered.length} alert(s) triggered.`);
      setAlerts(await fetchAlerts({limit: 200}));
      setAlertsLoaded(true);
    } catch (err: any) {
      setError(err?.response?.data?.detail || "Rule evaluation failed");
    } finally {
      setEvaluating(false);
    }
  };

  const projectNames = new Map(projects.map(item => [item.id, item.name]));
  const projectOptions = [...new Set([...projectNames.keys(), ...alerts.flatMap(alert => alert.project_id ? [alert.project_id] : [])])];
  const query = search.trim().toLowerCase();
  const matching = alerts.filter(alert =>
    (!project || alert.project_id === project) &&
    (!source || alertSource(alert) === source) &&
    (!severity || alert.severity === severity) &&
    (!query || [alert.title, alert.message, alert.model_name, alert.deployment_id, projectNames.get(alert.project_id ?? "")]
      .some(value => value?.toLowerCase().includes(query))));
  const today = new Date();
  const timeline = Array.from({length: days * 2}, (_, index) => {
    const date = new Date(today);
    date.setDate(date.getDate() - days * 2 + index + 1);
    const key = localDay(date);
    return {
      key, date: date.toLocaleDateString("en-US", {month: "short", day: "numeric"}),
      CRITICAL: 0, HIGH: 0, WARNING: 0, INFO: 0, resolved: 0,
    };
  });
  const byDay = new Map(timeline.map(day => [day.key, day]));
  for (const alert of matching) {
    const triggered = byDay.get(localDay(new Date(alert.created_at)));
    if (triggered) triggered[alert.severity] += 1;
    const resolved = alert.resolved_at && byDay.get(localDay(new Date(alert.resolved_at)));
    if (resolved) resolved.resolved += 1;
  }
  const period = timeline.slice(days);
  const filteredAlerts = matching.filter(alert => {
    const timestamp = Date.parse(alert.created_at);
    return timestamp >= period[0].key && timestamp <= today.getTime();
  })
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const severityRows = (Object.keys(severities) as AlertSeverity[]).filter(level => level !== "HIGH" || filteredAlerts.some(alert => alert.severity === level));
  const selectedPeriod = new Intl.DateTimeFormat("en-US", {dateStyle: "medium", timeStyle: "short"});
  const cards = [
    {title: "Total Alerts", Icon: Bell, color: "#008713", value: (day: typeof period[number]) => day.CRITICAL + day.HIGH + day.WARNING + day.INFO},
    {title: "Critical", Icon: AlertTriangle, color: "#d32925", value: (day: typeof period[number]) => day.CRITICAL},
    {title: "Warning", Icon: AlertTriangle, color: "#b76502", value: (day: typeof period[number]) => day.WARNING},
    {title: "Info", Icon: Info, color: "#008713", value: (day: typeof period[number]) => day.INFO},
    {title: "Resolved", Icon: CheckCircle2, color: "#008713", value: (day: typeof period[number]) => day.resolved},
  ];
  const integrations = [
    {kind: "SLACK", label: "Slack", Icon: Slack},
    {kind: "EMAIL", label: "Email", Icon: Mail},
    {kind: "WEBHOOK", label: "Webhook", Icon: Webhook},
    ...(channels.some(channel => channel.kind === "DISCORD") ? [{kind: "DISCORD", label: "Discord", Icon: Hash}] : []),
  ];
  const formatCondition = (rule: AlertRule) => {
    const condition = rule.metric === "drift_share" ? `Drift share ${rule.operator} ${Number((rule.threshold * 100).toFixed(2))}%`
      : rule.metric === "error_rate" ? `Error rate ${rule.operator} ${Number((rule.threshold * 100).toFixed(2))}%`
      : rule.metric === "latency_p95_ms" ? `p95 ${rule.operator} ${rule.threshold} ms`
      : `Failed deployments ${rule.operator} ${rule.threshold}`;
    return rule.window_seconds ? `${condition} · ${rule.window_seconds / 60} min` : condition;
  };

  return (
    <div className="alerts-dashboard">
      <header className="overview-hero alerts-hero">
        <div><h1>{uiText("Alerts")}</h1><p>{uiText("Detect, track, and respond to issues across your models, deployments, and data pipelines.")}</p></div>
        <div className="alerts-lifecycle" aria-hidden="true">
          {([[Boxes, "Detect"], [ShieldAlert, "Alert"], [Settings, "Investigate"], [BadgeCheck, "Resolve"]] as const).map(([Icon, label], index) => (
            <div key={label}><span><Icon size={38} strokeWidth={1.55} /></span><strong>{uiText(label)}</strong>
              {index < 3 && <ArrowRight className="alerts-stage-arrow" size={22} />}
            </div>
          ))}
        </div>
      </header>

      <div className="alerts-toolbar workspace-toolbar" role="group" aria-label={uiText("Alert filters")}>
        <label><Search size={15} /><input aria-label={uiText("Search alerts")} placeholder={uiText("Search alerts (e.g., drift, latency, error)…")} value={search} onChange={event => setSearch(event.target.value)} /></label>
        <label><FolderGit2 size={15} /><select aria-label={uiText("Project")} value={project} onChange={event => setProject(event.target.value)}>
          <option value="">{uiText("All Projects")}</option>{projectOptions.map(id => <option key={id} value={id}>{projectNames.get(id) ?? id}</option>)}
        </select></label>
        <label><Layers size={15} /><select aria-label={uiText("Source")} value={source} onChange={event => setSource(event.target.value)}>
          <option value="">{uiText("All Sources")}</option>{Object.keys(sources).map(name => <option key={name} value={name}>{resourceLabel(name)}</option>)}
        </select></label>
        <label><AlertTriangle size={15} /><select aria-label={uiText("Severity")} value={severity} onChange={event => setSeverity(event.target.value)}>
          <option value="">{uiText("All Severities")}</option>{Object.entries(severities).map(([key, level]) => <option key={key} value={key}>{uiText(level.label)}</option>)}
        </select></label>
        <label><CalendarDays size={15} /><select aria-label={uiText("Time range")} value={days} onChange={event => setDays(Number(event.target.value))}>
          {[7, 14, 30, 90].map(value => <option key={value} value={value}>{uiText("Last ")}{value}{uiText(" days")}</option>)}
        </select></label>
        <button className="primary-action" id="alerts-new-rule" onClick={() => setIsRuleModalOpen(true)}><Plus size={16} />{uiText("New Alert Rule")}</button>
      </div>

      {error && <div className="alerts-notice alerts-notice-error" role="alert"><AlertCircle size={15} />{error}<button onClick={() => setError(null)}>{uiText("Dismiss")}</button></div>}
      {evalResult && <div className="alerts-notice" role="status"><CheckCircle2 size={15} />{evalResult}<button onClick={() => setEvalResult(null)}>{uiText("Dismiss")}</button></div>}

      <div className="overview-kpis alerts-kpis">
        {cards.map(({title, Icon, color, value}) => {
          const values = period.map(value);
          const total = values.reduce((sum, count) => sum + count, 0);
          const previous = timeline.slice(0, days).reduce((sum, day) => sum + value(day), 0);
          const change = previous && alerts.length < 200 ? Math.round((total - previous) / previous * 100) : null;
          return <div className="overview-card alerts-kpi" key={title} style={{color}}>
            <Icon size={24} className={title === "Warning" ? "alerts-warning-icon" : undefined} aria-hidden="true" />
            <div><strong>{uiText(title)}</strong><b>{alertsLoaded ? total : "—"}
              {change !== null && <small className={change > 0 ? "alerts-delta-up" : undefined} title={uiText("Change from the previous period")}>
                {change > 0 ? <ArrowUp size={11} aria-hidden="true" /> : change < 0 ? <ArrowDown size={11} aria-hidden="true" /> : null}
                {change > 0 ? "+" : ""}{change}%
              </small>}</b></div>
            {total > 0 && <AlertTrend values={values} />}
          </div>;
        })}
      </div>

      <div className="alerts-charts">
        <AlertsPanel title={uiText("Alerts Over Time")}>
          <div className="alerts-chart-key">{severityRows.map(level => <span key={level}><i style={{backgroundColor: severities[level].color}} />{uiText(severities[level].label)}</span>)}</div>
          {alertsLoaded ? <div className="alerts-bar-chart"><ResponsiveContainer width="100%" height="100%">
            <BarChart data={period} margin={{top: 4, left: 0, right: 8, bottom: 0}}>
              <defs>{severityRows.map(level => <linearGradient key={level} id={`${barGradient}-${level}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={severities[level].color} stopOpacity={0.72} />
                <stop offset="100%" stopColor={severities[level].color} />
              </linearGradient>)}</defs>
              <CartesianGrid {...chartGridStyle} />
              <XAxis dataKey="date" minTickGap={6} {...chartAxisStyle} {...chartDateAxisStyle} />
              <YAxis width={30} allowDecimals={false} {...chartAxisStyle} />
              <Tooltip cursor={{fill: "#f0f7f1"}} />
              {severityRows.map(level => <Bar key={level} dataKey={level} name={severities[level].label}
                stackId="alerts" fill={`url(#${barGradient}-${level})`} maxBarSize={43} isAnimationActive={false} />)}
            </BarChart>
          </ResponsiveContainer></div> : <p className="alerts-chart-empty">{loading ? uiText("Loading alerts…") : uiText("Alert history unavailable.")}</p>}
        </AlertsPanel>
        {alertsLoaded ? <AlertBreakdown title={uiText("Alerts by Source")} percentageWithLabel rows={(Object.keys(sources) as AlertSource[]).map(label => ({
          label: `${label}s`, color: sources[label].color, count: filteredAlerts.filter(alert => alertSource(alert) === label).length,
        }))} /> : <AlertsPanel title={uiText("Alerts by Source")}><p className="alerts-chart-empty">{loading ? uiText("Loading alerts…") : uiText("Alert history unavailable.")}</p></AlertsPanel>}
        {alertsLoaded ? <AlertBreakdown title={uiText("Alerts by Severity")} rows={severityRows.map(level => ({
          label: severities[level].label, color: severities[level].color, count: filteredAlerts.filter(alert => alert.severity === level).length,
        }))} /> : <AlertsPanel title={uiText("Alerts by Severity")}><p className="alerts-chart-empty">{loading ? uiText("Loading alerts…") : uiText("Alert history unavailable.")}</p></AlertsPanel>}
      </div>

      <AlertInboxTable filters={{ search, project_id: project, source, severity, days }} projectNames={projectNames} onChanged={() => { void loadData(); }} />

      <div className="alerts-bottom">
        <AlertsPanel title={uiText(`Alert Rules (${rules.length})`)} action={rules.length > 0 &&
          <button type="button" onClick={() => setShowAllRules(expanded => !expanded)} aria-expanded={showAllRules} aria-controls="alerts-rules-table">
            {showAllRules ? uiText("Show Less") : uiText("View All Rules")}<ChevronRight size={14} aria-hidden="true" />
          </button>}>
          <div className="alerts-scroll" id="alerts-rules-table"><table className="overview-table alerts-table alerts-rules-table">
            <thead><tr>{["Rule Name", "Source", "Condition", "Severity", "Status"].map(title => <th scope="col" key={title}>{uiText(title)}</th>)}</tr></thead>
            <tbody>{(showAllRules ? rules : rules.slice(0, 5)).map(rule => {
              const source = rule.metric === "drift_share" ? "Model" : "Deployment";
              const RuleIcon = sources[source].Icon;
              return <tr key={rule.id}>
                <td><strong><ResourceName name={rule.name} /></strong></td><td><span className="alerts-inline"><RuleIcon size={15} aria-hidden="true" />{source}</span></td>
                <td>{formatCondition(rule)}{rule.model_name && <small className="alerts-rule-target"><ResourceName name={rule.model_name} /></small>}</td>
                <td><AlertPill {...severities[rule.severity]} /></td>
                <td><div className="alerts-rule-actions">
                  <button type="button" role="switch" aria-checked={rule.enabled} aria-label={uiText(`Enable ${rule.name}`)} id={`rule-toggle-${rule.id}`} className="alerts-switch" onClick={() => handleToggleRule(rule)}><span /></button>
                  {showAllRules && <button type="button" className="alerts-icon-button" onClick={() => handleDeleteRule(rule.id)} aria-label={uiText(`Delete ${rule.name}`)}><Trash2 size={14} /></button>}
                </div></td>
              </tr>;
            })}{!rules.length && <tr><td colSpan={5} className="alerts-empty">{loading ? uiText("Loading rules…") : uiText("No alert rules configured.")}</td></tr>}</tbody>
          </table></div>
          {showAllRules && <div className="alerts-rule-tools">
            <button type="button" className="secondary-action" id="alerts-evaluate-rules" disabled={evaluating} onClick={handleEvaluateRules}>
              <Play size={13} aria-hidden="true" />{evaluating ? uiText("Evaluating…") : uiText("Evaluate Rules")}
            </button>
          </div>}
        </AlertsPanel>

        <AlertsPanel title={uiText("Notifications & Integrations")} action={<button type="button" onClick={() => setShowChannels(expanded => !expanded)} aria-expanded={showChannels} aria-controls="alerts-channel-settings">{uiText("Configure")}<ChevronRight size={14} aria-hidden="true" />
        </button>}>
          <div className="alerts-integrations">
            {integrations.map(({kind, label, Icon}) => {
              const matchingChannels = channels.filter(channel => channel.kind === kind);
              const enabled = matchingChannels.some(channel => channel.enabled);
              const status = enabled ? "Enabled" : kind === "EMAIL" ? "Unavailable"
                : !channelsLoaded ? (loading ? "Loading…" : "Unavailable") : matchingChannels.length ? "Disabled" : "Not configured";
              return <div className="alerts-integration" data-enabled={enabled} key={kind}>
                <Icon className={`alerts-integration-logo alerts-integration-${kind.toLowerCase()}`} size={34} strokeWidth={1.7} aria-hidden="true" />
                <span><strong>{uiText(label)}</strong><small>{uiText(status)}</small></span>
                {enabled && <span className="alerts-integration-check"><CheckCircle2 size={14} aria-hidden="true" /></span>}
              </div>;
            })}
          </div>
          <div className="alerts-notice alerts-integration-note">
            <Info size={23} aria-hidden="true" />
            <p><strong>{uiText("Get alerted when a monitoring rule triggers.")}</strong><br />{uiText("Set severity levels and choose where to send notifications.")}</p>
          </div>
          <div className="alerts-channels" id="alerts-channel-settings" hidden={!showChannels}>
            <button className="secondary-action" onClick={() => setIsChannelModalOpen(true)}><Plus size={14} />{uiText("Add Channel")}</button>
            {channels.map(channel => <div key={channel.id} className="alerts-channel">
              <strong><ResourceName name={channel.name} /></strong>
              <span>{channel.last_test_ok === true ? uiText("Passed last test") : channel.last_test_ok === false ? uiText("Last test failed") : ""}</span>
              <button className="secondary-action" disabled={channelTesting === channel.id} onClick={() => handleTestChannel(channel)}>{channelTesting === channel.id ? uiText("Testing…") : uiText("Send Test Event")}</button>
              <button className="alerts-icon-button" onClick={() => handleDeleteChannel(channel.id)} aria-label={uiText(`Delete ${channel.name}`)}><Trash2 size={15} /></button>
              <code>{channel.url}</code>
              {channelTestResult?.id === channel.id && <p role="status">{channelTestResult.msg}</p>}
            </div>)}
          </div>
        </AlertsPanel>
      </div>

      {isRuleModalOpen && <AlertRuleDialog
        channels={channels}
        onChannelCreated={channel => setChannels(previous => [channel, ...previous])}
        onChannelTested={() => { void fetchNotificationChannels().then(setChannels).catch(() => undefined); }}
        onCreated={rule => {
          setRules(previous => [rule, ...previous]);
          setIsRuleModalOpen(false);
          showSuccess("Alert rule created.");
        }}
        onClose={() => setIsRuleModalOpen(false)}
      />}

      {/* ── Modal: New Notification Channel ── */}
      {isChannelModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="creation-dialog bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">{uiText("New Notification Channel")}</h3>
                <p className="text-xs text-slate-500 mt-0.5">{uiText("Connect Slack, Discord, or generic incoming webhook URL")}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsChannelModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-lg p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddChannel} className="p-6 space-y-4 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{uiText("Channel Name")}</label>
                <input
                  type="text"
                  required
                  placeholder={uiText("e.g. Slack · #ml-production-alerts")}
                  value={newChanName}
                  onChange={(e) => setNewChanName(e.target.value)}
                  className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#3BB48C]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{uiText("Channel Kind")}</label>
                <select
                  value={newChanKind}
                  onChange={(e) => setNewChanKind(e.target.value as any)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#3BB48C] bg-white cursor-pointer"
                >
                  <option value="SLACK">{uiText("Slack Incoming Webhook")}</option>
                  <option value="DISCORD">{uiText("Discord Webhook")}</option>
                  <option value="WEBHOOK">{uiText("Generic HTTP Webhook")}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{uiText("Webhook URL")}</label>
                <input
                  type="url"
                  required
                  placeholder={uiText("https://hooks.slack.com/services/... or https://discord.com/api/webhooks/...")}
                  value={newChanUrl}
                  onChange={(e) => setNewChanUrl(e.target.value)}
                  className="w-full px-3.5 py-2 font-mono border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:border-[#3BB48C]"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsChannelModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
                >{uiText("Cancel")}</button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#3BB48C] hover:bg-[#329F7B] text-white text-xs font-bold shadow-xs hover:shadow-md transition cursor-pointer"
                >{uiText("Add Webhook")}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
