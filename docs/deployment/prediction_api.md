# Standardized Prediction REST API

> Uniform REST contract for all deployed MLOpsLite models with automatic schema validation and latency tracking.

---

## Endpoints Overview

Use the authenticated MLOpsLite API, with a Bearer token or API key belonging to
the deployment's owner. The prefix below is
`/api/v1/deployments/{deployment_id}`. A different account receives `404`,
including an administrator using their personal workspace.

Set `DEPLOYMENT_ID` to your deployment ID and `MLITE_TOKEN` to your access JWT
for the examples below. To use an API key instead, replace the Authorization
header with `X-API-Key: <your-api-key>`.

| Method | Path | Description |
|---|---|---|
| `POST` | `/predict` | Score single or batch inference samples |
| `GET` | `/metadata` | Inspect input features, data types, and framework version |
| `GET` | `/health` | Container liveness probe |
| `GET` | `/ready` | Model readiness probe |

Container ports bind to localhost and require a private service credential for
predictions, metadata and telemetry. MLOpsLite adds that credential internally;
clients should use their own account token through the API. Anonymous requests
to a container's prediction endpoint return `401`.

---

## 1. Inference Request Contract (`POST /predict`)

The `/predict` endpoint accepts any of three standardized tabular envelopes.

### Option A: 2D Matrix (`inputs`)

Optimized for high-throughput numeric models (NumPy/PyTorch style).

```json
{
  "inputs": [
    [5.1, 3.5, 1.4, 0.2],
    [6.2, 2.9, 4.3, 1.3]
  ]
}
```

### Option B: Dataframe Records (`dataframe_records`)

List of key-value dictionaries. Idiomatic for JSON payloads from web applications and microservices.

```json
{
  "dataframe_records": [
    {"age": 34, "income": 72000, "credit_score": 710},
    {"age": 52, "income": 115000, "credit_score": 650}
  ]
}
```

### Option C: Split Dataframe (`dataframe_split`)

Matches `pandas.DataFrame.to_dict(orient="split")`. Highly compact for large batch transfers without key repetition.

```json
{
  "dataframe_split": {
    "columns": ["age", "income", "credit_score"],
    "data": [
      [34, 72000, 710],
      [52, 115000, 650]
    ]
  }
}
```

---

## 2. Response Contract

Status: `200 OK`

```json
{
  "predictions": [1, 0],
  "model": "fraud-detector",
  "version": "2",
  "latency_ms": 2.418,
  "deployment_id": "actual-serving-deployment-id",
  "prediction_ids": ["captured-row-id-1", "captured-row-id-2"]
}
```

`latency_ms` measures model computation, excluding the API/network round trip.
The API returns one captured ID per output row, in the same order. Use those IDs
to submit real delayed outcomes; Canary responses identify the deployment that
actually served the request. Configure closed-window drift and labelled quality
in [Automatic Monitoring](../monitoring/online_monitoring.md).

---

## Code Examples

### cURL

```bash
curl -X POST "http://localhost:8000/api/v1/deployments/${DEPLOYMENT_ID}/predict" \
  -H "Authorization: Bearer ${MLITE_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "inputs": [
      [0.85, 1.22, -0.45],
      [0.10, -0.73, 0.98]
    ]
  }'
```

### Python (`httpx` or `requests`)

```python
import httpx
import os

endpoint = f"http://localhost:8000/api/v1/deployments/{os.environ['DEPLOYMENT_ID']}/predict"

payload = {
    "dataframe_records": [
        {"transaction_amount": 1500.0, "distance_from_home": 45.2, "is_weekend": 1},
        {"transaction_amount": 12.5, "distance_from_home": 1.1, "is_weekend": 0},
    ]
}

response = httpx.post(endpoint, json=payload,
                      headers={"Authorization": f"Bearer {os.environ['MLITE_TOKEN']}"})
response.raise_for_status()
data = response.json()

print(f"Predictions: {data['predictions']}")
print(f"Latency: {data['latency_ms']} ms")
```

---

## Batch Payload Optimization Guidelines

1. **Batch Size Tuning**: For tabular inference, batch sizes between **64 and 512 rows** achieve optimal CPU SIMD utilization.
2. **Use Split Format for Large Batches**: When sending more than 100 rows, use `dataframe_split` rather than `dataframe_records` to reduce JSON serialization overhead by 60–80%.
3. **HTTP Keep-Alive**: Reuse persistent HTTP connections (`httpx.Client()` or `requests.Session()`) to eliminate TCP/TLS handshake latency.

## Test a deployed model in the dashboard

Open **Deployments → deployment details → Test prediction**. The panel reads the
selected registered version's signature and logged MLflow `input_example` through
`GET /api/v1/deployments/{deployment_id}/test-input`. This operation reads metadata
and an optional example only: it does not load model code, run inference or read
another account's resources. Logged examples are limited to 64 KB and previewed
with at most five rows. If no compatible example exists, supply your own data.

Review the example, edit JSON, or select **Form (one row)** when a named scalar
schema is available. The JSON editor supports all three tabular envelopes above.
The interactive tester accepts up to 100 rows and 64 KB per request; this is a UI
limit, not a change to the inference API contract. Tensor or complex signatures
remain visible in the schema, but do not generate misleading scalar form fields.

Select **Run prediction** to make one real authenticated request to this exact
deployed version. Authentication uses the signed-in account's normal session;
there is no token to paste. No prediction runs automatically when the panel opens.
Tests bypass shared Canary allocation, affect real inference counters and latency
telemetry, and can affect configured alert/rollback policies. They are not a
separate monitoring sandbox. Do not use this manual tester as a load benchmark.

Results show the HTTP status, returned model/version, predictions, model computation
latency and total browser round-trip time separately. Validation and server failures
are displayed as errors; a failed POST is not automatically replayed by the tester.
**Check health** remains a separate liveness/model-loaded check.

Expand **Use from an application** to copy cURL or Python (`requests`) examples
built from your selected endpoint and input. Set `MLITE_API_KEY` in your own
environment using an API key from Settings. Examples contain no browser session
credentials and use the configured API URL/current installation origin.

The interaction follows the input/result workflow documented for
[Azure Machine Learning online endpoints](https://learn.microsoft.com/en-us/azure/machine-learning/how-to-deploy-managed-online-endpoints)
and the signature/input-example conventions described by
[MLflow](https://mlflow.org/docs/latest/ml/model/signatures/).
