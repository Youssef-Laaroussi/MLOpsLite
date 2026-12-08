# Docker Model Serving & Deployment

> Orchestrating standardized, lightweight inference containers for MLOpsLite models.

---

## Overview

MLOpsLite packages and deploys registered machine learning models into dedicated Docker containers using a standardized runtime environment (`mlite/serving:latest`). This ensures:
- **Zero Kubernetes Overhead**: Instant single-host deployment on developer machines or single VM instances.
- **Port Isolation**: Dynamic port allocation avoids collisions (default range `8100–8200`).
- **Resource Constraints**: CPU and memory limits per container prevent out-of-memory cascading failures.
- **Standardized API Contract**: Uniform inference endpoints (`/predict`, `/metadata`, `/health`) across all models.

---

## Model execution boundary

Model loading can execute Python code. Runtime validation checks model behavior;
it does not certify that a model is safe or free from malicious code.

The API copies a snapshot from the installation's managed S3 artifact bucket,
without loading it. Snapshots are limited to 512 MiB and 10,000 files and reject
paths outside the managed bucket and path traversal. Raw local paths and external
artifact stores are not supported by this execution path. Custom bucket names
must be configured with `MINIO_MLFLOW_BUCKET` in the API environment.

- Validation runs in a disposable container with networking disabled, a 90 second
  execution timeout, 1 GiB memory, one CPU, and 128 processes. It never falls back
  to loading code in the API. Container cleanup also runs on failure and timeout.
- Validation and serving containers run as UID/GID 1000, drop all Linux
  capabilities, and use `no-new-privileges`. They receive no database, S3/MinIO,
  tracking, or API signing credentials, and no host directory or Docker socket
  mounts. Docker client proxy credentials are not inherited either.
- Serving loads the copied local model, not a remote artifact URI. It uses the
  internal `mlite-serving-network`, shared with the API but not PostgreSQL,
  MinIO, or MLflow. Its per-deployment inference token is still required for
  API prediction and metadata requests.

The API still controls Docker and holds storage credentials. Keep it protected.
Serving containers can reach the API and other models on the serving network;
this is not a strong hostile multi-tenant sandbox. Docker shares the host kernel,
and writable container layers need host disk monitoring/quotas. Only admit
trusted users/models; use a separate VM or stronger sandbox for arbitrary public
model execution. Models that download dependencies or remote data at load time
must be packaged to run offline first.

### Upgrade an existing installation

```bash
docker compose build mlite-serving
docker compose up -d --build mlite-api
```

Stop and redeploy existing model deployments through MLOpsLite. Rebuilding an
image does not update their existing environment or network, so old containers
retain their previous access until replaced. Re-run model validation; cached
reports from the previous execution policy are not reused. Keep the existing
`.env` and data volumes.

To exercise the execution boundary with disposable Docker containers:

```bash
MLITE_TEST_DOCKER=1 pytest tests/integration/test_model_isolation.py
```

---

## Container Architecture

Each deployed model runs inside an isolated container with the following stack:

```
┌────────────────────────────────────────────────────────┐
│ Docker Container (mlite/serving:latest)                │
│                                                        │
│  FastAPI Inference Server (Port 8000)                  │
│    ├── POST /predict     (Input validation & scoring)  │
│    ├── GET  /metadata    (Feature schemas & version)   │
│    ├── GET  /health      (Readiness / Liveness probe)  │
│    └── Logger            (Async inference telemetry)   │
│                                                        │
│  Model Engine (local MLflow PyFunc snapshot)          │
│  Base: Python 3.12-slim, libgomp1, Uvicorn             │
└────────────────────────────────────────────────────────┘
          ▲
          │ Port Mapping (e.g. Host 8101 -> Container 8000)
┌────────────────────────────────────────────────────────┐
│ MLOpsLite Host Daemon                                      │
│   ├── PortAllocator: Tracks 8100-8200 host ports       │
│   ├── DeploymentService: PostgreSQL DB tracking        │
│   └── DeploymentSupervisor: Periodic health & stats    │
└────────────────────────────────────────────────────────┘
```

---

## Dynamic Port Allocation

When a deployment is requested:
1. `PortAllocator` scans the designated port pool (`8100–8200`).
2. Checks socket availability on `0.0.0.0` and cross-references active database deployments.
3. Allocates the first available port and binds host traffic to container port 8000.
4. When the deployment is stopped (`mlite deployment stop <id>`), the port is released back to the pool.

---

## Resource Constraints

Containers are launched with enforced cgroup constraints:
- **Memory Limit**: Defaults to `1GB` (`--memory 1g`). Exceeding memory triggers an OOM event captured by the supervisor.
- **CPU Quota**: Defaults to 1 CPU core (`nano_cpus = 1_000_000_000`).
- **Restart Policy**: `on-failure:3` to auto-recover from transient hiccups.

---

## CLI Reference

### Deploy a Registered Model

```bash
# Auto-allocate port from range 8100-8200
mlite deploy fraud-detector --version 1

# Specify custom port
mlite deploy fraud-detector --version 1 --port 8150
```

Output:
```
✓ Deployment Successful!
ID: d92a18f4-6e21-4f12-a720-bc85b1a37c10
Model: fraud-detector v1
Status: RUNNING
Port: 8100
Endpoint: http://localhost:8100
```

### List Active Deployments

```bash
mlite deployment list
```

### Inspect Live Health & Resource Usage

```bash
mlite deployment status d92a18f4
```

### Stop and Clean Up Container

```bash
mlite deployment stop d92a18f4-6e21-4f12-a720-bc85b1a37c10
```
