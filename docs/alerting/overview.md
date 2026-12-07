# Alert Engine & Incident Lifecycle

> Multi-channel alerting, cooldown deduplication, and operator incident workflows.

---

## Overview

The MLOpsLite Alert Engine aggregates anomaly events generated across the platform (severe data drift, container crashes, latency degradation) and dispatches actionable alerts while guarding against alert fatigue through configurable cooldown windows.

## Create an alert in the dashboard

Open **Alerts → New Alert Rule**. Select a source, a model (or all models), and a name.

| Metric | Condition unit | Observation used by the rule |
|---|---|---|
| Feature drift | Percentage in the UI; ratio in the API | Latest recorded drift evaluation inside the analysis window |
| p95 latency | Milliseconds | Percentile of measured endpoint request times inside the analysis window |
| Failed deployments | Whole deployments | Current failed count per model, including zero for models with deployments |

The preview reads real stored observations. Its last-hour, 3-hour and 24-hour ranges change the displayed history only; they do not configure a rolling alert window. Failed deployments use a current-state snapshot, because historical state transitions are not reconstructed. Missing measurements stay empty. Latest observations may predate the chart period. Histories show at most 500 points and charts at most 8 models; select a model to inspect it separately.

Choose **In-app only**, **Selected channels**, or **Account defaults**. Selected channels are saved per rule and validated against active channels in the current workspace. Slack, Discord and HTTP webhooks can be added directly; a destination is saved for reuse. **Send test** explicitly sends a probe to that destination. Previewing and creating a rule do not send test messages.

**Advanced settings** contains severity and enable/disable on creation. Internal alert records remain available regardless of delivery mode. Explicit destinations bypass account-wide notification delivery to avoid duplicates; existing rules with no explicit destination retain account defaults. Disabled or deleted channels are not replaced with other destinations.

`POST /api/v1/alerts/rules/preview` is a read-only preview; it never creates incidents or sends notifications. Rule creation continues to use `POST /api/v1/alerts/rules`, with optional `notification_channel_ids`: `null` for account defaults, `[]` for in-app only, or a list of channel IDs.

Rules can be evaluated manually with **Evaluate Now**. New dashboard rules also use the alerts-only schedule described below. The preview displays the configured interval; rollback scheduling remains independent.

---

## Alert Severities & Lifecycle

### Severities

| Severity | Intended use |
|---|---|
| `INFO` | Informational operational events |
| `WARNING` | A condition that needs attention |
| `HIGH` | A serious model or deployment issue |
| `CRITICAL` | An issue requiring immediate attention |

For dashboard rules, set severity in Advanced settings. Configure thresholds and notification destinations independently for each rule.

### Lifecycle States

```
[ OPEN ] ──(Operator acknowledges)──> [ ACKNOWLEDGED ] ──(Issue remediated)──> [ RESOLVED ]
```

---

## Deduplication & Cooldown Window

To prevent floods of notifications when high-throughput inference traffic continuously encounters a shifted feature distribution:
- Identical alert triggers for the same `(event_type, model_name)` are suppressed if an un-resolved alert was created within the last **3,600 seconds (1 hour)**. Threshold rules also include their rule ID, so one rule does not suppress a different rule monitoring the same metric.
- Once marked as `RESOLVED`, new alerts can be raised immediately upon subsequent events.

---

## Configuration in `mlite.yaml`

```yaml
alerting:
  cooldown_seconds: 3600
  rules:
    data_drift:
      severity: HIGH
      threshold: 0.25
    accuracy_degradation:
      severity: HIGH
      threshold_pct: 10.0
    container_failure:
      severity: CRITICAL
```

---

## CLI Reference

```bash
# List all active alerts
mlite alert list

# Filter by severity
mlite alert list --severity HIGH

# Acknowledge an alert
mlite alert ack <alert-id>

# Mark alert as resolved
mlite alert resolve <alert-id>
```

## Windowed rules

New dashboard rules use a 1, 5, 15 or 60 minute analysis window. They may target one owned deployment or all deployments of a model. Drift uses the latest owned evaluation **inside** that window. Failed deployments remain a current-state metric.

Endpoint p95 and inference error rate use individual authenticated proxy attempts recorded in `inference_request_metrics`, including upstream HTTP failures and gateway failures. These measurements begin with new requests after installation; historical p95 snapshots are never treated as raw request samples. Canary attempts and fallback attempts are measured separately against their actual deployment. Latency includes the proxy round trip and prediction capture, rather than only model computation. Samples contain duration, failure flag and deployment ID; no inputs, outputs or credentials. They are retained for 30 days.

The error rate is failed attempts / measured attempts. Endpoint p95 is calculated from the measured request durations. The configurable minimum request count defaults to 20. Missing samples and stale drift evaluations produce no observed value and cannot trigger a threshold alert.

Current preview values use the same rolling analysis as evaluation. The historical endpoint chart shows complete, non-overlapping analysis windows; incomplete buckets and buckets below the minimum request count are omitted. The chart reads at most 10,000 recent samples, drops any truncated oldest bucket and discloses truncated history. Selecting the preview range does not change the rule's analysis window.

`MLITE_ALERT_INTERVAL_SECONDS=30` evaluates new dashboard rules automatically without enabling rollback jobs. Zero disables this alerts-only worker. If the existing combined evaluation worker is enabled, it owns scheduling instead. New dashboard rules opt into automatic checks, including current-state failed-deployment rules. Legacy rules retain their prior scheduling behavior.

Generic webhooks support optional JSON headers, selected payload fields and custom fields. Headers are validated and encrypted with the account credential vault; their values are never returned by the channel API. Reserved transport headers are rejected. Custom fields merge over selected fields only in the delivered webhook body; stored alert data is unchanged. Slack and Discord retain their native payload formats. Notification probes run only when the user clicks Send test.
