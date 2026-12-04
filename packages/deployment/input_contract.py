"""Read a registered model's serving contract without loading executable model code."""

import json
import tempfile
from pathlib import Path

MAX_EXAMPLE_BYTES = 64_000


def describe_manifest(manifest):
    inputs = manifest.get_input_schema()
    outputs = manifest.get_output_schema()
    input_schema = inputs.to_dict() if inputs is not None else []
    metadata = manifest.metadata or {}
    task = metadata.get("task_type") or metadata.get("task")
    return {
        "input_schema": input_schema,
        "output_schema": outputs.to_dict() if outputs is not None else [],
        "features": [
            {"name": field["name"], "dtype": field["type"], "required": field.get("required", True)}
            for field in input_schema
            if isinstance(field.get("name"), str) and isinstance(field.get("type"), str)
            and field["type"] != "tensor"
        ],
        "task": str(task) if task else None,
        "framework": next((name for name in manifest.flavors if name != "python_function"), "pyfunc"),
    }


def example_payload(example):
    """Preserve logged values and column order; only supported tabular envelopes."""
    import numpy as np
    import pandas as pd

    if isinstance(example, pd.DataFrame):
        if not all(isinstance(column, str) for column in example.columns):
            return None
        split = json.loads(example.head(5).to_json(orient="split", date_format="iso"))
        payload = {"dataframe_split": {"columns": split["columns"], "data": split["data"]}}
    elif isinstance(example, np.ndarray) and example.ndim == 2:
        payload = {"inputs": example[:5].tolist()}
    else:
        return None
    encoded = json.dumps(payload, allow_nan=False)
    return payload if len(encoded.encode()) <= MAX_EXAMPLE_BYTES else None


def load_input_contract(uri):
    """Download just the manifest and its optional example, never model weights."""
    import mlflow.artifacts
    from mlflow.models import Model

    from packages.tracking.mlflow_client import configure_mlflow_environment

    configure_mlflow_environment()
    with tempfile.TemporaryDirectory(prefix="mlite-input-contract-") as workspace:
        local = Path(mlflow.artifacts.download_artifacts(
            artifact_uri=uri.rstrip("/") + "/MLmodel", dst_path=workspace,
        ))
        manifest = Model.load(str(local))
        result = {**describe_manifest(manifest), "input_example": None,
                  "example_message": "No input example was logged. Enter your own test data."}
        info = manifest.saved_input_example_info
        if not info:
            return result
        filename = info.get("artifact_path", "")
        if not filename or Path(filename).name != filename or filename in {".", ".."}:
            result["example_message"] = "The logged example cannot be read. Enter your own test data."
            return result
        try:
            example_path = Path(mlflow.artifacts.download_artifacts(
                artifact_uri=uri.rstrip("/") + "/" + filename, dst_path=str(local.parent),
            ))
            if example_path.stat().st_size > MAX_EXAMPLE_BYTES:
                result["example_message"] = "The logged example is too large. Enter a small test batch."
                return result
            payload = example_payload(manifest.load_input_example(str(local.parent)))
            if payload:
                result.update(input_example=payload, example_message="Logged model example (up to 5 rows). Review before running.")
            else:
                result["example_message"] = "The logged example is not a supported tabular payload. Enter your own test data."
        except Exception:
            result["example_message"] = "The logged example could not be read. Enter your own test data."
        return result
