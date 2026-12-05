"""Closed inference windows, real Evidently reports and delayed-label quality.

API capture and background analysis are separate. PostgreSQL row locks and unique
window keys prevent duplicate work across workers; state survives API restarts.
"""
import asyncio
import hashlib
import io
import logging
from datetime import UTC, datetime, timedelta

import pandas as pd
from sqlalchemy import delete, exists, func, select

from packages.core.models.dataset import DatasetVersion
from packages.core.models.deployment import Deployment
from packages.core.models.model_registry import ModelVersion, RegisteredModel
from packages.core.models.monitoring import ModelPerformanceHistory
from packages.core.models.online_monitoring import (
    InferenceObservation,
    MonitoringWindow,
    OnlineMonitor,
)
from packages.core.storage.client import get_storage_client
from packages.monitoring.drift_detector import DataDriftDetector
from packages.monitoring.model_monitor import ModelPerformanceMonitor

logger = logging.getLogger(__name__)


def utc(value):
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


async def reference_frame(db, version_id, maximum):
    version = await db.get(DatasetVersion, version_id)
    if version is None or not version.s3_key:
        raise ValueError("Pinned reference version is no longer available.")

    def read():
        storage = get_storage_client()
        location = version.s3_key
        bucket, _, key = location[5:].partition("/") if location.startswith("s3://") else (storage.default_bucket, "", location)
        body = storage._s3.get_object(Bucket=bucket, Key=key)["Body"]
        try:
            content = body.read()
        finally:
            body.close()
        if hashlib.sha256(content).hexdigest() != version.hash_sha256:
            raise ValueError("Reference bytes do not match the pinned SHA-256.")
        source = io.BytesIO(content)
        if key.lower().endswith((".parquet", ".pq")):
            frame = pd.read_parquet(source)
        elif key.lower().endswith((".json", ".jsonl")):
            frame = pd.read_json(source, lines=key.lower().endswith(".jsonl"))
        else:
            frame = pd.read_csv(source, float_precision="round_trip")
        return frame.sample(n=min(len(frame), maximum), random_state=0)

    frame = await asyncio.to_thread(read)
    return frame, {"version_id": version.id, "dataset_id": version.dataset_id,
                   "version": version.version_num, "sha256": version.hash_sha256,
                   "csv_float_precision": "round_trip"}


def quality_metrics(task, labels, predictions):
    """Use the installed Evidently metric API, not a substitute score calculator."""
    from evidently.legacy.metrics import ClassificationQualityMetric, RegressionQualityMetric
    from evidently.legacy.pipeline.column_mapping import ColumnMapping
    from evidently.legacy.report import Report

    frame = pd.DataFrame({"target": labels, "prediction": predictions})
    metric = ClassificationQualityMetric() if task == "classification" else RegressionQualityMetric()
    report = Report(metrics=[metric])
    report.run(reference_data=None, current_data=frame, column_mapping=ColumnMapping(
        target="target", prediction="prediction", task=task, numerical_features=[], categorical_features=[],
    ))
    result = report.as_dict()["metrics"][0]["result"]["current"]
    names = {name: name for name in ("accuracy", "precision", "recall", "f1")} if task == "classification" else {
        "mae": "mean_abs_error", "rmse": "rmse", "r2": "r2_score"}
    metrics = {name: float(result[key]) for name, key in names.items() if result.get(key) is not None}
    import math
    if not metrics or not all(math.isfinite(value) for value in metrics.values()):
        raise ValueError("Evidently did not return finite quality measurements.")
    return metrics


def context(window):
    return {"source": "inference_window", "window_id": window.id, "start": utc(window.start).isoformat(),
            "end": utc(window.end).isoformat(), "revision": window.revision,
            "sampling": "deterministic uniform sample by random prediction UUID", "total_rows": window.row_count,
            "sample_rows": window.sample_count}


