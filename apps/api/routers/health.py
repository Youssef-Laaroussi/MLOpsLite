"""Health-check and system status endpoints."""

import asyncio
import logging
import math
import shutil
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.api.config import Settings
from apps.api.dependencies import get_app_settings, get_db
from packages.core.models.alert import Alert, AlertStatus
from packages.core.models.dataset import Dataset
from packages.core.models.deployment import Deployment, DeploymentMetric, DeploymentStatus
from packages.core.models.model_registry import ModelStage, ModelVersion, RegisteredModel
from packages.core.models.monitoring import DriftEvaluation
from packages.core.models.project import Project
from packages.core.models.user import User
from packages.core.security.dependencies import get_current_user
from packages.core.security.workspace_dependencies import get_workspace_db

router = APIRouter(prefix="/api/v1", tags=["System"])

logger = logging.getLogger("mlite.api")


def _cpu_times() -> tuple[int, int]:
    with Path("/proc/stat").open() as stream:
        fields = list(map(int, stream.readline().split()[1:9]))
    return sum(fields), sum(fields[3:5])


async def _infrastructure_utilization() -> dict[str, float | None]:
    values: dict[str, float | None] = dict.fromkeys(("cpu", "memory", "storage"))
    try:
        start_total, start_idle = _cpu_times()
        await asyncio.sleep(0.1)
        total, idle = _cpu_times()
        if total > start_total:
            values["cpu"] = round(100 * (1 - (idle - start_idle) / (total - start_total)), 1)
    except (OSError, ValueError):
        pass
    try:
        memory = {}
        for line in Path("/proc/meminfo").read_text().splitlines():
            key, _, value = line.partition(":")
            if key in ("MemTotal", "MemAvailable"):
                memory[key] = int(value.split()[0])
        values["memory"] = round(100 * (1 - memory["MemAvailable"] / memory["MemTotal"]), 1)
    except (OSError, ValueError, KeyError, ZeroDivisionError):
        pass
    try:
        disk = shutil.disk_usage("/")
        values["storage"] = round(100 * disk.used / disk.total, 1)
    except (OSError, ZeroDivisionError):
        pass
    return values


def _score(metrics: dict, *names: str) -> float | None:
    for name in names:
        value = metrics.get(name)
        if isinstance(value, (int, float)) and 0 <= value <= 1:
            return value
    return None


@router.get("/health")
async def health_check(
    settings: Settings = Depends(get_app_settings),
) -> dict[str, Any]:
    """Liveness probe – returns service status, version, and server time."""
    return {
        "status": "healthy",
        "version": settings.app_version,
        "timestamp": datetime.now(UTC).isoformat(),
    }


