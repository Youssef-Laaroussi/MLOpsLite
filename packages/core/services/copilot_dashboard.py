"""Allowlisted, paginated dashboard reads for Copilot. No probes or mutations."""

import hashlib
import json
import math
from datetime import UTC, datetime, timedelta
from enum import Enum
from typing import Literal

from pydantic import BaseModel, Field
from sqlalchemy import and_, func, or_, select, true

from packages.core.models.alert import Alert, AlertRule, AlertStatus
from packages.core.models.dataset import Dataset, DatasetVersion
from packages.core.models.deployment import Deployment, DeploymentMetric
from packages.core.models.model_registry import ModelVersion, RegisteredModel
from packages.core.models.monitoring import (
    DataQualityReport, DriftEvaluation, EndpointHealthState,
    ModelPerformanceHistory, ServiceHealthSample,
)
from packages.core.models.online_monitoring import MonitoringWindow
from packages.core.models.project import Project
from packages.core.models.workspace import WorkspaceExperiment

Section = Literal["overview", "projects", "datasets", "dataset_versions", "models", "model_versions",
                  "experiments", "deployments", "alerts", "rules", "drift", "telemetry",
                  "data_quality", "model_quality", "monitoring_windows", "services"]
SECTIONS = {
    "overview": "Current counts of projects, datasets, registered models, deployments and open alerts.",
    "projects": "Project names, status and default branch. Repository content is not available.",
    "datasets": "Dataset names, format and project. No raw rows or files.",
    "dataset_versions": "Recorded versions, row/column counts and size. No raw rows or schema values.",
    "models": "Registered model names and project.",
    "model_versions": "Model versions, lifecycle stage and recorded numeric evaluation metrics.",
    "experiments": "Owned experiment index only. Live MLflow runs, parameters and artifacts are not available.",
    "deployments": "Deployment lifecycle, model version and persisted readiness with observation time.",
    "alerts": "Alert events, status, severity and recorded rule measurements within the period.",
    "rules": "Current alert conditions, enablement and evaluation windows.",
    "drift": "Recorded input drift reports and drifted feature names within the period.",
    "telemetry": "Individual request/error count samples and reported p95; not period aggregates.",
    "data_quality": "Recorded dataset quality scores, nulls and duplicates within the period.",
    "model_quality": "Ground-truth evaluation metrics, baseline and degradation decisions within the period.",
    "monitoring_windows": "Captured/sampled/labelled counts and linked evaluations for recorded windows.",
    "services": "Recorded successful service-probe latency samples only; not live status, uptime or CPU/RAM.",
}


class DashboardRead(BaseModel):
    section: Section
    query: str = Field(default="", max_length=120, description="Optional literal name search, not SQL or a URL.")
    page: int = Field(default=1, ge=1, le=100)
    page_size: int = Field(default=8, ge=1, le=20)
    days: int = Field(default=1, ge=1, le=30, description="Lookback for historical records; current inventory is not time-filtered.")
    model_config = {"extra": "forbid"}


def scalar(value):
    if isinstance(value, datetime):
        return (value.replace(tzinfo=UTC) if value.tzinfo is None else value).isoformat()
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, str):
        return value[:300]
    return value if value is None or isinstance(value, (bool, int, float)) else None


def numeric_metrics(values):
    return {str(key)[:80]: scalar(value) for key, value in list((values or {}).items())[:30]
            if isinstance(value, (int, float)) and not isinstance(value, bool)}


def source(kind, identifier, title, at, href, facts):
    clean = {key: [str(item)[:200] for item in value[:30]] if isinstance(value, list) else scalar(value)
             for key, value in facts.items()}
    clean["record_id"] = str(identifier)[:100]
    record = {"kind": kind, "title": str(title)[:160], "observed_at": scalar(at), "href": href, "facts": clean}
    digest = hashlib.sha256(json.dumps([identifier, record], sort_keys=True, allow_nan=False).encode()).hexdigest()[:24]
    return {"id": f"D{digest}", **record}


