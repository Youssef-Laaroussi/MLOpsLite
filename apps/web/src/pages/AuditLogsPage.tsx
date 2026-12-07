import { uiText, useUiLanguage } from "../i18n";
import { useFormatters, useRefreshInterval } from "../context/AccountSettings";
import { DeploymentLogs } from "../components/DeploymentLogs";
import { countBy, MetricDistribution } from "../components/charts/MetricDistribution";
import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ShieldCheck,
  Search,
  Filter,
  RefreshCw,
  Clock,
  Activity,
  AlertTriangle,
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { fetchAuditLogs } from "../api/client";
import { useAuth } from "../context/AuthContext";
import "./AuditLogsPage.css";

export const AuditLogsPage: React.FC<{ scope?: "personal" | "instance" }> = ({ scope = "personal" }) => {
  useUiLanguage();
  const instance = scope === "instance";
  const format = useFormatters();
  const refreshInterval = useRefreshInterval();
  const { user } = useAuth();
  const { data: logs = [], isError: loadError, isFetching: loading, refetch: loadLogs } = useQuery({
    queryKey: [instance ? "instance-audit" : "personal-audit", user?.id],
    queryFn: () => fetchAuditLogs(100, scope),
    refetchInterval: refreshInterval,
    enabled: Boolean(user?.id),
  });
  const [searchTerm, setSearchTerm] = useState("");
  const [actionFilter, setActionFilter] = useState("ALL");
  const [rowsPerPage, setRowsPerPage] = useState(5);
  const [page, setPage] = useState(1);

  const filteredLogs = logs.filter((log) => {
    const matchesSearch =
      log.action.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (log.resource_name || log.resource_type).toLowerCase().includes(searchTerm.toLowerCase());

    const matchesAction =
      actionFilter === "ALL" || log.action.toLowerCase().includes(actionFilter.toLowerCase());

    return matchesSearch && matchesAction;
  });
  const pageCount = Math.max(1, Math.ceil(filteredLogs.length / rowsPerPage));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * rowsPerPage;
  const pageLogs = filteredLogs.slice(pageStart, pageStart + rowsPerPage);
  const firstPageNumber = Math.min(Math.max(currentPage - 2, 1), Math.max(pageCount - 4, 1));
  const pageNumbers = Array.from({ length: Math.min(5, pageCount) }, (_, index) => firstPageNumber + index);
  useEffect(() => { setPage(1); }, [searchTerm, actionFilter, rowsPerPage, user?.id, scope]);
  useEffect(() => { setPage(previous => Math.min(previous, pageCount)); }, [pageCount]);

  const getActionBadge = (action: string) => {
    const normalized = action.toLowerCase();
    if (normalized.includes("login") || normalized.includes("auth")) {
      return "audit-badge-green";
    }
    if (normalized.includes("promote") || normalized.includes("deploy")) {
      return "audit-badge-green";
    }
    if (normalized.includes("rollback") || normalized.includes("delete") || normalized.includes("revoke")) {
      return "audit-badge-danger";
    }
    return "audit-badge-neutral";
  };

  return (
    <div className="settings-activity">
      <header className="audit-banner">
        <span className="audit-banner-icon" aria-hidden="true"><ShieldCheck /></span>
        <div className="audit-banner-copy">
          <h2>{instance ? uiText("Instance Audit Logs") : uiText("Activity & Logs")}</h2>
          <p>
            {instance ? uiText("Administrative journal across this MLOpsLite installation") : uiText("Your recorded account, project, model, deployment, and dataset activity")}
          </p>
        </div>
        <button
          onClick={() => void loadLogs()}
          className="audit-refresh"
          disabled={loading}
        >
          <RefreshCw aria-hidden="true" className={loading ? "animate-spin" : undefined} />{uiText("Refresh Journal")}</button>
      </header>

      <div className="overview-card audit-controls workspace-toolbar" role="group" aria-label={uiText("Activity filters")}>
        <label className="audit-search">
          <Search aria-hidden="true" />
          <input
            type="text"
            aria-label={uiText("Search audit logs")}
            placeholder={uiText("Search your activity by action or resource...")}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </label>

        <label className="audit-filter">
          <Filter aria-hidden="true" />
          <select
            aria-label={uiText("Filter audit logs by action")}
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
          >
            <option value="ALL">{uiText("All Actions")}</option>
            <option value="login">{uiText("Authentication")}</option>
            <option value="promote">{uiText("Model Promotions")}</option>
            <option value="deploy">{uiText("Deployments")}</option>
            <option value="dataset">{uiText("Datasets")}</option>
          </select>
        </label>
      </div>

      <div className="audit-distribution">
        <MetricDistribution
          title={instance ? "Instance activity by resource" : "Your activity by resource"}
          description={instance ? "Matching events within the latest 100 installation entries" : "Matching events within your latest 100 recorded entries"}
          rows={countBy(filteredLogs, log => log.resource_type)}
          loading={loading}
          unavailable={Boolean(loadError)}
        />
      </div>

      <section className="overview-card audit-journal" aria-labelledby="audit-journal-title">
        <header className="audit-journal-heading">
          <h3 id="audit-journal-title"><Activity aria-hidden="true" />{instance ? uiText("Instance event journal") : uiText("Your event journal")}</h3>
          <span>{loading ? uiText("Loading…") : loadError ? uiText("Unavailable") : `${filteredLogs.length} of ${logs.length} recent events`}</span>
        </header>
        <div className="audit-table-scroll" role="region" aria-label={uiText("Audit event journal")} tabIndex={0}>
          <table className="overview-table audit-table" aria-busy={loading}>
            <thead>
              <tr>
                <th scope="col">{uiText("Timestamp")}</th>
                <th scope="col">{uiText("Action")}</th>
                <th scope="col">{uiText("Resource")}</th>
                {instance && <th scope="col">{uiText("Actor / User")}</th>}
                <th scope="col">{uiText("IP Address")}</th>
              </tr>
            </thead>
            <tbody>
              {loading || loadError || filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={instance ? 5 : 4} className="audit-empty">
                    <div role={loadError ? "alert" : "status"}>
                      {loadError ? <AlertTriangle aria-hidden="true" /> : <ShieldCheck aria-hidden="true" />}
                      {loading ? uiText("Loading audit logs…") : loadError ? uiText("Could not load audit logs. Use Refresh to try again.") : uiText("No matching audit log entries found.")}
                    </div>
                  </td>
                </tr>
              ) : (
                pageLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="audit-timestamp">
                      <span className="audit-cell-icon">
                        <Clock aria-hidden="true" />
                        {format.dateTime(log.timestamp)}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`audit-badge ${getActionBadge(
                          log.action
                        )}`}
                      >
                        {log.action}
                      </span>
                    </td>
                    <td className="audit-resource">
                      {log.resource_name || log.resource_type}
                    </td>
                    {instance && <td>{log.user_email || uiText("System")}</td>}
                    <td className="audit-ip">
                      {log.ip_address || "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {filteredLogs.length > 0 && !loadError && <footer className="audit-pagination">
          <label>{uiText("Rows per page")}:
            <select value={rowsPerPage} disabled={loading} onChange={event => setRowsPerPage(Number(event.target.value))}>
              {[5, 10, 20].map(count => <option key={count} value={count}>{count}</option>)}
            </select>
          </label>
          <span role="status">{uiText("Showing")} {pageStart + 1}–{Math.min(pageStart + rowsPerPage, filteredLogs.length)} {uiText("of")} {filteredLogs.length} {uiText("recent events")}</span>
          <nav aria-label={uiText("Audit pagination")}>
            <button type="button" aria-label={uiText("First page")} disabled={loading || currentPage === 1} onClick={() => setPage(1)}><ChevronsLeft size={15} aria-hidden="true" /></button>
            <button type="button" aria-label={uiText("Previous page")} disabled={loading || currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={15} aria-hidden="true" /></button>
            {pageNumbers.map(number => <button key={number} type="button" disabled={loading} aria-current={number === currentPage ? "page" : undefined} onClick={() => setPage(number)}>{number}</button>)}
            <button type="button" aria-label={uiText("Next page")} disabled={loading || currentPage === pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={15} aria-hidden="true" /></button>
          </nav>
        </footer>}
      </section>
      {!instance && <DeploymentLogs />}
    </div>
  );
};
