"""Real Evidently drift reports. Failed/missing engines never become successful scores."""

import json
import logging
import os
import tempfile
from importlib.metadata import version
from pathlib import Path
from typing import Any
from uuid import uuid4

import pandas as pd

from packages.core.storage.client import StorageClient, get_storage_client
from packages.core.storage.layout import evaluation_key, slug

logger = logging.getLogger(__name__)

try:
    from evidently.legacy.metrics import DataDriftTable, DatasetDriftMetric
    from evidently.legacy.report import Report
    _EVIDENTLY_AVAILABLE = True
except ImportError:
    Report = DataDriftTable = DatasetDriftMetric = None
    _EVIDENTLY_AVAILABLE = False


class DriftEngineUnavailable(RuntimeError):
    pass


class EvidentlyEngine:
    DEFAULT_BUCKET = os.getenv("MINIO_EVALUATIONS_BUCKET", "mlite-evaluations")

    def __init__(self, storage_client: StorageClient | None = None) -> None:
        self.storage = storage_client or get_storage_client()

    @property
    def is_available(self) -> bool:
        return _EVIDENTLY_AVAILABLE

    def run_drift_report(self, reference_data: pd.DataFrame, current_data: pd.DataFrame,
                         project_name: str = "default-project", model_version: str = "unspecified",
                         run_id: str = "eval-run", storage_prefix: str | None = None,
                         drift_threshold: float = 0.20) -> dict[str, Any]:
        if not self.is_available:
            raise DriftEngineUnavailable("Evidently is unavailable. Install the project's pinned dependencies before evaluating drift.")
        if reference_data.empty or current_data.empty or list(reference_data.columns) != list(current_data.columns):
            raise ValueError("Reference and current data must contain rows and the same selected features.")
        report_prefix = storage_prefix or evaluation_key(
            f"legacy/unassigned/reports/{slug(project_name)}/versions/v{slug(model_version)}", "drift", uuid4().hex,
        )
        report = Report(metrics=[DatasetDriftMetric(columns=list(reference_data.columns), drift_share=drift_threshold),
                                 DataDriftTable(columns=list(reference_data.columns))])
        # Evidently selects the statistical test from the column type and sample count.
        # Exceptions propagate: no handwritten scores or successful fallback reports.
        report.run(reference_data=reference_data, current_data=current_data)
        metrics = report.as_dict()
        results = [item.get("result", {}) for item in metrics.get("metrics", [])]
        summary = next((item for item in results if "share_of_drifted_columns" in item), None)
        table = next((item["drift_by_columns"] for item in results if "drift_by_columns" in item), None)
        if summary is None or not table or set(table) != set(reference_data.columns):
            raise ValueError("Evidently did not return a complete drift result for the selected features.")
        normalized = {}
        for name, measurement in table.items():
            test = measurement.get("stattest_name", "")
            kind = "p_value" if any(token in test.lower() for token in ("p_value", "p-value", "p value")) else "score"
            normalized[name] = {**measurement, "score_kind": kind}
        metrics.update(mlite_engine="evidently", mlite_engine_version=version("evidently"),
                       mlite_features=normalized, mlite_summary={
                           "drift_share": summary["share_of_drifted_columns"],
                           "dataset_drift": summary["dataset_drift"],
                           "dataset_threshold": drift_threshold,
                           "reference_rows": len(reference_data), "current_rows": len(current_data),
                       })
        with tempfile.TemporaryDirectory(prefix="mlite-evidently-") as workspace:
            html = Path(workspace) / "report.html"
            data = Path(workspace) / "metrics.json"
            report.save_html(str(html))
            data.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
            self.storage.upload_file(html, f"{report_prefix}/report.html", bucket_name=self.DEFAULT_BUCKET, overwrite=False)
            self.storage.upload_file(data, f"{report_prefix}/metrics.json", bucket_name=self.DEFAULT_BUCKET, overwrite=False)
        return {"success": True, "drift_share": float(summary["share_of_drifted_columns"]),
                "drifted_features": [name for name, item in table.items() if item.get("drift_detected")],
                "metrics": metrics, "html_report_path": f"s3://{self.DEFAULT_BUCKET}/{report_prefix}/report.html"}
