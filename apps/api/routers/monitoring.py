"""Monitoring and observability REST endpoints (Issues #18, #19, #20)."""

import asyncio
import io
import json
import logging
from datetime import UTC, datetime, timedelta
from html import escape
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import HTMLResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.api.config import Settings
from apps.api.dependencies import get_app_settings, get_db
from apps.api.errors import NotFoundError
from packages.core.models.dataset import DatasetVersion
from packages.core.models.deployment import Deployment, DeploymentMetric, DeploymentStatus
from packages.core.models.model_registry import RegisteredModel
from packages.core.models.monitoring import (
    DataQualityReport,
    DriftEvaluation,
    ModelPerformanceHistory,
)
from packages.core.models.online_monitoring import InferenceObservation
from packages.core.schemas.monitoring import (
    DataQualityReportResponse,
    DriftCheckRequest,
    DriftEvaluationResponse,
    ModelPerformanceResponse,
    MonitoringSummaryResponse,
    TelemetryMetricPoint,
)
from packages.core.security.dependencies import require_permission
from packages.core.security.rbac import Permission
from packages.core.security.workspace_dependencies import get_workspace_db
from packages.core.storage.client import get_storage_client
from packages.monitoring.drift_detector import DataDriftDetector

router = APIRouter(prefix="/api/v1/monitoring", tags=["Monitoring"])
logger = logging.getLogger("mlite.monitoring")


@router.get("/data-health")
async def get_data_health(days: int = Query(14, ge=1, le=90), timezone: str = Query("UTC", max_length=64),
                          project_id: str | None = Query(None, max_length=36), db: AsyncSession = Depends(get_workspace_db)):
    """Dataset freshness and row validation pass rates from scoped, versioned evidence."""
    from packages.monitoring.data_health import data_health

    return await data_health(db, days, timezone, project_id)


@router.get("/endpoints/health")
async def get_endpoint_health(db: AsyncSession = Depends(get_workspace_db), settings: Settings = Depends(get_app_settings)):
    """Read persisted readiness; dashboard requests never trigger probes."""
    from packages.monitoring.endpoint_health import endpoint_health_snapshot

    return await endpoint_health_snapshot(db, settings)


async def _require_model(db, name):
    if await db.scalar(select(RegisteredModel.id).where(RegisteredModel.name == name)) is None:
        raise NotFoundError("Model", name)


async def _load_dataframe_from_dataset(dataset_id: str, db: AsyncSession, limit: int = 5000) -> pd.DataFrame:
    """Download and parse a real dataset file from MinIO storage into a pandas DataFrame."""
    # Find dataset version
    query = (
        select(DatasetVersion)
        .where(DatasetVersion.dataset_id == dataset_id)
        .order_by(DatasetVersion.version_num.desc())
        .limit(1)
    )
    res = await db.execute(query)
    version = res.scalar_one_or_none()
    if not version or not version.s3_key:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No dataset file found in storage for dataset_id: {dataset_id}",
        )

    def read_dataset() -> pd.DataFrame:
        storage = get_storage_client()
        location = version.s3_key
        if location.startswith("s3://"):
            bucket, _, key = location[5:].partition("/")
        else:
            bucket, key = storage.default_bucket, location
        body = storage._s3.get_object(Bucket=bucket, Key=key)["Body"]
        try:
            content = io.BytesIO(body.read())
        finally:
            body.close()
        if key.lower().endswith((".parquet", ".pq")):
            return pd.read_parquet(content).head(limit)
        if key.lower().endswith((".json", ".jsonl")):
            return pd.read_json(content, lines=key.lower().endswith(".jsonl")).head(limit)
        return pd.read_csv(content, nrows=limit, float_precision="round_trip")

    try:
        frame = await asyncio.to_thread(read_dataset)
        frame.attrs["mlite_version"] = {"dataset_id": dataset_id, "version_id": version.id,
                                       "version": version.version_num, "sha256": version.hash_sha256}
        return frame
    except Exception as exc:
        logger.warning("Could not read dataset %s: %s", dataset_id, type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Could not read dataset {dataset_id} from storage.",
        ) from exc


