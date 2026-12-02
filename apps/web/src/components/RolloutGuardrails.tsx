import type { DeploymentRollout } from "../api/types";

const label = (state: string) => ({ passed: "Within limit", failed: "Limit exceeded", inconclusive: "Insufficient data", pending: "Awaiting data" }[state] ?? state);

/** Display only the saved policy and backend measurements, not form drafts. */
export function RolloutGuardrails({ rollout }: { rollout: DeploymentRollout }) {
  const signals = rollout.signals;
  const measured = rollout.last_measurement;
  const stale = rollout.mode === "canary" && rollout.checked_at && Date.now() - Date.parse(rollout.checked_at) > 60_000;
  const rows = signals ? [
    { title: "Request errors", ...signals.errors,
      measurement: signals.errors.value === null ? "Not measured" : `${(signals.errors.value * 100).toFixed(2)}%`,
      thresholdLabel: `≤ ${(signals.errors.threshold * 100).toFixed(2)}%`, unit: "windows" },
    { title: "Maximum sampled p95", ...signals.latency,
      measurement: signals.latency.value === null ? "Not measured" : `${signals.latency.value.toFixed(1)} ms`,
      thresholdLabel: `≤ ${signals.latency.threshold} ms`, unit: "windows" },
    { title: "Canary readiness", ...signals.readiness,
      measurement: signals.readiness.value === null ? "Not checked" : signals.readiness.value ? "Ready" : "Not ready",
      thresholdLabel: "Ready endpoint required", unit: "checks" },
  ] : [];
  return <section className="deployment-guardrail-results" aria-label="Active guardrails">
    <h3>Saved guardrails &amp; latest results</h3>
    {(rollout.state === "aborted" || rollout.state === "blocked") && <p role="status">{rollout.state === "aborted" ? "Canary aborted · Stable 100%" : "Rollback blocked"} — {rollout.reason}</p>}
    {stale && <p role="alert" className="deployment-error">Checks are overdue. Monitoring status is stale.</p>}
    {rollout.checked_at ? <p>Last readiness check: <time dateTime={rollout.checked_at}>{new Date(rollout.checked_at).toLocaleString()}</time></p> : <p>Waiting for the background controller’s first check.</p>}
    {rows.length ? <dl>{rows.map(row => <div key={row.title} data-state={row.state}>
      <dt>{row.title} <span>{label(row.state)}</span></dt>
      <dd><strong>{row.measurement}</strong><span>{row.thresholdLabel}</span>
        <small>{row.failures} / {row.limit} consecutive failed {row.unit}</small></dd>
    </div>)}</dl> : <p>Measurements are not available yet.</p>}
    {measured ? <p>Last completed window: {new Date(measured.window_start).toLocaleTimeString()}–{new Date(measured.window_end).toLocaleTimeString()} · {measured.requests} requests / {rollout.analysis?.min_requests ?? 20} minimum · {measured.errors} errors.</p>
      : <p>Metric analysis waits for a complete {rollout.analysis?.window_seconds ?? 300}-second window and at least {rollout.analysis?.min_requests ?? 20} requests.</p>}
    <p>Error and latency alarms count their own failed windows. Missing latency data cannot pass the latency check.</p>
  </section>;
}
