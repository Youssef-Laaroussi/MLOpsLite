# MLOpsLite React Dashboard

> Sleek, modern single-pane-of-glass web dashboard built with React 18, Vite, TypeScript, and Tailwind CSS.

---

## Overview

The MLOpsLite Web Dashboard (`apps/web`) provides an intuitive visual interface to oversee your entire self-hosted machine learning ecosystem:
- **System Overview**: Live counters of active projects, registered models, running deployment endpoints, and infrastructure health.
- **Projects**: Workspace management and Git repository links.
- **Model Registry**: Model versioning with 1-click stage promotion and single-active production auto-demotion warnings.
- **Deployments**: Live inference endpoints with real-time status and instant stop controls.
- **Datasets**: Data lineage, file formats, and content-addressed SHA-256 storage tracking.
- **Monitoring & Alerts**: Drift evaluation status and incident notifications.

---

## Architecture & Tech Stack

```
apps/web/
├── src/
│   ├── api/             # Axios API client with TypeScript interfaces
│   │   ├── client.ts    # REST endpoints integration
│   │   └── types.ts     # Domain models (Project, Model, Deployment, Dataset)
│   ├── components/      # Reusable UI primitives
│   │   ├── Layout.tsx   # Shell layout wrapping Sidebar and Header
│   │   ├── Sidebar.tsx  # Navigation links with active route indicator
│   │   ├── Header.tsx   # Header with quick external links (API, MLflow, MinIO)
│   │   ├── StatCard.tsx # Metric KPI cards with trend indicators
│   │   └── StatusBadge.tsx # Semantic color-coded stage/health badges
│   └── pages/           # Route views
│       ├── DashboardOverview.tsx
│       ├── ProjectsPage.tsx
│       ├── ModelsPage.tsx
│       ├── DeploymentsPage.tsx
│       ├── DatasetsPage.tsx
│       ├── MonitoringPage.tsx
│       └── AlertsPage.tsx
```

---

## Configuration & Environment Variables

| Variable | Default | Description |
|---|---|---|
| `VITE_API_BASE_URL` | `/api/v1` | API base path or URL used by the browser. |
| `MLITE_API_PROXY_TARGET` | `http://localhost:8000` | Backend targeted by the Vite development proxy. Compose sets it to `http://mlite-api:8000`. |

---

## Local Development

```bash
cd apps/web

# Install dependencies
npm install

# Start Vite hot-reloading dev server on http://localhost:3000
npm run dev

# Run frontend tests
npm run test

# Build production bundle
npm run build
```

---

## Production Deployment via Docker

The dashboard is packaged via a multi-stage Docker build:
1. **Build Stage**: Compiles TypeScript and packages static HTML/JS/CSS assets via Vite.
2. **Runtime Stage**: Ultra-lightweight `nginx:alpine` image serving the assets on port `3000` with client-side HTML5 pushState routing.

```bash
docker build -f apps/web/Dockerfile -t mlite/web:latest .
docker run -p 3000:3000 mlite/web:latest
```

## Overview data semantics

- Resource counts and stage distribution are current inventory, independent of the observation period. Running means recorded container state, not verified readiness.
- The period selector applies to recorded model scores and drift observations. Unresolved alerts remain counted regardless of age.
- Each source displays its latest successful refresh age. A failed refresh or an age over two minutes marks it stale; unavailable data is not presented as an empty inventory.
- Running endpoints exclude stopped, pending and failed deployments. Readiness checks are manual, timestamped and expire after two minutes. Their round-trip time is not inference latency.
- Drift bars use the reported severity. Missing metrics remain unavailable; measured zero scores remain visible.

## Recent deployment activity

- The panel shows the four latest events in the selected period and deployment scope. Deployment actions come from the authenticated account's immutable journal (including system events for owned deployments) (up to 500 deployment entries per period); rollbacks come from workspace rollback records.
- Creation and stop are separate actions. Creation outcomes are captured when deploying; older entries without an outcome say “Deployment created” rather than implying success from today's state.
- Canary starts and subsequent rollout updates use recorded configuration changes. Rollback audit entries are excluded to avoid duplicating rollback records.
- “View Activity” opens personal Activity & Logs and does not require installation-wide audit privileges.
- Manual health sync probes the requested workspace endpoints on the backend and records one persistent audit event. Unknown responses produce an incomplete check; known unhealthy endpoints are reported in the event. The event survives navigation and refresh.
- Rollout bars reflect shared-endpoint routing: Stable 100%, Staging only (no production traffic), or Canary/Stable percentages. A failed Canary triggers a recorded abort to Stable 100% after Stable readiness verification. An unsafe rollback is blocked and visibly marked. See [Canary rollout guardrails](../deployment/rollout_guardrails.md).
- Loading, unavailable sources and empty history are distinct states. Event times have an absolute timestamp tooltip; naive UTC audit timestamps are normalized before rendering.

