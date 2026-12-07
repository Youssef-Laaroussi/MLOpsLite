# Online monitoring acceptance evidence — 2026-12-05

> Publication : les noms locaux de ressources QA sont remplacés par des alias. Les résultats mesurés et les limites sont conservés.
Validated through the running authenticated API, PostgreSQL, existing serving
containers, real Evidently 0.7.23 calculations, and stored MinIO HTML reports.
No manual drift-check request was used to generate the windows below.

## End-to-end scenario

1. Configure each QA deployment with a pinned reference version, 60-second
   windows, at least 50 drift samples and 20 quality labels.
2. Send batch predictions through the normal authenticated deployment endpoint.
   Confirm one durable prediction ID per row and the actual serving deployment ID.
3. Wait for the background worker to produce a closed-window drift report. Quality
   is absent until actual target values are submitted against those captured IDs.
4. Submit the existing datasets' real target values. Wait for automatic quality
   evaluation, then retrieve the generated Evidently HTML report.

| Check | Iris classification | Diabetes regression |
| --- | --- | --- |
| Captured and labelled rows | 150 | 442 |
| Current data | Iris Drifted Data | Diabetes Dataset |
| Pinned reference version ID | `65531295-debc-4ac6-8599-2c31157104de` | `47b4eb40-4b81-4f96-9e01-8ebf675d7292` |
| Drifting feature share | 50% | 0% |
| Measured quality | Accuracy 0.3333333333 | MAE 43.72854805; RMSE 53.86657144; R² 0.5106806339 |
| Label coverage | 100% | 100% |
| Degradation against registered shared metrics | Detected | Not detected at configured tolerance |
| Window ID | `b674f6d6-864d-48ec-88cc-949103b6901d` | `85ac971c-e640-4e27-a385-fd5c6686a3f7` |
| Drift report ID | `7e1c3427-8da7-443d-9b5a-615b5368c937` | `da89cd0f-d65f-455b-b0db-8145f3b2e23c` |

These figures describe these QA datasets, not general production guarantees.
An earlier development report incorrectly flagged binary floating-point columns
because CSV parsing rounded their categories. The loader now uses round-trip
precision; a regression test and the final Diabetes window verify the correction.
Historical development reports remain recorded rather than rewritten.

## Isolation and reliability

- A second real account received 404 for the first account's monitor state,
  captured predictions and label ingestion.
- Real SQL tests cover scalar classification/regression, all three input
  envelopes, server-matched labels, conflicting predictions, idempotent labels,
  incomplete/open windows, library failures, and duplicate-report prevention.
- Delayed labels still reach their original window after more than 100 empty
  windows. Restart catch-up collapses a ten-day quiet period into one counted
  journal entry and still evaluates subsequent observations.
- Schema migration is checked against an existing SQL schema and can run twice.
- Interface checks cover pinned older versions, pending evidence, measured
  degradation, report opening and submission of actual outcomes. Runtime evidence
  was checked via HTTP; interface rendering was checked by component tests and
  the production build.

## Validation commands

```bash
yzmenv/bin/pytest tests/unit -q
yzmenv/bin/pytest tests/unit/monitoring/test_online_monitoring.py tests/unit/monitoring/test_monitoring_api.py -q
docker exec mlite-ui npm test -- --no-file-parallelism
docker exec mlite-ui npm run build
```

The full backend run passed 419 tests before the additional restart/migration
cases; the final focused run validates those changes separately. The interface
suite contains 104 passing tests. Existing mock-coroutine/SciPy warnings in the
backend suite were present before this monitoring work.