@router.get("/traffic/history")
async def get_traffic_history(
    deployment_ids: list[str] = Query(..., min_length=1, max_length=500),
    days: int = Query(14, ge=1, le=90),
    timezone: str = Query("UTC", max_length=64),
    db: AsyncSession = Depends(get_db),
):
    from packages.monitoring.traffic import traffic_history
    return await traffic_history(db, deployment_ids, days, timezone)


@router.get("/", status_code=status.HTTP_200_OK)
async def list_monitoring(
    db: AsyncSession = Depends(get_db),
) -> Any:
    """List monitoring evaluation reports summary."""
    query = select(DriftEvaluation).order_by(DriftEvaluation.created_at.desc()).limit(20)
    result = await db.execute(query)
    reports = list(result.scalars().all())
    return {
        "reports": [
            {
                "id": r.id,
                "model_name": r.model_name,
                "drift_share": r.drift_share,
                "drift_status": r.drift_status.value
                if hasattr(r.drift_status, "value")
                else str(r.drift_status),
                "created_at": r.created_at,
            }
            for r in reports
        ],
        "total": len(reports),
    }


@router.get("/summary", response_model=MonitoringSummaryResponse)
async def get_monitoring_summary(
    model_name: str | None = Query(None, description="Model to inspect"),
    drift_days: int | None = Query(None, ge=1, le=90),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Consolidated real monitoring dashboard metrics from PostgreSQL, MinIO, and Evidently."""
    # 1. Available models in registry
    models_res = await db.execute(select(RegisteredModel.name).order_by(RegisteredModel.name))
    available_models = [name for (name,) in models_res.all()]
    if model_name is not None and model_name not in available_models:
        raise NotFoundError("Model", model_name)

    active_model = model_name or (available_models[0] if available_models else "default-model")

    # 2. Latest drift evaluations
    drift_q = (
        select(DriftEvaluation)
        .where(DriftEvaluation.model_name == active_model)
        .order_by(DriftEvaluation.created_at.desc())
    )
    if drift_days is not None:
        drift_q = drift_q.where(DriftEvaluation.created_at >= datetime.now(UTC) - timedelta(days=drift_days)).limit(1001)
    else:
        drift_q = drift_q.limit(10)
    drift_res = await db.execute(drift_q)
    drift_history_models = list(drift_res.scalars().all())
    latest_drift = drift_history_models[0] if drift_history_models else None

    # 3. Active deployments for this model
    dep_count_q = select(func.count(Deployment.id)).where(
        Deployment.model_name == active_model,
        Deployment.status == DeploymentStatus.RUNNING,
    )
    active_deps_res = await db.execute(dep_count_q)
    active_deployments = active_deps_res.scalar() or 0

    # 4. Telemetry metrics from deployment_metrics
    telemetry_q = (
        select(DeploymentMetric)
        .join(Deployment, DeploymentMetric.deployment_id == Deployment.id)
        .where(Deployment.model_name == active_model, DeploymentMetric.requests_count > 0)
        .order_by(DeploymentMetric.timestamp.desc())
        .limit(15)
    )
    tel_res = await db.execute(telemetry_q)
    raw_telemetry = list(tel_res.scalars().all())
    telemetry_points = [
        TelemetryMetricPoint(
            time=m.timestamp.strftime("%b %d, %H:%M UTC") if m.timestamp else "--",
            p50=round(m.latency_p50_ms, 3) if m.latency_p50_ms is not None else None,
            p95=round(m.latency_p95_ms, 3) if m.latency_p95_ms is not None else None,
            p99=None,
            requests=m.requests_count or 0,
            errors=m.error_count or 0,
        )
        for m in reversed(raw_telemetry)
    ]

    # 5. Captured successful predictions within the capture retention period.
    pred_count_q = (
        select(func.count(InferenceObservation.id))
        .join(Deployment, InferenceObservation.deployment_id == Deployment.id)
        .where(Deployment.model_name == active_model)
    )
    pred_count_res = await db.execute(pred_count_q)
    total_predictions = pred_count_res.scalar() or 0

    # 6. Latest Data Quality report
    quality_q = select(DataQualityReport).order_by(DataQualityReport.created_at.desc()).limit(1)
    quality_res = await db.execute(quality_q)
    latest_quality = quality_res.scalar_one_or_none()

    return MonitoringSummaryResponse(
        model_name=active_model,
        models_available=available_models,
        latest_drift=DriftEvaluationResponse.model_validate(latest_drift) if latest_drift else None,
        drift_history=[DriftEvaluationResponse.model_validate(d) for d in drift_history_models[:1000]],
        drift_history_truncated=len(drift_history_models) > 1000,
        telemetry=telemetry_points,
        active_deployments=active_deployments,
        total_predictions=total_predictions,
        latest_quality=DataQualityReportResponse.model_validate(latest_quality) if latest_quality else None,
    )


@router.post(
    "/drift/check", response_model=DriftEvaluationResponse, status_code=status.HTTP_201_CREATED
, dependencies=[Depends(require_permission(Permission.MONITORING_CONFIGURE))])
async def trigger_drift_check(
    payload: DriftCheckRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Compare the latest versions of two explicitly selected datasets."""
    await _require_model(db, payload.model_name)
    deployment = None
    if payload.deployment_id:
        deployment = await db.scalar(select(Deployment).where(Deployment.id == payload.deployment_id))
        if deployment is None:
            raise NotFoundError("Deployment", payload.deployment_id)
        if deployment.model_name != payload.model_name:
            raise HTTPException(422, "Choose a deployment of the selected model.")
    ref_df = await _load_dataframe_from_dataset(payload.reference_dataset_id, db, limit=payload.sample_limit)
    curr_df = (
        ref_df.copy()
        if payload.current_dataset_id == payload.reference_dataset_id
        else await _load_dataframe_from_dataset(payload.current_dataset_id, db, limit=payload.sample_limit)
    )
    if ref_df.empty or curr_df.empty:
        raise HTTPException(422, "Both datasets must contain rows. Upload non-empty datasets to run drift evaluation.")
    if not set(ref_df.columns).intersection(curr_df.columns):
        raise HTTPException(422, "These datasets have no shared columns. Choose reference and current data with the same model input features.")

    from packages.core.models.model_registry import ModelValidationReport, ModelVersion
    from packages.monitoring.evidently_engine import DriftEngineUnavailable

    selected = payload.feature_columns
    selection = "selected columns" if selected else "all shared dataset columns (no recorded model signature)"
    if selected is None:
        signature_query = select(ModelValidationReport.report).join(
            ModelVersion, ModelVersion.id == ModelValidationReport.version_id,
        ).join(RegisteredModel, RegisteredModel.id == ModelVersion.model_id).where(
            RegisteredModel.name == payload.model_name,
        )
        if deployment is not None:
            signature_query = signature_query.where(ModelVersion.version == deployment.model_version)
        signature_report = await db.scalar(signature_query.order_by(ModelVersion.version.desc(), ModelValidationReport.created_at.desc()).limit(1))
        if isinstance(signature_report, dict):
            signature = (signature_report.get("signature") or {}).get("inputs")
            if isinstance(signature, str):
                try:
                    signature = json.loads(signature)
                except json.JSONDecodeError as exc:
                    raise HTTPException(422, "The recorded input signature is invalid. Select feature columns explicitly.") from exc
            if isinstance(signature, list) and signature and all(isinstance(item.get("name"), str) for item in signature):
                selected = [item["name"] for item in signature]
                selection = "registered model input signature"
    selected = selected or [name for name in ref_df.columns if name in curr_df.columns]
    if len(selected) != len(set(selected)) or any(name not in ref_df or name not in curr_df for name in selected):
        raise HTTPException(422, "Each selected model feature must exist in both datasets, without duplicates.")
    context = {"reference": ref_df.attrs.get("mlite_version"), "current": curr_df.attrs.get("mlite_version"),
               "feature_selection": selection, "columns": selected, "sample_limit": payload.sample_limit,
               "sampling": "first rows, up to sample_limit", "deployment_id": payload.deployment_id,
               "model_version": deployment.model_version if deployment else None}
    detector = DataDriftDetector(session=db, default_drift_threshold=payload.drift_threshold)
    try:
        eval_record = await detector.evaluate_drift(
            model_name=payload.model_name,
            reference_df=ref_df[selected],
            current_df=curr_df[selected],
            deployment_id=payload.deployment_id,
            run_id=f"eval-{uuid4().hex}",
            evaluation_context=context,
        )
    except DriftEngineUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except (ValueError, KeyError, TypeError) as exc:
        raise HTTPException(422, "Evidently could not evaluate these features. Check column types and non-missing sample counts.") from exc
    return eval_record


@router.get("/drift/{model_name}", response_model=list[DriftEvaluationResponse])
async def get_drift_evaluations(
    model_name: str,
    limit: int = Query(10, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Fetch historical drift evaluations for a specific model."""
    detector = DataDriftDetector(session=db)
    evals = await detector.get_latest_evaluations(model_name=model_name, limit=limit)
    return evals


@router.get("/performance/{model_name}", response_model=list[ModelPerformanceResponse])
async def get_performance_history(
    model_name: str,
    limit: int = Query(10, ge=1, le=100),
    days: int | None = Query(None, ge=1, le=90),
    timezone: str = Query("UTC", max_length=64),
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Fetch recent model performance metric evaluations and degradation status."""
    query = (
        select(ModelPerformanceHistory)
        .where(ModelPerformanceHistory.model_name == model_name)
        .order_by(ModelPerformanceHistory.created_at.desc())
    )
    if days is not None:
        try:
            zone = ZoneInfo(timezone)
        except (KeyError, ValueError) as exc:
            raise HTTPException(422, "Unknown IANA timezone.") from exc
        now = datetime.now(UTC)
        start = (now.astimezone(zone) - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
        query = query.where(ModelPerformanceHistory.created_at >= start.astimezone(UTC), ModelPerformanceHistory.created_at <= now)
    else:
        query = query.limit(limit)
    result = await db.execute(query)
    records = list(result.scalars().all())

    return [
        {
            "id": r.id,
            "model_name": r.model_name,
            "deployment_id": r.deployment_id,
            "task_type": r.task_type,
            "model_version": r.model_version, "dataset_version_id": r.dataset_version_id,
            "evaluation_context": r.evaluation_context,
            "sample_count": r.sample_count,
            "metrics": r.metrics_json,
            "baseline_metrics": r.baseline_metrics_json,
            "degraded": r.degraded,
            "created_at": r.created_at,
        }
        for r in records
    ]


@router.get("/reports/{report_id}/html", response_class=HTMLResponse)
async def get_html_report(
    report_id: str,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Serve standalone interactive Evidently HTML evaluation report from MinIO or DB."""
    query = select(DriftEvaluation).where(DriftEvaluation.id == report_id)
    result = await db.execute(query)
    eval_rec = result.scalar_one_or_none()

    if eval_rec is None:
        raise NotFoundError("Drift Report", report_id)

    # Try downloading real HTML artifact from MinIO
    if eval_rec.html_report_path and eval_rec.html_report_path.startswith("s3://"):
        try:
            parts = eval_rec.html_report_path.replace("s3://", "").split("/", 1)
            bucket = parts[0]
            s3_key = parts[1]
            storage = get_storage_client()
            obj = storage._s3.get_object(Bucket=bucket, Key=s3_key)
            html_bytes = obj["Body"].read()
            return HTMLResponse(content=html_bytes.decode("utf-8", errors="replace"))
        except Exception as exc:
            logger.warning(f"Could not retrieve Evidently HTML from MinIO: {exc}")

    html_content = f"""<!DOCTYPE html>
<html>
<head>
  <title>MLOpsLite Evidently Drift Report - {escape(eval_rec.model_name)}</title>
  <style>
    body {{ font-family: -apple-system, sans-serif; background: #0f172a; color: #f8fafc; padding: 40px; }}
    .card {{ background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 24px; max-width: 800px; margin: 0 auto; }}
    h1 {{ color: #38bdf8; margin-top: 0; }}
    .badge {{ display: inline-block; padding: 4px 12px; border-radius: 9999px; font-weight: bold; background: #0284c7; color: white; }}
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">{eval_rec.drift_status.value} DRIFT</div>
    <h1>Data Drift Report: {escape(eval_rec.model_name)}</h1>
    <p>Drift Share: <strong>{eval_rec.drift_share:.2%}</strong></p>
    <p>Drifted Features: <strong>{escape(", ".join(eval_rec.drifted_features or ["None"]))}</strong></p>
    <p>Generated At: {eval_rec.created_at.isoformat()}</p>
  </div>
</body>
</html>"""
    return HTMLResponse(content=html_content)