async def evaluate_window(db, deployment, window):
    cfg = window.settings
    condition = (InferenceObservation.deployment_id == deployment.id,
                 InferenceObservation.created_at >= window.start, InferenceObservation.created_at < window.end)
    window.row_count = await db.scalar(select(func.count()).select_from(InferenceObservation).where(*condition)) or 0
    rows = (await db.scalars(select(InferenceObservation).where(*condition)
                            .order_by(InferenceObservation.id).limit(cfg["max_samples"]))).all()
    valid = [row for row in rows if row.inputs is not None and all(name in row.inputs for name in cfg["feature_columns"])]
    window.sample_count = len(valid)
    if len(valid) < cfg["min_samples"]:
        window.state = "insufficient_data"
        window.error = f"Need {cfg['min_samples']} usable rows; got {len(valid)} from {window.row_count} captured predictions."
        return
    reference, identity = await reference_frame(db, cfg["reference_version_id"], cfg["max_samples"])
    columns = cfg["feature_columns"]
    if len(reference) < cfg["min_samples"] or any(name not in reference for name in columns):
        raise ValueError("The pinned reference has too few rows or lacks selected features.")
    current = pd.DataFrame([row.inputs for row in valid], columns=columns)
    evaluation = await DataDriftDetector(db, default_drift_threshold=cfg["drift_threshold"]).evaluate_drift(
        model_name=deployment.model_name, deployment_id=deployment.id,
        reference_df=reference[columns], current_df=current, evaluation_context={
            **context(window), "reference": identity, "columns": columns,
            "missing_input_rows_in_sample": len(rows) - len(valid),
            "current_null_share": {name: float(current[name].isna().mean()) for name in columns},
            "reference_null_share": {name: float(reference[name].isna().mean()) for name in columns},
        },
    )
    window.drift_id, window.state, window.error = evaluation.id, "evaluated", None
    if evaluation.metrics_json["mlite_summary"]["dataset_drift"]:
        await window_alert(db, deployment, window, "DATA_DRIFT", f"{evaluation.drift_share:.1%} of monitored features drifted.")


async def window_alert(db, deployment, window, event_type, message):
    from packages.core.models.alert import Alert, AlertSeverity
    recent = await db.scalar(select(Alert.id).where(
        Alert.deployment_id == deployment.id, Alert.event_type == event_type,
        Alert.created_at >= datetime.now(UTC) - timedelta(hours=1),
    ).limit(1))
    if recent is None:
        db.add(Alert(owner_id=deployment.owner_id, project_id=deployment.project_id, deployment_id=deployment.id,
                     model_name=deployment.model_name, event_type=event_type, title=f"{event_type.replace('_', ' ').title()}: {deployment.model_name}",
                     message=message, severity=AlertSeverity.WARNING, details_json=context(window)))


async def evaluate_labels(db, deployment, window):
    cfg = window.settings
    rows = (await db.scalars(select(InferenceObservation).where(
        InferenceObservation.deployment_id == deployment.id,
        InferenceObservation.created_at >= window.start, InferenceObservation.created_at < window.end,
        InferenceObservation.labelled_at.is_not(None),
    ).order_by(InferenceObservation.id).limit(cfg["max_samples"]))).all()
    total_labels = await db.scalar(select(func.count()).select_from(InferenceObservation).where(
        InferenceObservation.deployment_id == deployment.id,
        InferenceObservation.created_at >= window.start, InferenceObservation.created_at < window.end,
        InferenceObservation.labelled_at.is_not(None),
    )) or 0
    if total_labels == window.label_count and window.performance_id:
        return
    window.label_count = total_labels
    if len(rows) < cfg["min_labels"]:
        return
    metrics = await asyncio.to_thread(quality_metrics, cfg["task_type"],
                                     [row.ground_truth for row in rows], [row.prediction for row in rows])
    version = await db.scalar(select(ModelVersion).join(RegisteredModel, ModelVersion.model_id == RegisteredModel.id).where(
        RegisteredModel.name == deployment.model_name, ModelVersion.version == deployment.model_version,
    ))
    baseline = dict(version.metrics or {}) if version else {}
    # Averaging conventions for registry F1 may differ. Accuracy is comparable;
    # regression errors share standard definitions. Preserve all baseline metadata.
    comparable = {name: baseline[name] for name in metrics if name in baseline and (
        cfg["task_type"] == "regression" or name == "accuracy")}
    record = await db.get(ModelPerformanceHistory, window.performance_id) if window.performance_id else None
    if record is None:
        record = ModelPerformanceHistory(model_name=deployment.model_name, deployment_id=deployment.id,
                                         model_version=deployment.model_version, task_type=cfg["task_type"])
        db.add(record)
    from importlib.metadata import version as package_version
    record.sample_count, record.metrics_json = len(rows), metrics
    record.baseline_metrics_json = baseline
    record.degraded = ModelPerformanceMonitor.check_degradation(metrics, comparable, cfg["degradation_pct"])
    record.evaluation_context = {**context(window), "source": "labelled_inference_window",
        "engine": "evidently", "engine_version": package_version("evidently"), "label_coverage": total_labels / window.row_count if window.row_count else 0,
        "baseline_source": "registered_model_version", "compared_metrics": list(comparable),
        "degradation_threshold_pct": cfg["degradation_pct"], "reference_version_id": cfg["reference_version_id"]}
    await db.flush()
    window.performance_id, window.quality_error = record.id, None
    if record.degraded:
        await window_alert(db, deployment, window, "PERFORMANCE_DROP", "Measured quality degraded beyond the configured tolerance against the registered baseline.")