async def read_dashboard_section(db, request: DashboardRead, project_id=None):
    """Use only a session already scoped by the authenticated workspace boundary."""
    from fastapi import HTTPException
    from packages.core.security.workspace import SCOPE_KEY

    if not db.info.get(SCOPE_KEY):
        raise HTTPException(403, "A scoped workspace session is required.")
    now = datetime.now(UTC)
    since = now - timedelta(days=request.days)
    if project_id and not await db.scalar(select(Project.id).where(Project.id == project_id)):
        raise HTTPException(404, "Project not found.")
    scoped = lambda model: model.project_id == project_id if project_id else true()
    model_names = select(RegisteredModel.name).where(scoped(RegisteredModel))
    deployment_ids = select(Deployment.id).where(scoped(Deployment))
    model_history = lambda model: or_(model.deployment_id.in_(deployment_ids), and_(
        model.deployment_id.is_(None), model.model_name.in_(model_names))) if project_id else true()
    alert_scope = or_(Alert.project_id == project_id, and_(Alert.project_id.is_(None), model_history(Alert))) if project_id else true()
    rule_scope = or_(and_(AlertRule.model_name.is_(None), AlertRule.deployment_id.is_(None)),
                    model_history(AlertRule)) if project_id else true()
    section = request.section
    records = []

    async def rows(statement, name, order):
        if request.query.strip():
            statement = statement.where(name.icontains(request.query.strip(), autoescape=True))
        return (await db.execute(statement.order_by(*order).offset((request.page - 1) * request.page_size)
                                 .limit(request.page_size + 1))).all()

    def add(identifier, title, at, href, **facts):
        records.append(source(section, identifier, title, at, href, facts))

    if section == "overview":
        counts = {}
        for name, model in (("projects", Project), ("datasets", Dataset), ("models", RegisteredModel), ("deployments", Deployment)):
            condition = Project.id == project_id if project_id and model is Project else scoped(model) if model is not Project else true()
            counts[name] = await db.scalar(select(func.count()).select_from(model).where(condition))
        counts["open_alerts"] = await db.scalar(select(func.count()).select_from(Alert).where(alert_scope, Alert.status == AlertStatus.OPEN))
        if request.page == 1:
            add("overview", "Current workspace inventory", now, "/app", **counts)
    elif section == "projects":
        for (item,) in await rows(select(Project).where(Project.id == project_id if project_id else true()), Project.name, [Project.updated_at.desc(), Project.id]):
            add(item.id, item.name, item.updated_at, "/app/projects", project_id=item.id, status=item.status, default_branch=item.default_branch)
    elif section in ("datasets", "models", "experiments"):
        model = {"datasets": Dataset, "models": RegisteredModel, "experiments": WorkspaceExperiment}[section]
        for (item,) in await rows(select(model).where(scoped(model)), model.name, [model.updated_at.desc(), model.name]):
            facts = {"project_id": item.project_id}
            if section == "datasets":
                facts["format"] = item.format
            add(item.experiment_id if section == "experiments" else item.id, item.name, item.updated_at, f"/app/{section}", **facts)
    elif section in ("dataset_versions", "model_versions"):
        child, parent, foreign = (DatasetVersion, Dataset, DatasetVersion.dataset_id) if section == "dataset_versions" else (ModelVersion, RegisteredModel, ModelVersion.model_id)
        statement = select(child, parent.name).join(parent, parent.id == foreign).where(scoped(parent))
        for item, name in await rows(statement, parent.name, [child.created_at.desc(), child.id]):
            if section == "dataset_versions":
                facts = dict(version=item.version_num, rows=item.row_count, columns=item.column_count, size_bytes=item.size_bytes)
            else:
                facts = dict(version=item.version, stage=item.stage, **{f"metric_{key}": value for key, value in numeric_metrics(item.metrics).items()})
            add(item.id, name, item.created_at, "/app/datasets" if section == "dataset_versions" else "/app/models", **facts)
    elif section == "deployments":
        statement = select(Deployment, EndpointHealthState).outerjoin(EndpointHealthState, EndpointHealthState.deployment_id == Deployment.id).where(scoped(Deployment))
        for item, health in await rows(statement, Deployment.model_name, [Deployment.updated_at.desc(), Deployment.id]):
            add(item.id, item.model_name, item.updated_at, "/app/deployments", deployment_id=item.id, version=item.model_version,
                lifecycle_status=item.status, readiness=health.state if health else "unknown", readiness_checked_at=health.checked_at if health else None)
    elif section == "alerts":
        for (item,) in await rows(select(Alert).where(alert_scope, Alert.created_at >= since), Alert.title, [Alert.created_at.desc(), Alert.id]):
            details = item.details_json or {}
            measured = {key: details[key] for key in ("rule_id", "observed", "threshold", "metric", "window_seconds", "start", "end") if key in details}
            add(item.id, item.title, item.created_at, "/app/alerts", model=item.model_name, deployment_id=item.deployment_id,
                event=item.event_type, severity=item.severity, status=item.status, resolved_at=item.resolved_at, **measured)
    elif section == "rules":
        for (item,) in await rows(select(AlertRule).where(rule_scope), AlertRule.name, [AlertRule.updated_at.desc(), AlertRule.id]):
            add(item.id, item.name, item.updated_at, "/app/alerts", rule_id=item.id, metric=item.metric, operator=item.operator,
                threshold_raw=item.threshold, model=item.model_name, deployment_id=item.deployment_id, enabled=item.enabled,
                automatic=item.automatic, window_seconds=item.window_seconds)
    elif section in ("drift", "model_quality"):
        model = DriftEvaluation if section == "drift" else ModelPerformanceHistory
        for (item,) in await rows(select(model).where(model_history(model), model.created_at >= since), model.model_name, [model.created_at.desc(), model.id]):
            if section == "drift":
                facts = dict(report_id=item.id, drift_share_percent=scalar(item.drift_share * 100), status=item.drift_status, drifted_features=item.drifted_features or [])
            else:
                facts = dict(sample_count=item.sample_count, degraded=item.degraded, task_type=item.task_type,
                             **{f"metric_{key}": value for key, value in numeric_metrics(item.metrics_json).items()},
                             **{f"baseline_{key}": value for key, value in numeric_metrics(item.baseline_metrics_json).items()})
            add(item.id, item.model_name, item.created_at, "/app/monitoring", model=item.model_name, deployment_id=item.deployment_id, **facts)
    elif section in ("telemetry", "monitoring_windows"):
        model = DeploymentMetric if section == "telemetry" else MonitoringWindow
        timestamp = model.timestamp if section == "telemetry" else model.end
        statement = select(model, Deployment.model_name).join(Deployment, Deployment.id == model.deployment_id).where(scoped(Deployment), timestamp >= since)
        for item, name in await rows(statement, Deployment.model_name, [timestamp.desc(), model.id]):
            facts = dict(sample_requests=item.requests_count, sample_errors=item.error_count, reported_p95_ms=item.latency_p95_ms) if section == "telemetry" else dict(
                start=item.start, end=item.end, state=item.state, captured=item.row_count, sampled=item.sample_count,
                labels=item.label_count, drift_id=item.drift_id, performance_id=item.performance_id)
            add(item.id, name, timestamp_value(item, section), "/app/monitoring", deployment_id=item.deployment_id, **facts)
    elif section == "data_quality":
        statement = select(DataQualityReport, Dataset.name).join(Dataset, Dataset.id == DataQualityReport.dataset_id).where(scoped(Dataset), DataQualityReport.created_at >= since)
        for item, name in await rows(statement, Dataset.name, [DataQualityReport.created_at.desc(), DataQualityReport.id]):
            add(item.id, name, item.created_at, "/app/monitoring", score=item.score, status=item.status, rows=item.rows_count,
                columns=item.cols_count, null_percentage=item.null_percentage, duplicate_percentage=item.duplicate_percentage)
    elif section == "services":
        # Samples are workspace-wide and cannot be attributed to a selected project.
        if not project_id:
            for (item,) in await rows(select(ServiceHealthSample).where(ServiceHealthSample.created_at >= since), ServiceHealthSample.service, [ServiceHealthSample.created_at.desc(), ServiceHealthSample.id]):
                add(item.id, item.service, item.created_at, "/app/services", latency_ms=item.latency_ms, sample_kind="successful_probe_only")
    return {"section": section, "description": SECTIONS[section], "captured_at": scalar(now), "since": scalar(since),
            "project_id": project_id, "page": request.page, "page_size": request.page_size,
            "has_more": len(records) > request.page_size, "sources": records[:request.page_size],
            "limitation": "Service samples are workspace-wide and unavailable in a project-only context." if section == "services" and project_id else None,
            "scope": "Authenticated workspace; selected project only when set. No raw data, logs, credentials or live probes. Empty page is not proof of global absence."}


def timestamp_value(item, section):
    return item.timestamp if section == "telemetry" else item.end