@router.get("/health/stats")
async def get_system_stats(
    time_range: str = Query("all", description="all | 30d | 7d"),
    settings: Settings = Depends(get_app_settings),
    db: AsyncSession = Depends(get_workspace_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Return current inventory; time_range applies only to scores and observations."""
    if time_range not in ("all", "30d", "7d"):
        time_range = "all"

    cutoff = None
    if time_range == "7d":
        cutoff = datetime.now(UTC) - timedelta(days=7)
    elif time_range == "30d":
        cutoff = datetime.now(UTC) - timedelta(days=30)

    try:
        # 1. Projects count
        proj_q = select(func.count(Project.id))
        proj_res = await db.execute(proj_q)
        projects_count = proj_res.scalar() or 0

        # 2. Registered models count
        model_q = select(func.count(RegisteredModel.id))
        model_res = await db.execute(model_q)
        models_count = model_res.scalar() or 0

        # 3. Model stages breakdown
        stage_q = select(ModelVersion.stage, func.count(ModelVersion.id))
        stage_q = stage_q.group_by(ModelVersion.stage)
        stage_res = await db.execute(stage_q)
        stage_counts = {str(stage.value if hasattr(stage, "value") else stage): count for stage, count in stage_res.all()}

        # 4. Active deployments count
        dep_q = select(func.count(Deployment.id)).where(Deployment.status == DeploymentStatus.RUNNING)
        dep_res = await db.execute(dep_q)
        active_deployments = dep_res.scalar() or 0

        # 5. Datasets count
        ds_q = select(func.count(Dataset.id))
        ds_res = await db.execute(ds_q)
        datasets_count = ds_res.scalar() or 0

        # 6. Active alerts count
        alert_q = select(func.count(Alert.id)).where(Alert.status.in_([AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED]))
        alert_res = await db.execute(alert_q)
        alerts_count = alert_res.scalar() or 0

        # 7. Experiments count from MLflow
        experiments_count = 0
        try:
            from packages.tracking.mlflow_client import MLiteMLflowManager
            manager = MLiteMLflowManager(tracking_uri=settings.mlflow_tracking_uri)
            from packages.tracking.workspace import visible_experiments
            exps = await visible_experiments(manager.client, db, current_user.id)
            experiments_count = len(exps)
        except Exception:
            experiments_count = 0

        # 8. Real Funnel data
        funnel = [
            {"name": "Datasets ingested", "value": datasets_count},
            {"name": "Experiments run", "value": experiments_count},
            {"name": "Models registered", "value": models_count},
            {"name": "Candidates & Staged", "value": stage_counts.get("CANDIDATE", 0) + stage_counts.get("STAGING", 0)},
            {"name": "In production", "value": stage_counts.get("PRODUCTION", 0)},
        ]

        # 9. Real benchmarks from ModelVersion
        bm_q = (
            select(ModelVersion, RegisteredModel.name, Project.id, Project.name)
            .join(RegisteredModel, ModelVersion.model_id == RegisteredModel.id)
            .outerjoin(Project, RegisteredModel.project_id == Project.id)
            .where(ModelVersion.stage.in_([ModelStage.PRODUCTION, ModelStage.STAGING, ModelStage.CANDIDATE, ModelStage.DEVELOPMENT]))
        )
        if cutoff:
            bm_q = bm_q.where(ModelVersion.created_at >= cutoff)
        bm_q = bm_q.order_by(ModelVersion.created_at.desc())
        bm_res = await db.execute(bm_q)
        benchmarks = []
        for mv, model_name, project_id, project_name in bm_res.all():
            m_dict = {key: value for key, value in (mv.metrics or {}).items()
                      if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)}
            auc_val = _score(m_dict, "auc", "roc_auc")
            f1_val = _score(m_dict, "f1", "f1_score")
            accuracy = _score(m_dict, "accuracy")
            benchmarks.append({
                "model": f"{model_name} v{mv.version}",
                "full_name": f"{model_name} (v{mv.version})",
                "project_id": project_id,
                "project_name": project_name,
                "stage": mv.stage.value if hasattr(mv.stage, "value") else str(mv.stage),
                "auc": auc_val,
                "f1": f1_val,
                "accuracy": accuracy,
                "metrics": m_dict,
                "has_metrics": bool(m_dict),
            })

        # 10. Real Latency Telemetry from DeploymentMetric (no fake p99 multiplier)
        lat_q = select(DeploymentMetric).where(DeploymentMetric.requests_count > 0)
        if cutoff:
            lat_q = lat_q.where(DeploymentMetric.timestamp >= cutoff)
        lat_q = lat_q.order_by(DeploymentMetric.timestamp.desc()).limit(10)
        lat_res = await db.execute(lat_q)
        raw_lat = list(lat_res.scalars().all())
        latency_telemetry = [
            {
                "time": m.timestamp.strftime("%H:%M") if m.timestamp else "--",
                "p50": round(m.latency_p50_ms, 3) if m.latency_p50_ms is not None else None,
                "p95": round(m.latency_p95_ms, 3) if m.latency_p95_ms is not None else None,
                "p99": None,
                "reqs": m.requests_count or 0,
            }
            for m in reversed(raw_lat)
        ]

        # 11. Real Drift Evaluations
        drift_q = select(DriftEvaluation)
        if cutoff:
            drift_q = drift_q.where(DriftEvaluation.created_at >= cutoff)
        drift_q = drift_q.order_by(DriftEvaluation.created_at.desc()).limit(10)
        drift_res = await db.execute(drift_q)
        raw_drift = list(drift_res.scalars().all())
        drift_trajectory = [
            {
                "id": d.id,
                "date": d.created_at.strftime("%b %d, %H:%M UTC") if d.created_at else "--",
                "model_name": d.model_name,
                "drift_share": round(d.drift_share, 3),
                "drift_status": d.drift_status.value if hasattr(d.drift_status, "value") else str(d.drift_status),
            }
            for d in reversed(raw_drift)
        ]

        return {
            "projects_count": projects_count,
            "models_count": models_count,
            "datasets_count": datasets_count,
            "experiments_count": experiments_count,
            "active_deployments": active_deployments,
            "alerts_count": alerts_count,
            "stages": {
                "production": stage_counts.get("PRODUCTION", 0),
                "candidate": stage_counts.get("CANDIDATE", 0),
                "staging": stage_counts.get("STAGING", 0),
                "development": stage_counts.get("DEVELOPMENT", 0),
                "archived": stage_counts.get("ARCHIVED", 0),
            },
            "funnel": funnel,
            "benchmarks": benchmarks,
            "latency_telemetry": latency_telemetry,
            "drift_trajectory": drift_trajectory,
            "system_healthy": True,
            "infrastructure": await _infrastructure_utilization(),
            "time_range": time_range,
            "timestamp": datetime.now(UTC).isoformat(),
        }
    except Exception as e:
        logger.error(f"Error computing system stats: {e}")
        return {
            "projects_count": 0,
            "models_count": 0,
            "datasets_count": 0,
            "experiments_count": 0,
            "active_deployments": 0,
            "alerts_count": 0,
            "stages": {"production": 0, "candidate": 0, "staging": 0, "development": 0, "archived": 0},
            "funnel": [],
            "benchmarks": [],
            "latency_telemetry": [],
            "drift_trajectory": [],
            "system_healthy": False,
            "error": str(e),
        }


@router.get("/health/services")
async def check_services(
    settings: Settings = Depends(get_app_settings),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> list[dict[str, Any]]:
    """Live connectivity and latency check across all MLOps subsystems."""
    services = []

    # 1. Database (PostgreSQL/SQLite)
    t0 = time.perf_counter()
    db_ok = False
    try:
        await db.execute(select(1))
        db_ok = True
    except Exception:
        pass
    db_lat = round((time.perf_counter() - t0) * 1000, 1)
    database_backend = settings.database_url.split(":", 1)[0].split("+", 1)[0]
    services.append({
        "name": {"postgresql": "PostgreSQL Database", "sqlite": "SQLite Database"}.get(database_backend, "Database"),
        "status": "online" if db_ok else "offline",
        "latency": f"{db_lat}ms",
        "uptime": "Operational" if db_ok else "Offline",
    })

    # 2. MLflow Tracking Server
    t0 = time.perf_counter()
    mlflow_ok = False
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            resp = await client.get(f"{settings.mlflow_tracking_uri.rstrip('/')}/health")
            if resp.status_code == 200:
                mlflow_ok = True
    except Exception:
        pass
    mlflow_lat = round((time.perf_counter() - t0) * 1000, 1)
    services.append({
        "name": "MLflow Tracking Server",
        "status": "online" if mlflow_ok else "offline",
        "latency": f"{mlflow_lat}ms",
        "uptime": "Operational" if mlflow_ok else "Offline",
    })

    # 3. MinIO S3 Object Storage
    t0 = time.perf_counter()
    minio_ok = False
    minio_url = getattr(settings, "minio_endpoint", "http://localhost:9000")
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            resp = await client.get(f"{minio_url.rstrip('/')}/minio/health/live")
            if resp.status_code == 200:
                minio_ok = True
    except Exception:
        pass
    minio_lat = round((time.perf_counter() - t0) * 1000, 1)
    services.append({
        "name": "MinIO S3 Artifact Store",
        "status": "online" if minio_ok else "offline",
        "latency": f"{minio_lat}ms",
        "uptime": "Operational" if minio_ok else "Offline",
    })

    # 4. Model Serving (Docker Engine)
    t0 = time.perf_counter()
    docker_ok = False
    try:
        import docker
        client = docker.from_env()
        docker_ok = client.ping()
    except Exception:
        pass
    docker_lat = round((time.perf_counter() - t0) * 1000, 1)
    services.append({
        "name": "Model Serving (Docker Engine)",
        "status": "online" if docker_ok else "offline",
        "latency": f"{docker_lat}ms",
        "uptime": "Operational" if docker_ok else "Offline",
    })

    return services


@router.get("/ready")
async def readiness_check(
    settings: Settings = Depends(get_app_settings),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Readiness probe – checks dependent subsystems."""
    checks: dict[str, str] = {
        "database": "error",
        "storage": "error",
        "tracking": "error",
    }
    # 1. Database
    try:
        await db.execute(select(1))
        checks["database"] = "ok"
    except Exception as exc:
        logger.warning("Database probe failed during readiness check: %s", exc)

    # 2. Storage (MinIO)
    minio_url = getattr(settings, "minio_endpoint", "http://localhost:9000")
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            resp = await client.get(f"{minio_url.rstrip('/')}/minio/health/live")
            if resp.status_code == 200:
                checks["storage"] = "ok"
    except Exception as exc:
        logger.warning("Storage probe failed during readiness check: %s", exc)

    # 3. Tracking (MLflow)
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            resp = await client.get(f"{settings.mlflow_tracking_uri.rstrip('/')}/health")
            if resp.status_code == 200:
                checks["tracking"] = "ok"
    except Exception as exc:
        logger.warning("Tracking probe failed during readiness check: %s", exc)

    overall = all(v == "ok" for v in checks.values())
    return {
        "status": "ready" if overall else "degraded",
        "checks": checks,
        "timestamp": datetime.now(UTC).isoformat(),
    }


@router.get("/info")
async def app_info(
    settings: Settings = Depends(get_app_settings),
) -> dict[str, Any]:
    """Return application metadata and configuration summary."""
    return {
        "name": settings.app_name,
        "version": settings.app_version,
        "debug": settings.debug,
        "docs_url": "/docs",
        "redoc_url": "/redoc",
    }



@router.get("/settings/about")
async def get_about_information(
    settings: Settings = Depends(get_app_settings),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Report installed API runtime versions without exposing connection details."""
    import platform
    from importlib.metadata import PackageNotFoundError, version

    def installed(distribution: str) -> str | None:
        try:
            return version(distribution)
        except PackageNotFoundError:
            return None

    dialect = db.bind.dialect if db.bind is not None else None
    name = getattr(dialect, "name", None)
    database = {"postgresql": "PostgreSQL", "sqlite": "SQLite"}.get(name, name)
    server_version = getattr(dialect, "server_version_info", None)
    if database and server_version:
        database += " " + ".".join(map(str, server_version))
    return {
        "version": settings.app_version,
        "python": platform.python_version(),
        "fastapi": installed("fastapi"),
        "database": database,
        "mlflow": installed("mlflow"),
        "dvc": installed("dvc"),
        "runtime": "Docker" if Path("/.dockerenv").exists() else platform.system(),
    }