async def process_monitor(factory, identifier, now=None):
    now = now or datetime.now(UTC)
    async with factory.begin() as db:
        monitor = await db.scalar(select(OnlineMonitor).where(OnlineMonitor.deployment_id == identifier).with_for_update(skip_locked=True))
        if monitor is None:
            return
        deployment = await db.get(Deployment, identifier)
        if deployment is None:
            return
        monitor.last_checked_at = now
        duration = timedelta(seconds=monitor.settings["window_seconds"])
        # Bound catch-up work so a quiet deployment never monopolizes the worker.
        for _ in range(10):
            start = utc(monitor.next_start)
            if not monitor.settings["enabled"] or start + duration > now:
                break
            first_observation = await db.scalar(select(func.min(InferenceObservation.created_at)).where(
                InferenceObservation.deployment_id == identifier,
                InferenceObservation.created_at >= start, InferenceObservation.created_at < now,
            ))
            quiet_until = utc(first_observation) if first_observation else now
            empty_count = int((quiet_until - start) // duration)
            if empty_count:
                # Journal a quiet gap once; do not replay thousands of empty jobs
                # after a restart before reaching the next real observation.
                end = start + duration * empty_count
                db.add(MonitoringWindow(deployment_id=identifier, revision=monitor.revision, start=start, end=end,
                    settings={**monitor.settings, "empty_window_count": empty_count}, state="insufficient_data",
                    row_count=0, sample_count=0, label_count=0, error=f"No predictions in {empty_count} closed windows."))
                monitor.next_start = end
                continue
            window = MonitoringWindow(deployment_id=identifier, revision=monitor.revision, start=start, end=start + duration,
                                      settings=dict(monitor.settings), state="pending", row_count=0, sample_count=0, label_count=0)
            db.add(window)
            await db.flush()
            try:
                async with db.begin_nested():
                    await evaluate_window(db, deployment, window)
            except Exception as exc:
                await db.refresh(window)
                window.state, window.error = "failed", f"Drift evaluation failed ({type(exc).__name__}). Check worker logs."
                logger.exception("Drift window failed for deployment %s", identifier)
            monitor.next_start = start + duration
        # Retry failed reports after outages, without recreating successful reports.
        retries = (await db.scalars(select(MonitoringWindow).where(
            MonitoringWindow.deployment_id == identifier, MonitoringWindow.state == "failed",
            MonitoringWindow.end >= now - timedelta(days=30), MonitoringWindow.updated_at < now - timedelta(seconds=60),
        ).order_by(MonitoringWindow.end).limit(3))).all()
        for window in retries:
            try:
                async with db.begin_nested():
                    await evaluate_window(db, deployment, window)
            except Exception:
                logger.exception("Drift window retry failed for %s", identifier)
        changed_labels = exists(select(InferenceObservation.id).where(
            InferenceObservation.deployment_id == identifier,
            InferenceObservation.created_at >= MonitoringWindow.start, InferenceObservation.created_at < MonitoringWindow.end,
            InferenceObservation.labelled_at > MonitoringWindow.updated_at,
        ))
        has_labels = exists(select(InferenceObservation.id).where(
            InferenceObservation.deployment_id == identifier,
            InferenceObservation.created_at >= MonitoringWindow.start, InferenceObservation.created_at < MonitoringWindow.end,
            InferenceObservation.labelled_at.is_not(None),
        ))
        windows = (await db.scalars(select(MonitoringWindow).where(
            MonitoringWindow.deployment_id == identifier, MonitoringWindow.end >= now - timedelta(days=30),
            has_labels,
            (changed_labels | ((MonitoringWindow.performance_id.is_(None)) & (MonitoringWindow.label_count == 0)) |
             ((MonitoringWindow.quality_error.is_not(None)) & (MonitoringWindow.updated_at < now - timedelta(seconds=60)))),
        ).order_by(MonitoringWindow.end).limit(100))).all()
        for window in windows:
            try:
                async with db.begin_nested():
                    await evaluate_labels(db, deployment, window)
            except Exception as exc:
                await db.refresh(window)
                window.quality_error = f"Quality evaluation failed ({type(exc).__name__}). Check labels and task type."
                window.updated_at = datetime.now(UTC)
                logger.exception("Quality window failed for %s", identifier)
        monitor.error = None


async def monitor_inference_windows(factory=None, interval=15):
    from packages.core.db.session import async_session_factory
    factory = factory or async_session_factory
    while True:
        try:
            async with factory() as db:
                identifiers = (await db.scalars(select(OnlineMonitor.deployment_id))).all()
            for identifier in identifiers:
                try:
                    await process_monitor(factory, identifier)
                except Exception:
                    logger.exception("Online monitoring cycle failed for %s", identifier)
            async with factory.begin() as db:
                await db.execute(delete(InferenceObservation).where(InferenceObservation.created_at < datetime.now(UTC) - timedelta(days=30)))
        except Exception:
            logger.exception("Online monitoring worker failed")
        await asyncio.sleep(interval)
