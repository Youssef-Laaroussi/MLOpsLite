"""Owner-scoped setup, evidence and delayed labels for online monitoring."""
import json
from datetime import timedelta
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select

from apps.api.dependencies import get_db
from apps.api.errors import NotFoundError
from packages.core.db.base import utc_now
from packages.core.models.dataset import DatasetVersion
from packages.core.models.deployment import Deployment
from packages.core.models.model_registry import ModelValidationReport, ModelVersion, RegisteredModel
from packages.core.models.monitoring import DriftEvaluation, ModelPerformanceHistory
from packages.core.models.online_monitoring import (
    InferenceObservation,
    MonitoringWindow,
    OnlineMonitor,
)
from packages.core.schemas.monitoring import DriftEvaluationResponse
from packages.core.schemas.online_monitoring import LabelBatch, OnlineMonitorConfig
from packages.core.security.dependencies import require_permission
from packages.core.security.rbac import Permission
from packages.monitoring.model_monitor import ModelPerformanceMonitor

router = APIRouter(prefix="/api/v1/monitoring/online", tags=["Online monitoring"])


async def owned_deployment(db, identifier):
    deployment = await db.scalar(select(Deployment).where(Deployment.id == identifier))
    if deployment is None:
        raise NotFoundError("Deployment", identifier)
    return deployment


@router.put("/{deployment_id}", dependencies=[Depends(require_permission(Permission.MONITORING_CONFIGURE))])
async def configure_monitor(deployment_id: str, payload: OnlineMonitorConfig, db=Depends(get_db)):
    deployment = await owned_deployment(db, deployment_id)
    reference = await db.scalar(select(DatasetVersion).where(DatasetVersion.id == payload.reference_version_id))
    if reference is None:
        raise NotFoundError("DatasetVersion", payload.reference_version_id)
    if not reference.s3_key or reference.row_count < payload.min_samples:
        raise HTTPException(422, "Choose a stored reference version with at least min_samples rows.")
    report = await db.scalar(select(ModelValidationReport.report).join(ModelVersion, ModelVersion.id == ModelValidationReport.version_id)
        .join(RegisteredModel, RegisteredModel.id == ModelVersion.model_id).where(
            RegisteredModel.name == deployment.model_name, ModelVersion.version == deployment.model_version,
        ).order_by(ModelValidationReport.created_at.desc()).limit(1))
    signature = (report.get("signature") or {}).get("inputs") if isinstance(report, dict) else None
    if isinstance(signature, str):
        try:
            signature = json.loads(signature)
        except ValueError:
            signature = None
    names = [item["name"] for item in signature] if isinstance(signature, list) and signature and all(
        isinstance(item, dict) and isinstance(item.get("name"), str) for item in signature) else None
    features = payload.feature_columns or names
    if not features:
        raise HTTPException(422, "No named model signature: select feature_columns explicitly, excluding target and identifiers.")
    columns = {item["name"] for item in (reference.schema_json or {}).get("columns", [])}
    if not set(features).issubset(columns):
        raise HTTPException(422, "Every selected feature must exist in the pinned reference.")
    inputs = payload.input_columns or names or features
    if names and inputs != names:
        raise HTTPException(422, "input_columns must follow the deployed model signature order.")
    settings = {**payload.model_dump(), "feature_columns": features, "input_columns": inputs}
    monitor = await db.scalar(select(OnlineMonitor).where(OnlineMonitor.deployment_id == deployment_id).with_for_update())
    if monitor is None:
        monitor = OnlineMonitor(deployment_id=deployment_id, revision=str(uuid4()), settings=settings, next_start=utc_now())
        db.add(monitor)
    elif monitor.settings != settings:
        monitor.settings, monitor.revision, monitor.next_start = settings, str(uuid4()), utc_now()
        monitor.error = None
    await db.flush()
    return {"configuration": monitor.settings, "revision": monitor.revision, "window_start": monitor.next_start}


