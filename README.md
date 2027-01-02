<div align="center">

<img src="apps/web/public/logo.png" alt="MLOpsLite Logo" width="140" />

# MLOpsLite

### *Lightweight Self-Hosted MLOps Platform*

**Current version: v0.1.0 — Community Preview.**

<!-- Badges Section -->
<p align="center">
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-Apache%202.0-2EA44F?style=for-the-badge&logo=apache&logoColor=white" alt="License: Apache 2.0" />
  </a>
  <a href="https://python.org">
    <img src="https://img.shields.io/badge/Python-3.12%2B-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.12+" />
  </a>
  <a href="docker-compose.yml">
    <img src="https://img.shields.io/badge/Docker-Compose%20v2-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Compose" />
  </a>
  <a href="CONTRIBUTING.md">
    <img src="https://img.shields.io/badge/PRs-welcome-brightgreen?style=for-the-badge" alt="PRs Welcome" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/MLflow-0194E2?style=flat-square&logo=mlflow&logoColor=white" alt="MLflow" />
  <img src="https://img.shields.io/badge/PostgreSQL_16-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/MinIO_S3-C72C48?style=flat-square&logo=minio&logoColor=white" alt="MinIO" />
  <img src="https://img.shields.io/badge/Evidently_AI-FF6F00?style=flat-square&logo=chartdotpie&logoColor=white" alt="Evidently AI" />
  <img src="https://img.shields.io/badge/React_18-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
</p>

<p align="center">
  <a href="#features">Features</a> •
  <a href="#quick-start">Quick Start</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#tech-stack">Tech Stack</a> •
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

</div>

---

MLOpsLite is an open-source, self-hosted workspace for managing machine learning
projects, from versioned datasets and tracked experiments to deployed models,
monitoring, alerts, and AI-assisted operations.

Use the web dashboard for day-to-day work, the REST API for application
integrations, and the optional CLI for terminal workflows. Your installation
stores its accounts, metadata, datasets, and model artifacts in PostgreSQL and
MinIO; MLflow provides experiment tracking and model artifacts.

## Features

| Dashboard section | What you can do |
| --- | --- |
| **Overview** | Follow workspace inventory, model metrics, request volume, latency, error rates, and recent alerts from recorded observations. |
| **Projects** | Organize datasets, experiments, registered models, and deployments by project, with ownership-scoped resource access. |
| **Datasets** | Upload CSV, Parquet, or JSON; preview rows and schemas; compare versions; check data quality; and track SHA-256 fingerprints. Push Git/DVC snapshots to MinIO and restore them with integrity verification. |
| **Experiments** | Track training runs through MLflow, then explore parameters, metrics, metric histories, artifacts, and associated projects in the dashboard. |
| **Model Registry** | Register models from runs, inspect versions and available lineage, synchronize metrics, and manage lifecycle stages. Validate schema, signature, artifact availability, and model-card completeness before normal Production promotion. |
| **Deployments** | Serve registered model versions in Docker. Submit predictions using model examples, schema-based forms, or JSON; inspect health and logs; configure Stable/Canary routing; stop services, or roll back after target readiness checks. |
| **Monitoring** | Compare datasets with Evidently or configure automatic monitoring windows for captured inference. Inspect feature drift and window history, attach delayed ground-truth labels, and measure classification or regression quality. |
| **Alerts** | Create rules for drift, latency, error rates, and failed deployments. Review, acknowledge, and resolve incidents, with in-app notifications and configured Slack, Discord, or HTTP webhook destinations. |
| **Services** | Inspect platform services and deployed endpoints, including recorded health, versions, latency, and available resource measurements. |
| **MLOps Copilot** | Chat with a LangChain assistant that reads workspace records, cites evidence, explains alerts, and drafts code or configuration. Review and confirm supported operations directly in the conversation. |
| **Settings** | Manage profile, preferences, integrations, notifications, scoped API keys, account activity, sessions, and authenticator 2FA. Instance-wide account, storage, audit, and recovery controls are separate administration tools. |

### MLOps Copilot

Connect **Ollama**, **DeepSeek**, **OpenAI**, or an approved **OpenAI-compatible
endpoint** in **Settings → MLOps Copilot**. Ollama must be deployed separately;
external providers use your own API key and may charge for usage. No provider is
enabled by default.

The assistant can read the selected workspace/project context, explain recorded
metrics, and draft pipelines, Dockerfiles, or CI configurations. For operational
requests, it can prepare:

- An in-app alert rule for a specific model.
- A deployment of a registered model version.
- A stop operation for a running deployment.
- A rollback to an explicit earlier model version.

Operations run only after **Confirm execution**. The backend checks permissions
and target state, records the attempt, and returns the actual service result.
Training pipelines and repository changes remain **drafts for review**; the
Copilot does not run training jobs, edit repository files, or execute shell commands.