## Rollback & Readiness matrix

The six columns remain Deployment, Readiness, Health Check, Schema, Signature and Artifact.
The four checks describe the **current deployed model**, including version 1. Running rows are
checked automatically; stopped/failed/pending deployments display Not Applicable with dashes.
Version and port distinguish separate deployments of the same model. Inactive icons are gray.

- Health verifies a live ready/model-loaded response and the expected model/version identity.
- Schema validates the logged input example against the declared input contract.
- Signature verifies a trial prediction against the output contract.
- Artifact verifies actual artifact access and model loading in the isolated validation worker.
- Ready requires four passed current checks and an eligible earlier rollback target.
- Warning can have four green checks: no prior version, incompatible target contracts, target
  validation failures or incomplete target model-card policy can make rollback unavailable.
- Pending Checks means checks are running, unavailable or expired; failures are not converted to success.

The default rollback target is the highest **registered** version below the deployed version,
not an assumed version-minus-one. Target validation includes its artifact, schema, signature,
model-card policy and exact input/output/parameter contract compatibility. A model can be
unhealthy while still having an eligible recovery target.

POST `/deployments/{id}/readiness` validates missing or expired reports. `force_validation=true`
forces revalidation from Refresh Checks. GET reads cached validation plus live endpoint state.
Model reports last 15 minutes; endpoint checks expire after 60 seconds and are renewed while
viewing the page. Model checks are persisted and reused across reloads. The rollback dialog
preflights the selected target and backend rollback routes revalidate it before starting cutover.
Rollback by deployment ID acts on that exact deployment, even with multiple active versions.

## Shared chart tooltips

Use `ChartTooltip` from `components/charts/ChartTooltip` for every Recharts tooltip;
only that shared component imports Recharts' raw Tooltip. The shared `BiTooltip`
provides rounded corners, a light shadow, compact typography and theme support.
Pages customize values with `valueFormatter` and dates/headings with `labelFormatter`,
while keeping the common presentation. Charts with a separate hover inspector may
explicitly keep `content={() => null}` to avoid displaying duplicate information.

## Monitoring traffic history

Monitoring uses `/monitoring/traffic/history` to aggregate every valid recorded request-counter
delta in the selected period and owned deployment scope. The endpoint streams samples without
a 500-row truncation, uses IANA local-day boundaries, and computes error rate as total errors /
total requests. Health-only samples cannot create inference errors. Missing days remain null.

