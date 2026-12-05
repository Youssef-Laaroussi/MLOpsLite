# Measured model quality and delayed feedback

MLOpsLite evaluates tabular scalar classification/regression predictions against real
observed outcomes. Data drift can be an early warning; a quality drop is not proof
of a specific cause such as concept drift.

For production time windows, open **Monitoring → Automatic Monitoring** and follow
[the online monitoring guide](online_monitoring.md). The background worker uses
Evidently ClassificationQualityMetric/RegressionQualityMetric, reports label
coverage and sample sizes, and records model-version and window provenance.
No ground truth means no measured production quality.

## Single-feedback API

Use your own captured prediction ID and the actual serving deployment ID returned
by the authenticated prediction API. An account token or API key is required.

```bash
curl -X POST "http://localhost:8000/api/v1/deployments/${DEPLOYMENT_ID}/feedback" \
  -H "Authorization: Bearer ${MLITE_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{"prediction_id":"returned-row-id","ground_truth":1}'
```

The server matches the ID to the stored model output. An unknown or foreign ID
returns 404, an incorrect supplied predicted_value returns 422, and a conflicting
replacement label returns 409. Repeating the same label is idempotent.

Configured online monitors update their closed-window quality in the background.
For deployments without an online configuration, the legacy single-feedback route
can still record a latest-1,000 labelled-feedback snapshot after five matched
labels, using the existing scikit-learn/NumPy metric implementation. That legacy
snapshot is not an automatic time-window evaluation and is identified by its
labelled_feedback provenance.

## Interpreting degradation

The online workflow compares shared quality metrics with the exact registered
model version and the saved tolerance (10% relative deterioration by default).
Accuracy decreases and error increases have opposite deterioration directions.
Without a comparable baseline, metrics are measured but degradation cannot be
established. Internal PERFORMANCE_DROP alerts are recorded on measured online
quality degradation; external delivery and rollback require separate setup.

Current labelled quality and registered baseline points appear as distinct series
in **Monitoring → Model Performance Trends**. The **Automatic Monitoring** table
shows per-window support, coverage, metrics and comparison status. This does not
claim that a small or selectively labelled sample represents all production data.

Feedback capture expires after 30 days; submit labels within that period.
