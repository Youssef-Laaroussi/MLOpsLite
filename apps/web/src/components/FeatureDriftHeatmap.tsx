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
  const byDay = new Map<string, { report: DriftEvaluationItem; features: Record<string, DriftFeature> }>();
  for (const report of [...reports].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))) {
    const day = new Date(report.created_at).toDateString();
    if (!byDay.has(day)) byDay.set(day, { report, features: driftFeatures(report) });
  }
  const columns = [...new Set([...byDay.values()].flatMap(item => Object.keys(item.features)))];
  const latest = [...byDay.values()][0]?.report;
  return <div className="drift-heatmap-content">
    <p className="monitoring-caption">Drift compares reference data with current data using Evidently. Run Evaluation to choose both datasets. Predictions alone do not run this comparison.</p>
    <div className="drift-legend" aria-label="Heatmap legend"><span><i className="monitoring-cell-stable" />Stable</span><span><i className="monitoring-cell-drift" />Drift detected</span><span><i className="monitoring-cell-unknown" />— No evaluation</span></div>
    <p className="monitoring-caption">Cells show the measured statistical score, not a percentage. Each test has its own threshold; open a cell for details. Newest dates appear first. Gray means no measurement in the loaded history, not zero drift.</p>
    {truncated && <p role="status">Only the latest 1,000 evaluations are loaded. Shorten the time range; older gray cells may have evaluations outside this loaded history.</p>}
    {error ? <p role="alert">Drift history could not be loaded. Refresh to retry.</p> : latest ? <p className="drift-latest">
      Latest in this period: <time dateTime={latest.created_at}>{new Date(latest.created_at).toLocaleString()}</time> · {(latest.drift_share * 100).toFixed(1)}% of evaluated features drifting · Engine: {latest.metrics?.mlite_engine ?? "Not recorded"}{latest.metrics?.mlite_engine_version ? ` ${latest.metrics.mlite_engine_version}` : ""}
    </p> : <p className="monitoring-empty">{loading ? "Loading drift evaluations…" : "No drift evaluation in this period. Run Evaluation or choose a longer time range."}</p>}
    {columns.length > 0 && !error && <div className="monitoring-scroll"><table className="overview-table monitoring-table monitoring-heatmap">
      <thead><tr><th scope="col">Feature / score</th>{[...period].reverse().map(day => <th key={day.key} scope="col">{day.date}</th>)}</tr></thead>
      <tbody>{columns.map(name => <tr key={name}><th scope="row">{name}</th>{[...period].reverse().map(day => {
        const entry = byDay.get(day.key);
        const feature = entry?.features[name];
        const state = feature?.drift_detected === true ? "drift" : feature?.drift_detected === false ? "stable" : "unknown";
        const label = feature ? `${name}, ${day.date}: ${state}; ${feature.stattest_name ?? feature.stat_test ?? "test"}; score ${driftValue(feature)}; threshold ${feature.stattest_threshold ?? "not recorded"}. Open report` : `${name}, ${day.date}: No evaluation`;
        return <td key={day.key}>{entry && feature ? <button type="button" className={`monitoring-cell monitoring-cell-${state}`} title={label} aria-label={label} onClick={() => onReport(entry.report)}>{driftValue(feature)}</button>
          : <span className="monitoring-cell monitoring-cell-unknown" title={label} aria-label={label}>—</span>}</td>;
      })}</tr>)}</tbody>
    </table></div>}
  </div>;
}