Existing telemetry contains reported p95 snapshots, not raw distributions. The displayed **p95 Latency (ms)** series
is an arithmetic mean of those snapshots, not a global/request-weighted
95th percentile. A true aggregate percentile requires request observations or compatible histograms;
see [Prometheus guidance](https://prometheus.io/docs/practices/histograms/). Tooltip units and the
legend retain the reference design's label. The chart keeps independent request, millisecond and percentage
scales, refreshes every 30 seconds, and shows source failures instead of an empty/zero chart.

## Monitoring model performance

The chart requests the complete selected local-day period from `/monitoring/performance/{model_name}`
using `days` and an IANA `timezone`, and refreshes every 30 seconds. For each model and selected metric,
it uses recorded feedback evaluations when available; otherwise it uses registered version metrics,
dated by registration time. Each day shows its latest observation. Missing days stay empty.

The selector lists only recorded numeric metrics. F1, accuracy, precision, recall and AUC use a 0–1
axis; negative R² remains valid. AUC is never inferred from hard class labels. Models with no selected
metric are excluded rather than assigned zeros. Legacy records lacking MSE expose RMSE² instead;
this is approximate when the stored RMSE was rounded. Recorded MSE takes precedence.
Different datasets are not guaranteed comparable.

Feedback snapshots require at least five distinct labelled prediction IDs and use up to 1,000 recent
feedback records from the same deployment and optional dataset version. Each new snapshot stores the
deployed model version, supplied dataset version and evaluation context. Missing historical provenance
remains unknown. Classification uses support-weighted F1, precision and recall; regression computes
MAE, MSE, RMSE and R². Error increases and score decreases are treated as degradation.

## Data Freshness & Validation

The full-width panel uses `/monitoring/data-health`, scoped to the authenticated account
and selected project. It refreshes every 30 seconds. Feature Drift Heatmap and Resource
Utilization occupy the row below it. Dataset names and observations come from the project;
the reference screenshot's values are not copied.

The single freshness curve is the **maximum age of the latest available dataset version**
in the selected project at each local-day boundary (today uses the current instant). This
measures time since data arrived in MLOpsLite, not event-time freshness inside the data. Existing
versions before the selected period seed the calculation. Days before versions exist remain
unknown; an existing dataset without a version makes that day's project freshness unknown.
Static datasets naturally grow older until a new version arrives.

Validation Pass Rate is `passed_rows / evaluated_rows * 100`, separately from the composite
Quality Score. A row must have no missing/NaN values, unique content (all members of duplicate
groups fail), and satisfy configured required-column and value-bound checks. Overlapping
failures count the row once. Thresholds used for the separate dataset-level quality status
are retained in each new report. Empty datasets have no pass-rate denominator.

Reports record the exact dataset version ID and measured row counts. The table lists every
dataset, using its newest report in the selected period only if it validates the current
version. Older reports, missing measurements and unvalidated new versions show a dash.
Run the existing dataset validation action to obtain a new measured report; viewing Monitoring
does not silently run validation or convert historical quality scores into pass rates.

## Monitoring service health

`/health/services` probes Database (`SELECT 1`), MLflow (`/health`), MinIO
(`/minio/health/live`), Docker (engine ping), and Inference Gateway. The gateway is
the API's serving proxy, not a separate process: its check forwards `/ready` with the
serving credentials to one running deployment in the authenticated workspace.
It reports Unavailable when no running target exists, and never infers health from
container state alone. Endpoint Health separately checks all running deployments.
Endpoint Health reads persisted decisions from `/monitoring/endpoints/health` every
10 seconds; deployment inventory refreshes every 30 seconds. Reading the endpoint
does not execute a probe. An unavailable snapshot displays Unknown.

The table's **p95 Response Time** is the nearest-rank 95th percentile of successful
health-probe durations recorded in the last 15 minutes, not model prediction latency.
The API includes `sample_count` and `window_seconds`; a new history starts with one
sample. Current failures show no latency. Timings are workspace scoped, persisted
across API restarts and shared across workers. Requests prune that workspace's expired
samples; the table refreshes every 30 seconds. No synthetic timings are generated.

## Continuous endpoint readiness

The API lifespan starts `monitor_endpoints` for all running deployments, independently
of open dashboards or logged-in users. The task checks `/ready` with the private serving
credential every 30 seconds, with a 3-second request timeout and eight concurrent checks.
PostgreSQL deployment row locks plus the persisted last-check timestamp prevent duplicate
sampling by multiple API workers. Shutdown cancels the task; persisted state survives restart.
The backend must remain running for collection to continue.

Default decisions (application policy, not mandatory Kubernetes defaults):

- Three consecutive readiness failures confirm Unhealthy. The first failure of a Healthy
  endpoint marks it Degraded while confirming the failure; an unconfirmed initial state is Unknown.
- Two consecutive successful checks restore Healthy. A new container resets the counters.
- A responding ready endpoint becomes Degraded if, with at least 20 recorded requests in
  the last five minutes, its request-weighted error rate exceeds 5% or its latest reported
  p95 snapshot exceeds 500 ms. This is not an aggregate five-minute p95.
- Missing, unrecognized or more than 120-second-old observations produce Unknown.

Each deployment retains its latest state, probe state, counters, check/transition times,
reason and last 100 observations (including HTTP status). Reads are workspace scoped.
Probe failures do not become prediction errors and do not change deployment lifecycle state.
These decisions alone do not restart containers or modify traffic; Canary protection remains
the separate rollout controller's responsibility.

Configure through `MLITE_ENDPOINT_HEALTH_INTERVAL_SECONDS`, `TIMEOUT_SECONDS`,
`STALE_SECONDS`, `FAILURE_THRESHOLD`, `SUCCESS_THRESHOLD`, `LATENCY_MS`, `ERROR_RATE`
and `MIN_REQUESTS`, each with the same `MLITE_ENDPOINT_HEALTH_` prefix. Keep the stale
duration longer than the configured collection interval. Infrastructure Service Health
still collects on consultation; this background task concerns Endpoint Health.
