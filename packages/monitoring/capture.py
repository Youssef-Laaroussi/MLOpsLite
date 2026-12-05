"""Capture successful public API predictions, including Canary traffic, atomically."""
from uuid import uuid4

from sqlalchemy import select

from packages.core.models.online_monitoring import InferenceObservation, OnlineMonitor


def input_records(payload, columns):
    if payload.get("dataframe_records") is not None:
        return payload["dataframe_records"]
    split = payload.get("dataframe_split")
    if split is not None:
        return [dict(zip(split["columns"], row, strict=True)) for row in split["data"]]
    # Positional input order must come from a signature or explicit configuration.
    return [dict(zip(columns, row, strict=True)) for row in payload.get("inputs", [])] if columns else []


async def capture_predictions(db, deployment, payload, result):
    predictions = result.get("predictions")
    if not isinstance(predictions, list):
        return result
    monitor = await db.scalar(select(OnlineMonitor).where(OnlineMonitor.deployment_id == deployment.id))
    settings = monitor.settings if monitor and monitor.settings.get("enabled") else None
    records = []
    if settings:
        try:
            records = input_records(payload, settings["input_columns"])
        except (ValueError, KeyError, TypeError):
            # Inference succeeded, but unmappable inputs cannot become valid drift data.
            records = []
    identifiers = []
    for index, prediction in enumerate(predictions):
        inputs = None
        if settings and index < len(records) and all(name in records[index] for name in settings["feature_columns"]):
            inputs = {name: records[index][name] for name in settings["feature_columns"]}
        identifier = str(uuid4())
        db.add(InferenceObservation(id=identifier, deployment_id=deployment.id, inputs=inputs, prediction=prediction))
        identifiers.append(identifier)
    await db.flush()
    return {**result, "prediction_ids": identifiers, "deployment_id": deployment.id}
