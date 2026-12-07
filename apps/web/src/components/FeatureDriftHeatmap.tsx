import { uiText, useUiLanguage } from "../i18n";
import { useState } from "react";
import type { DriftEvaluationItem } from "../api/types";

export type DriftFeature = { drift_detected?: boolean; p_value?: number; drift_score?: number;
  stat_test?: string; stattest_name?: string; stattest_threshold?: number; score_kind?: string };

export function driftFeatures(report: DriftEvaluationItem): Record<string, DriftFeature> {
  if (report.metrics?.mlite_features) return report.metrics.mlite_features;
  const metrics = report.metrics?.metrics;
  return Array.isArray(metrics) ? metrics.find(item => item?.result?.drift_by_columns)?.result.drift_by_columns ?? {} : {};
}

export const driftValue = (feature: DriftFeature) => {
  const score = feature.p_value ?? feature.drift_score;
  if (typeof score !== "number" || !Number.isFinite(score)) return "—";
  return score !== 0 && (Math.abs(score) < 0.001 || Math.abs(score) >= 10000)
    ? score.toExponential(2) : score.toLocaleString("en-US", { maximumSignificantDigits: 4 });
};

export function FeatureDriftHeatmap({ reports, period, onReport, loading, error, truncated }: {
  reports: DriftEvaluationItem[]; period: { key: string; date: string }[];
  onReport: (report: DriftEvaluationItem) => void; loading?: boolean; error?: boolean;
  truncated?: boolean;
}) {
  useUiLanguage();
  const [showAllDays, setShowAllDays] = useState(false);
  const visiblePeriod = showAllDays ? period : period.slice(-7);
  const byDay = new Map<string, { report: DriftEvaluationItem; features: Record<string, DriftFeature> }>();
  for (const report of [...reports].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    const day = new Date(report.created_at).toDateString();
    if (!byDay.has(day)) byDay.set(day, { report, features: driftFeatures(report) });
  }
  const columns = [...new Set([...byDay.values()].flatMap(item => Object.keys(item.features)))];
  const latest = [...byDay.values()][0]?.report;
  return <div className="drift-heatmap-content">
    <div className="drift-compact-summary">
      <div className="drift-legend" aria-label={uiText("Heatmap legend")}><span><i className="monitoring-cell-stable" />{uiText("Stable")}</span><span><i className="monitoring-cell-drift" />{uiText("Drift detected")}</span><span><i className="monitoring-cell-unknown" />{uiText("No evaluation")}</span></div>
      {latest && !error && <span className={`monitoring-badge monitoring-badge-${latest.drift_share > 0 ? "warning" : "good"}`} title={uiText(`Latest evaluation: ${new Date(latest.created_at).toLocaleString()}`)}>
        {(latest.drift_share * 100).toFixed(1)}{uiText("% features drifting")}</span>}
    </div>
    {error ? <p role="alert">{uiText("Drift history could not be loaded. Refresh to retry.")}</p> : !latest && <p className="monitoring-empty">{loading ? uiText("Loading drift evaluations…") : uiText("No drift evaluation in this period. Run Evaluation or choose a longer time range.")}</p>}
    {truncated && <p role="status" className="monitoring-caption">{uiText("Latest 1,000 evaluations shown. Choose a shorter period to see its full history.")}</p>}
    {columns.length > 0 && !error && <div className="monitoring-scroll"><table className="overview-table monitoring-table monitoring-heatmap" style={showAllDays ? { minWidth: 112 + period.length * 58 } : undefined}>
      <thead><tr><th scope="col">{uiText("Feature")}</th>{[...visiblePeriod].reverse().map(day => <th key={day.key} scope="col">{day.date}</th>)}</tr></thead>
      <tbody>{columns.map(name => <tr key={name}><th scope="row">{name}</th>{[...visiblePeriod].reverse().map(day => {
        const entry = byDay.get(day.key);
        const feature = entry?.features[name];
        const state = feature?.drift_detected === true ? "drift" : feature?.drift_detected === false ? "stable" : "unknown";
        const label = feature ? `${name}, ${day.date}: ${state}; ${feature.stattest_name ?? feature.stat_test ?? "test"}; score ${driftValue(feature)}; threshold ${feature.stattest_threshold ?? "not recorded"}. Open report` : `${name}, ${day.date}: No evaluation`;
        return <td key={day.key}>{entry && feature ? <button type="button" className={`monitoring-cell monitoring-cell-${state}`} title={uiText(label)} aria-label={uiText(label)} onClick={() => onReport(entry.report)}>{driftValue(feature)}</button>
          : <span className="monitoring-cell monitoring-cell-unknown" title={uiText(label)} aria-label={uiText(label)}>—</span>}</td>;
      })}</tr>)}</tbody>
    </table></div>}
    <div className="drift-compact-footer">
      <details className="drift-help"><summary>{uiText("How to read this heatmap")}</summary>
        <p className="monitoring-caption">{uiText("Each cell shows a statistical score, not a percentage. Click a measured cell to open its report and test threshold. Gray means no measurement in the loaded history.")}</p>
        <p className="monitoring-caption">{uiText("Evidently compares reference and current data. Use Run Evaluation for datasets, or Automatic Monitoring for captured predictions.")}</p>
        {latest && <p className="monitoring-caption">{uiText("Last evaluation: ")}{new Date(latest.created_at).toLocaleString()} · {latest.metrics?.mlite_engine ?? uiText("Engine not recorded")} {latest.metrics?.mlite_engine_version ?? ""}</p>}
      </details>
      {period.length > 7 && <button type="button" className="monitoring-text-action" onClick={() => setShowAllDays(value => !value)}>{showAllDays ? uiText("Show latest 7 days") : `Show all ${period.length} days`}</button>}
    </div>
  </div>;
}