@router.get("/{deployment_id}")
async def monitor_status(deployment_id: str, db=Depends(get_db)):
    await owned_deployment(db, deployment_id)
    monitor = await db.scalar(select(OnlineMonitor).where(OnlineMonitor.deployment_id == deployment_id))
    reference = await db.get(DatasetVersion, monitor.settings["reference_version_id"]) if monitor else None
    count = await db.scalar(select(func.count()).select_from(InferenceObservation).where(InferenceObservation.deployment_id == deployment_id))
    empty_windows = await db.scalar(select(func.sum(func.coalesce(MonitoringWindow.settings["empty_window_count"].as_integer(), 1))).where(
        MonitoringWindow.deployment_id == deployment_id, MonitoringWindow.row_count == 0,
        MonitoringWindow.state == "insufficient_data", MonitoringWindow.end >= utc_now() - timedelta(days=30),
    ))
    result = {"configuration": monitor.settings if monitor else None, "revision": monitor.revision if monitor else None,
              "window_start": monitor.next_start if monitor else None, "last_checked_at": monitor.last_checked_at if monitor else None,
              "reference_dataset_id": reference.dataset_id if reference else None,
              "error": monitor.error if monitor else None, "captured_predictions": count, "retention_days": 30,
              "empty_windows": empty_windows, "windows": []}
    rows = (await db.execute(select(MonitoringWindow, DriftEvaluation, ModelPerformanceHistory)
        .outerjoin(DriftEvaluation, MonitoringWindow.drift_id == DriftEvaluation.id)
        .outerjoin(ModelPerformanceHistory, MonitoringWindow.performance_id == ModelPerformanceHistory.id)
        .where(MonitoringWindow.deployment_id == deployment_id,
               ((MonitoringWindow.row_count > 0) | (MonitoringWindow.state == "failed")))
        .order_by(MonitoringWindow.end.desc()).limit(20))).all()
    for window, drift, performance in rows:
        drift_view = None
        if drift is not None:
            drift_view = DriftEvaluationResponse.model_validate(drift).model_dump(mode="json", by_alias=True)
            drift_view["metrics"] = {key: value for key, value in (drift.metrics_json or {}).items() if key.startswith("mlite_")}
        result["windows"].append({"id": window.id, "start": window.start, "end": window.end, "revision": window.revision,
            "state": window.state, "row_count": window.row_count, "sample_count": window.sample_count,
            "label_count": window.label_count, "min_labels": window.settings["min_labels"],
            "error": window.error, "quality_error": window.quality_error, "drift": drift_view,
            "quality": {"metrics": performance.metrics_json, "degraded": performance.degraded,
                        "context": performance.evaluation_context, "sample_count": performance.sample_count} if performance else None})
    return result


@router.get("/{deployment_id}/predictions")
async def captured_predictions(deployment_id: str, db=Depends(get_db)):
    await owned_deployment(db, deployment_id)
    rows = (await db.scalars(select(InferenceObservation).where(InferenceObservation.deployment_id == deployment_id)
                            .order_by(InferenceObservation.created_at.desc()).limit(50))).all()
    return [{"prediction_id": row.id, "prediction": row.prediction, "ground_truth": row.ground_truth,
             "labelled_at": row.labelled_at, "created_at": row.created_at} for row in rows]


@router.post("/{deployment_id}/labels", dependencies=[Depends(require_permission(Permission.MONITORING_CONFIGURE))])
async def ingest_labels(deployment_id: str, payload: LabelBatch, db=Depends(get_db)):
    await owned_deployment(db, deployment_id)
    monitor = ModelPerformanceMonitor(db)
    for label in payload.labels:
        if label.dataset_version_id is not None:
            reference = await db.scalar(select(DatasetVersion).where(DatasetVersion.id == label.dataset_version_id))
            if reference is None:
                raise NotFoundError("DatasetVersion", label.dataset_version_id)
        await monitor.ingest_feedback(deployment_id=deployment_id, **label.model_dump())
    return {"matched_labels": len(payload.labels), "status": "accepted", "quality_evaluation": "background_closed_windows"}