### Explore the workflow

- [Train and deploy an Iris model](examples/iris/README.md).
- [Version datasets with Git/DVC](docs/data/dvc_integration.md).
- [Run a drift evaluation](docs/monitoring/drift_detection.md).
- [Configure inference windows and delayed labels](docs/monitoring/online_monitoring.md).
- [Configure alert delivery](docs/alerting/notifications.md).
- [Manage account settings and integrations](docs/getting-started/account-settings.md).

Training runs in your own Python environment or pipeline and is tracked through
MLflow. Automatic monitoring and alert evaluation depend on enabled monitors,
rules, and configured schedules. Feature drift alone does not establish a loss
of predictive quality; measured quality requires ground-truth labels.

## Quick Start

From a machine with Docker, Docker Compose v2 and Python 3:

```bash
git clone https://github.com/Youssef-Laaroussi/MLOpsLite.git
cd MLOpsLite
python3 scripts/configure_local.py
docker compose build mlite-serving
docker compose up -d --build
docker compose ps
```

Open the [dashboard](http://localhost:3000) and use **Sign up** to create an
account, or **Sign in** on an existing installation. Registration creates a
standard **USER** account, including the first account; it does not automatically
grant installation administration.

An installation operator can explicitly designate an existing account as an
administrator:

```bash
docker compose exec mlite-api mlite instance adopt-solo --username YOUR_USERNAME
```

Replace `YOUR_USERNAME` with the selected account, then sign out and back in.
Instance-wide controls appear under **profile → Administration**. See the
[workspace and administration guide](docs/getting-started/solo-setup.md) for
registration policy, existing data, and legacy ownership recovery.

The configuration command creates unique database, storage, and signing secrets
in an ignored `.env` file. It never overwrites an existing `.env`. Keep this file
private and backed up: replacing the signing key also affects encrypted account
integrations and authenticator settings. Do not regenerate credentials to upgrade
an existing installation.

The stack starts the dashboard, API, PostgreSQL, MinIO, and MLflow. The serving
image is built separately above so that registered models can be deployed later.
Follow the [Iris walkthrough](examples/iris/README.md) to train a model and exercise
prediction, data versioning, and drift monitoring.

Models are loaded from local artifact snapshots inside separate containers;
storage credentials stay in the API. See the [model execution boundary and
upgrade instructions](docs/deployment/docker_serving.md#model-execution-boundary)
before upgrading existing deployments or accepting models from other users.

### CLI

Use the CLI included in the running API container:

```bash
docker compose exec mlite-api mlite --help
```

For direct terminal access with `mlite`, see the
[local CLI installation instructions](docs/getting-started/installation.md).

## Architecture

<p align="center">
  <img src="assets/architecture.png" alt="MLOpsLite System Architecture" width="800" />
</p>

---

## Tech Stack

```text
Language:             Python 3.12+
API Framework:        FastAPI & Pydantic v2
CLI Tooling:          Typer & Rich
Database:             PostgreSQL 16 with SQLAlchemy 2.0 (asyncpg)
Object Storage:       MinIO (S3-compatible, self-hosted)
Experiment Tracking:  MLflow 2.15+
Data Processing:      Polars & DVC
ML Observability:     Evidently AI
AI Copilot:           LangChain with Ollama, DeepSeek, OpenAI-compatible providers
Frontend:             React 18, TypeScript, Tailwind CSS, Recharts
Containerization:     Docker & Docker Compose v2
Testing & Quality:    Pytest, Ruff, MyPy
```

---

## Release Status and Validation

**v0.1.0 is a Community Preview.** The repository includes unit/component tests,
reproducible acceptance scripts, and public QA reports for classification,
regression, data versioning, monitoring, alerts, and deployment workflows.
Simulated checks and real-service acceptance checks are documented separately.

See the [latest QA review](docs/qa/production-review-2026-12-07.md) for the tested
scope and remaining gaps, including complete provider-to-Docker Copilot action
coverage, positive administrator checks, sustained load, and backup restoration.
Use the [readiness checklist](docs/releases/readiness_checklist.md) before planning
a production deployment.

## Contributing

We welcome community contributions! Please read our guidelines before opening pull requests:

1. **[Contributing Guide](CONTRIBUTING.md)**: Branch conventions, environment setup, PR checklist.
2. **[Code of Conduct](CODE_OF_CONDUCT.md)**: Community standards.

> [!IMPORTANT]
> **Branch Strategy**: Target **`dev`** for contributions (`feature/*` → `dev`).
> **`main`** is the published baseline; release status is stated above and in the release notes.

---

## License

This project is licensed under the **[Apache License 2.0](LICENSE)**.
