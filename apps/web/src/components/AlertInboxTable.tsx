import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Box, ChevronLeft, ChevronRight, Database, EllipsisVertical, Info, Layers, RefreshCw, Rocket, X } from "lucide-react";
import { acknowledgeAlert, fetchAlertFeed, resolveAlert, type AlertFeedFilters } from "../api/client";
import type { Alert } from "../api/types";
import { useAuth } from "../context/AuthContext";
import { useFormatters } from "../context/AccountSettings";
import { uiText, useUiLanguage } from "../i18n";
import { predictionError } from "../utils/prediction";
import "./AlertInboxTable.css";

const statuses = { OPEN: "Open", ACKNOWLEDGED: "In Progress", RESOLVED: "Resolved" };
const severities = { INFO: "Info", WARNING: "Warning", HIGH: "High", CRITICAL: "Critical" };
const sourceOf = (alert: Alert) => alert.deployment_id || /DEPLOYMENT|LATENCY/i.test(alert.event_type) ? "Deployment"
  : /DATASET|QUALITY|FRESHNESS|SCHEMA/i.test(alert.event_type) ? "Dataset" : alert.model_name || /DRIFT/i.test(alert.event_type) ? "Model" : "Service";
function Pill({ value, severity = false }: { value: string; severity?: boolean }) {
  return <span className={`alerts-pill alerts-pill-${value === "RESOLVED" || value === "INFO" ? "good" : value === "OPEN" || value === "HIGH" || value === "CRITICAL" ? "danger" : "warning"}`}>
    {severity ? <span aria-hidden="true" className="alerts-severity-mark">!</span> : <i aria-hidden="true" />}
    {uiText(severity ? severities[value as keyof typeof severities] : statuses[value as keyof typeof statuses])}
  </span>;
}

