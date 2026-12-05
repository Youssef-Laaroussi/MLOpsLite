# Automatic inference monitoring

Open **Monitoring → Automatic Monitoring**, select a deployment and configure:

1. An immutable reference dataset **version**, normally representative training or
   accepted data. Uploading another version does not change this reference.
2. Classification or regression, input feature names and positional input order.
   A recorded named model signature provides defaults. Exclude targets and IDs.
3. Window duration (default one hour, minimum 60 seconds), minimum drift sample
   size (100 by default, minimum 50), maximum sample (5,000 by default), minimum
   real labels for quality (30 by default, minimum 20), and thresholds.
4. Enable capture, save, and send predictions through the authenticated API.

The implementation uses installed **Evidently 0.7.23** and its `legacy` reporting
namespace: `DatasetDriftMetric`, `DataDriftTable`, `ClassificationQualityMetric`
and `RegressionQualityMetric`. Analysis never substitutes hand-written drift
scores when the library fails. This is tabular, scalar classification/regression
monitoring; it is not a universal evaluator for arbitrary model output types.

## Capture and background processing

Every successful public `/deployments/{id}/predict` response includes
`prediction_ids`, one ID per output row, and the actual `deployment_id`. Canary
requests are attributed to the version that really served them. Output capture
is committed with the API transaction; selected input columns are captured only
when that deployment's monitoring configuration is enabled. Inference servers'
private internal ports are not public capture entry points.

A worker starts with the API, wakes every 15 seconds, and evaluates closed,
non-overlapping windows independently of dashboard visits. Window state,
configuration revisions, capture records and progress persist in PostgreSQL.
Row locks and a unique deployment/revision/window key prevent duplicate window
reports across API processes. Each cycle bounds catch-up work; failed drift
reports are retried after an outage. Consecutive windows without traffic are
journalled as a counted quiet interval, so a restart does not replay thousands of
empty evaluations before reaching real observations. Pausing stops new input capture and windows;
it does not discard existing reports or stop delayed-label processing.

Configuration changes start a new revision at save time; the unfinished interval
of the previous configuration is not evaluated. Completed reports keep their
original settings. Keep one configuration through a complete window when running
an acceptance test.

Reference bytes must match their recorded SHA-256. CSV loading preserves
round-trip floating-point precision, avoiding spurious category changes from
decimal parser rounding. The reference is sampled with a fixed seed; current
observations are sampled uniformly by their random UUID order, rather than by
their arrival order. Sample sizes are bounded; reference files are currently
downloaded and parsed before sampling.

Insufficient or unmappable inputs produce **insufficient data**, not zero drift.
Engine/storage failures produce an explicit failed window. Reports include the
reference version/hash, model/deployment, time boundaries, sample sizes, selected
features, null shares, statistical methods, thresholds and the engine version.
Missing-value changes are recorded separately because drift tests can ignore
missing values. Empty windows are counted separately in the interface so they do
not hide earlier windows with measured data.

## Delayed ground truth and measured quality

Supply actual observed outcomes through the dashboard JSON form, the existing
single-feedback API, or the batch endpoint:

```http
POST /api/v1/monitoring/online/{deployment_id}/labels
Authorization: Bearer <account-token>
Content-Type: application/json

{"labels": [{"prediction_id": "returned-row-id", "ground_truth": 1}]}
```

The server looks up the captured prediction; it does not trust client-provided
predicted values. Unknown, expired or foreign IDs are rejected. Matching retries
are idempotent; conflicting labels return 409. Responses can be labelled before
or after their window closes. The worker updates that window's performance record
when enough real labels arrive, including after long periods without traffic.

Evidently measures accuracy, precision, recall and F1 for classification, and MAE,
RMSE and R² for regression. No labels means **awaiting real labels**. Label count,
evaluated sample size and coverage are reported: feedback on a selected subset
does not establish the quality of every production prediction.

The exact registered model version supplies baseline metrics. Classification
degradation compares accuracy, avoiding incompatible external F1 averaging
conventions; regression compares shared standard error/R² metrics. The default
tolerance is 10% relative deterioration, with the direction adjusted for error
metrics and negative/zero baselines. Without comparable baseline metrics, quality
is measured but no “within tolerance” claim is made. Degradation is evidence of
quality loss, not proof that concept drift caused it.

## Alerts, retention and ownership

Dataset drift decisions and measured quality degradation create internal alerts
visible in the owning account, with a one-hour cooldown per deployment/event.
This worker does not send external notifications or automatically retrain/rollback
models. Existing delivery rules and rollback policies are separate mechanisms.

Captured observations expire after 30 days. Labels must arrive during this
retention period. Reports, configuration/window records and performance summaries
remain available; exact input samples can only be replayed while capture remains.
All API reads, writes, labels and reports enforce the same workspace ownership
rules as deployments. Administrator accounts do not bypass another owner's data.

```text
PUT  /api/v1/monitoring/online/{deployment_id}
GET  /api/v1/monitoring/online/{deployment_id}
GET  /api/v1/monitoring/online/{deployment_id}/predictions
POST /api/v1/monitoring/online/{deployment_id}/labels
```

## Design references

- [Evidently: data drift](https://docs.evidentlyai.com/metrics/explainer_drift):
  reference/current distributions, per-feature tests and dataset-level decisions.
- [Evidently: data and prediction drift](https://learn.evidentlyai.com/ml-observability-course/module-2-ml-monitoring-metrics/data-prediction-drift-in-ml):
  drift as an early warning, distinct from measured quality when labels arrive.
- [Evidently reporting API](https://docs-old.evidentlyai.com/user-guide/tests-and-reports/get-reports):
  the reporting workflow exposed by the installed version's `legacy` namespace.
- [SageMaker model quality architecture](https://docs.aws.amazon.com/sagemaker/latest/dg/model-monitor-model-quality.html):
  capture, labelled outcomes matched to predictions, and scheduled quality jobs.
  MLOpsLite implements this pattern locally; it does not depend on that AWS service.
