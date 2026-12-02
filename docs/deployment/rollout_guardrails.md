# Canary rollout guardrails

These behaviors follow the progressive delivery patterns documented by
[Argo Rollouts](https://argoproj.github.io/argo-rollouts/features/analysis/),
[SageMaker deployment guardrails](https://docs.aws.amazon.com/sagemaker/latest/dg/deployment-guardrails-configuration.html)
and [Seldon Canary rollouts](https://deploy.seldon.io/en/v2.3/contents/product-tour/rollout-strategies/canary/index.html).
This is a local implementation of those patterns, not a certification or a complete implementation of those products.

## Routing and rollback

- Stable sends 100% to the baseline. Staging disables the production rollout endpoint.
- Canary distributes each shared-endpoint request randomly by the configured weight. Small batches may differ from that weight. Direct endpoints bypass the split and are intended for explicit version calls.
- Both versions must belong to the same workspace, model and project, have compatible signatures, and pass readiness checks before enabling Canary. The baseline is checked even with Canary at 100%, because it remains the rollback target.
- A controller analyzes active Canaries independently of browser activity and prediction traffic. It runs on startup, then approximately every 15 seconds; check duration and route count can increase the interval. Row locks and check timestamps prevent duplicate evaluations across API workers.
- A stopped/missing Canary or a readiness alarm triggers an abort. Requests that have not been forwarded can then use Stable. A prediction failure plus failed Canary readiness can also trigger an emergency abort. An isolated server error on an otherwise ready Canary is evaluated through the configured error-rate windows.
- Abort checks that Stable is RUNNING and returns a real ready/model-loaded response. Only then does the transaction persist Stable 100%, Canary 0%, the abort reason, an audit event and an alert.
- If Stable is not ready, rollback remains blocked and the shared production route returns 503. The controller retries the pending rollback when Stable recovers. It never automatically promotes the Canary to compensate.
- Failed predictions that may already have executed are not replayed on Stable. A safe rollback changes subsequent requests.
- Aborted rollouts remain visibly marked as aborted, even though Stable serves traffic successfully. A user must explicitly configure another rollout to resume Canary traffic.

## Configurable analysis

The Configure dialog exposes these **project defaults**, not universal industry thresholds:

| Parameter | Default |
|---|---|
| Readiness alarm | 3 consecutive failed checks |
| Metric observation window | 300 seconds |
| Minimum requests per window | 20 |
| Error-rate threshold | Greater than 5% |
| Maximum sampled p95 | 500 ms, required and configurable |
| Metric alarm | 3 consecutive breaching windows |

Metric analysis uses completed, non-overlapping windows wholly after the rollout started.
Each window is evaluated once. Insufficient requests are inconclusive and reset each alarm counter. Missing latency values cannot pass the latency check; a known measured sample above the limit can still count as a breach. Neither missing data nor successful checks automatically authorize promotion.
Error and latency alarms maintain separate consecutive-window counters; alternating breaches cannot combine into one alarm. Error rate uses recorded request/error deltas. Latency uses the **maximum available sampled
p95**, not a mathematically reconstructed p95 over the whole window. Telemetry is sampled,
so assignment to windows follows collection timestamps. Per-deployment telemetry also includes direct version calls.

Both error and latency protection are enabled for Canary. A previously missing latency limit uses the project default of 500 ms. New configurations cannot save a null/disabled latency limit. The saved policy, observed values, per-alarm states, consecutive failures, window request count and last check time are visible in Configure. These defaults must be adjusted to the service SLO; they are not universal requirements.

There is no automatic promotion. Model-quality and drift policies are separate from these serving
readiness/error/latency guardrails; this controller does not claim to validate prediction quality.

## History and ownership

Automatic decisions are recorded as system actions (`user_id` is null), never as actions
performed by a human. Personal Activity & Logs includes system deployment events only for
resources owned by the authenticated account. The history retains the previous allocation,
new allocation, reason and actor. Operators see both successful aborts and blocked rollbacks.