export function AlertInboxTable({ filters, projectNames, onChanged }: { filters: AlertFeedFilters; projectNames: Map<string, string>; onChanged: () => void }) {
  useUiLanguage();
  const { user, hasPermission } = useAuth();
  const client = useQueryClient();
  const format = useFormatters();
  const canAct = hasPermission("alert:acknowledge");
  const [full, setFull] = useState(false);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [search, setSearch] = useState(filters.search);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<Alert>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { const timer = window.setTimeout(() => setSearch(filters.search), 250); return () => window.clearTimeout(timer); }, [filters.search]);
  useEffect(() => { setPage(1); }, [search, filters.project_id, filters.source, filters.severity, filters.days, full, size]);
  useEffect(() => { setSelected(new Set()); }, [page, search, filters.project_id, filters.source, filters.severity, filters.days, full, size]);
  const feed = useQuery({ queryKey: ["alert-pages", user?.id, { ...filters, search }, full, page, size],
    queryFn: () => fetchAlertFeed({ ...filters, search, page: full ? page : 1, page_size: full ? size : 5 }) });
  const rows = feed.data?.items ?? [];
  const total = feed.data?.total ?? 0;
  const current = feed.data?.page ?? page;
  const pages = Math.max(1, Math.ceil(total / size));
  const checkedRows = rows.filter(row => selected.has(row.id));
  const allChecked = rows.length > 0 && checkedRows.length === rows.length;
  const suffix = detail?.model_name ? [`: ${detail.model_name}`, `:${detail.model_name}`].find(value => detail.title.endsWith(value)) : undefined;
  const detailTitle = suffix ? detail!.title.slice(0, -suffix.length) : detail?.title;
  const cause = detail?.details_json?.root_cause ?? detail?.details_json?.cause;
  const evidence = detail?.details_json ?? {};
  const alertType = detail?.event_type.replace(/^RULE_/, "").toLowerCase().replace(/_/g, " ");
  const measurement = (value: number) => ["RULE_DRIFT_SHARE", "RULE_ERROR_RATE"].includes(detail?.event_type ?? "") ? `${format.number(value * 100)} %`
    : detail?.event_type === "RULE_LATENCY_P95_MS" ? `${format.number(value)} ms` : format.number(value);
  async function refresh() {
    await feed.refetch();
    await client.invalidateQueries({ queryKey: ["alert-inbox"] });
    onChanged();
  }
  async function act(alert: Alert, action: "acknowledge" | "resolve") {
    setBusy(true); setError("");
    try {
      const updated = await (action === "acknowledge" ? acknowledgeAlert(alert.id) : resolveAlert(alert.id));
      setDetail(previous => previous?.id === updated.id ? updated : previous);
      await refresh();
    } catch (reason) { setError(predictionError(reason)); } finally { setBusy(false); }
  }
  async function acknowledgeSelected() {
    setBusy(true); setError("");
    try {
      const targets = checkedRows.filter(row => row.status === "OPEN");
      const results = await Promise.allSettled(targets.map(row => acknowledgeAlert(row.id)));
      const failed = targets.filter((_, index) => results[index].status === "rejected");
      setSelected(new Set(failed.map(row => row.id)));
      if (failed.length) setError(`${failed.length} ${uiText("alerts could not be acknowledged.")}`);
      await refresh();
    } finally { setBusy(false); }
  }
  return <section className="overview-card alerts-panel">
    <h2>{uiText("Recent Alerts")}<Info size={14} aria-hidden="true" />
      <button className="alerts-refresh" type="button" aria-label={uiText("Refresh alerts")} disabled={feed.isFetching || busy} onClick={() => void refresh()}><RefreshCw size={14} /></button>
      {(total > 5 || full) && <button type="button" onClick={() => setFull(value => !value)}>{uiText(full ? "Show Less" : "View All Alerts")}<ChevronRight size={14} /></button>}
    </h2>
    {(error || feed.isError) && <p className="alerts-notice alerts-notice-error" role="alert">{error || predictionError(feed.error)}</p>}
    {checkedRows.length > 0 && <div className="alerts-selection"><span>{checkedRows.length} {uiText("selected")}</span>
      {canAct && checkedRows.some(row => row.status === "OPEN") && <button className="secondary-action" type="button" disabled={busy} onClick={() => void acknowledgeSelected()}>{uiText("Acknowledge Selected")}</button>}
      <button type="button" className="secondary-action" onClick={() => setSelected(new Set())}>{uiText("Clear Selection")}</button></div>}
    <div className="alerts-scroll"><table className="overview-table alerts-table alerts-recent-table" aria-busy={feed.isFetching}>
      <thead><tr><th><input type="checkbox" aria-label={uiText("Select all visible alerts")} checked={allChecked} disabled={!rows.length || busy} ref={node => { if (node) node.indeterminate = checkedRows.length > 0 && !allChecked; }} onChange={event => setSelected(event.target.checked ? new Set(rows.map(row => row.id)) : new Set())} /></th>
        {["Alert", "Source", "Project", "Severity", "Status", "Triggered At", "Action"].map(label => <th scope="col" key={label}>{uiText(label)}</th>)}</tr></thead>
      <tbody>{rows.map(alert => <tr key={alert.id} data-selected={selected.has(alert.id)}>
        <td><input type="checkbox" aria-label={`${uiText("Select")} ${alert.title}`} checked={selected.has(alert.id)} disabled={busy} onChange={event => setSelected(previous => { const next = new Set(previous); event.target.checked ? next.add(alert.id) : next.delete(alert.id); return next; })} /></td>
        <td><span className={`alerts-inline alerts-level-${alert.severity === "INFO" ? "good" : alert.severity === "WARNING" ? "warning" : "danger"}`}>{alert.severity === "INFO" ? <Info size={17} aria-hidden="true" /> : <AlertTriangle size={17} className={alert.severity === "WARNING" ? "alerts-warning-icon" : undefined} aria-hidden="true" />}<strong>{alert.title}</strong></span></td>
        <td><span className="alerts-inline">{sourceOf(alert) === "Deployment" ? <Rocket size={15} aria-hidden="true" /> : sourceOf(alert) === "Model" ? <Box size={15} aria-hidden="true" /> : sourceOf(alert) === "Dataset" ? <Database size={15} aria-hidden="true" /> : <Layers size={15} aria-hidden="true" />}{uiText(sourceOf(alert))}</span></td><td>{alert.project_id ? projectNames.get(alert.project_id) ?? alert.project_id : "—"}</td>
        <td><Pill value={alert.severity} severity /></td><td><Pill value={alert.status} /></td><td><time dateTime={alert.created_at}>{format.dateTime(alert.created_at)}</time></td>
        <td><div className="alerts-actions"><button className="alerts-row-action" type="button" onClick={() => setDetail(alert)}>{uiText(alert.status === "RESOLVED" ? "View Details" : "Investigate")}<ArrowRight size={13} /></button>
          <details className="alerts-row-menu"><summary aria-label={`${uiText("More actions")} · ${alert.title}`}><EllipsisVertical size={16} aria-hidden="true" /></summary><div><button type="button" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); setDetail(alert); }}>{uiText("View Details")}</button>{canAct && alert.status === "OPEN" && <button type="button" disabled={busy} onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); void act(alert, "acknowledge"); }}>{uiText("Acknowledge")}</button>}</div></details>
        </div></td>
      </tr>)}{!rows.length && <tr><td colSpan={8} className="alerts-empty">{uiText(feed.isPending ? "Loading alerts…" : "No alerts match these filters.")}</td></tr>}</tbody>
    </table></div>
    {full && <footer className="alert-pagination"><label>{uiText("Rows per page")}<select value={size} onChange={event => setSize(Number(event.target.value))}>{[10, 25, 50].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <span>{total ? (current - 1) * size + 1 : 0}–{Math.min(current * size, total)} {uiText("of")} {total}</span>
      <nav aria-label={uiText("Alert pagination")}><button type="button" aria-label={uiText("Previous page")} disabled={current <= 1 || feed.isFetching} onClick={() => setPage(current - 1)}><ChevronLeft size={15} /></button>
        {[...new Set([1, current - 1, current, current + 1, pages].filter(value => value >= 1 && value <= pages))].sort((a, b) => a - b).map((value, index, values) => <span key={value}>{index > 0 && value - values[index - 1] > 1 && <span>…</span>}<button type="button" aria-current={current === value ? "page" : undefined} disabled={feed.isFetching} onClick={() => setPage(value)}>{value}</button></span>)}
        <button type="button" aria-label={uiText("Next page")} disabled={current >= pages || feed.isFetching} onClick={() => setPage(current + 1)}><ChevronRight size={15} /></button></nav>
    </footer>}
    {detail && <div className="alerts-overlay"><section className="overview-card alerts-detail" role="dialog" aria-modal="true" aria-labelledby="alert-detail-title" onKeyDown={event => { if (event.key === "Escape" && !busy) setDetail(undefined); }}>
      <header><h2 id="alert-detail-title">{uiText(detailTitle)}</h2><button type="button" autoFocus disabled={busy} onClick={() => setDetail(undefined)} aria-label={uiText("Close alert details")}><X size={18} /></button></header>
      <div className="alerts-inline"><Pill value={detail.severity} severity /><Pill value={detail.status} /></div>
      <section className="alert-detail-message"><h3>{uiText("Alert summary")}</h3><p className="alert-detail-summary">{detail.message}</p>
        {/DRIFT/i.test(detail.event_type) && <p className="alert-detail-explanation">{uiText("Input data differs from the reference used for drift detection.")}</p>}
      </section>
      <dl className="alert-detail-info">
        <div><dt>{uiText("Alert type")}</dt><dd>{uiText(alertType)}</dd></div>
        {detail.model_name && <div><dt>{uiText("Model")}</dt><dd>{detail.model_name}</dd></div>}
        <div><dt>{uiText("Root cause")}</dt><dd>{typeof cause === "string" && cause.trim() ? cause : uiText("Not recorded")}</dd></div>
        {typeof evidence.observed === "number" && Number.isFinite(evidence.observed) && <div><dt>{uiText("Measured value")}</dt><dd>{measurement(evidence.observed)}</dd></div>}
        {typeof evidence.threshold === "number" && Number.isFinite(evidence.threshold) && <div><dt>{uiText("Alert threshold")}</dt><dd>{measurement(evidence.threshold)}</dd></div>}
        {Array.isArray(evidence.drifted_features) && <div><dt>{uiText("Drifted features")}</dt><dd>{evidence.drifted_features.length}</dd></div>}
        {detail.acknowledged_by && <div><dt>{uiText("Acknowledged by")}</dt><dd>{detail.acknowledged_by}</dd></div>}
      </dl>
      <dl className="alert-detail-info alert-detail-dates">
        {typeof evidence.start === "string" && typeof evidence.end === "string" && <div><dt>{uiText("Analysis period")}</dt><dd>{format.dateTime(evidence.start)} — {format.dateTime(evidence.end)}</dd></div>}
        <div><dt>{uiText("Triggered At")}</dt><dd><time dateTime={detail.created_at}>{format.dateTime(detail.created_at)}</time></dd></div>
        {detail.updated_at && <div><dt>{uiText("Last updated")}</dt><dd><time dateTime={detail.updated_at}>{format.dateTime(detail.updated_at)}</time></dd></div>}
        {detail.resolved_at && <div><dt>{uiText("Resolved at")}</dt><dd><time dateTime={detail.resolved_at}>{format.dateTime(detail.resolved_at)}</time></dd></div>}
      </dl>
      {detail.deployment_id && <details className="alert-detail-technical"><summary>{uiText("Technical details")}</summary><dl className="alert-detail-info"><div><dt>{uiText("Deployment ID")}</dt><dd><code>{detail.deployment_id}</code></dd></div></dl></details>}
      {error && <p role="alert">{error}</p>}
      {canAct && detail.status !== "RESOLVED" && <footer>{detail.status === "OPEN" && <button type="button" className="secondary-action" disabled={busy} onClick={() => void act(detail, "acknowledge")}>{uiText("Acknowledge")}</button>}
        <button type="button" className="primary-action" disabled={busy} onClick={() => void act(detail, "resolve")}>{uiText("Resolve")}</button></footer>}
    </section></div>}
  </section>;
}
