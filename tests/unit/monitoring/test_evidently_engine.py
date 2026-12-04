"""Unit tests for EvidentlyEngine automated evaluation and report generation (Issue #18)."""

from pathlib import Path
from unittest.mock import MagicMock

import pandas as pd
import pytest

from packages.core.storage.client import StorageClient
from packages.monitoring.evidently_engine import EvidentlyEngine


@pytest.fixture
def synthetic_datasets():
    # Baseline reference dataset
    ref = pd.DataFrame(
        {
            "feature_1": [1.0, 2.0, 3.0, 4.0, 5.0] * 20,
            "feature_2": [10.0, 20.0, 30.0, 40.0, 50.0] * 20,
        }
    )
    # Shifted current dataset
    curr = pd.DataFrame(
        {
            "feature_1": [10.0, 20.0, 30.0, 40.0, 50.0] * 20,  # heavily shifted
            "feature_2": [10.0, 20.0, 30.0, 40.0, 50.0] * 20,  # stable
        }
    )
    return ref, curr


class TestEvidentlyEngine:
    """Test EvidentlyEngine report execution, artifact generation, and MinIO uploads."""

    def test_run_drift_report(self, synthetic_datasets):
        ref, curr = synthetic_datasets
        mock_storage = MagicMock(spec=StorageClient)
        mock_storage.upload_file.return_value = {"s3_uri": "s3://mlite-evaluations/report.html"}

        engine = EvidentlyEngine(storage_client=mock_storage)
        result = engine.run_drift_report(
            reference_data=ref,
            current_data=curr,
            project_name="fraud-detection",
            model_version="1",
            run_id="test-run-123",
        )

        assert result["success"] is True
        assert "drift_share" in result
        assert "drifted_features" in result
        assert "feature_1" in result["drifted_features"]
        assert "html_report_path" in result
        assert result["html_report_path"].startswith("s3://mlite-evaluations/")

    @pytest.mark.parametrize("measured,drifted", [(0.0, []), (0.5, ["feature_1"])])
    def test_evidently_measured_fraction_is_not_its_decision_threshold(self, monkeypatch, synthetic_datasets, measured, drifted):
        from packages.monitoring import evidently_engine as module

        report = MagicMock()
        report.save_html.side_effect = lambda path: Path(path).write_text("<html>Measured report</html>")
        report.as_dict.return_value = {"metrics": [
            {"result": {"drift_share": 0.2, "share_of_drifted_columns": measured, "dataset_drift": bool(drifted)}},
            {"result": {"drift_by_columns": {"feature_1": {"drift_detected": bool(drifted)}, "feature_2": {"drift_detected": False}}}},
        ]}
        monkeypatch.setattr(module, "_EVIDENTLY_AVAILABLE", True)
        monkeypatch.setattr(module, "Report", MagicMock(return_value=report))
        monkeypatch.setattr(module, "DataDriftTable", MagicMock())
        monkeypatch.setattr(module, "DatasetDriftMetric", MagicMock())
        result = EvidentlyEngine(storage_client=MagicMock()).run_drift_report(*synthetic_datasets)
        assert result["drift_share"] == measured
        assert result["drifted_features"] == drifted
        assert result["metrics"]["mlite_engine"] == "evidently"

    def test_missing_evidently_cannot_produce_a_successful_fallback(self, monkeypatch, synthetic_datasets):
        from packages.monitoring import evidently_engine as module

        monkeypatch.setattr(module, "_EVIDENTLY_AVAILABLE", False)
        storage = MagicMock()
        with pytest.raises(module.DriftEngineUnavailable):
            EvidentlyEngine(storage_client=storage).run_drift_report(*synthetic_datasets)
        storage.upload_file.assert_not_called()

    def test_identical_data_is_stable_using_real_evidently(self, synthetic_datasets):
        reference, _ = synthetic_datasets
        result = EvidentlyEngine(storage_client=MagicMock()).run_drift_report(reference, reference.copy())
        assert result["drift_share"] == 0
        assert result["metrics"]["mlite_engine"] == "evidently"
        assert not result["metrics"]["mlite_summary"]["dataset_drift"]
        assert all(not item["drift_detected"] for item in result["metrics"]["mlite_features"].values())

    def test_real_evidently_detects_numeric_and_categorical_shift(self):
        reference = pd.DataFrame({"number": list(range(200)), "category": ["a", "b"] * 100})
        current = pd.DataFrame({"number": list(range(1000, 1200)), "category": ["c"] * 200})
        result = EvidentlyEngine(storage_client=MagicMock()).run_drift_report(reference, current)
        assert result["drift_share"] == 1
        assert set(result["drifted_features"]) == {"number", "category"}
        assert all(isinstance(item["drift_score"], (float, int)) for item in result["metrics"]["mlite_features"].values())

    def test_failed_library_calculation_is_not_replaced_by_a_score(self, monkeypatch, synthetic_datasets):
        from packages.monitoring import evidently_engine as module

        report = MagicMock()
        report.run.side_effect = ValueError("No valid samples")
        monkeypatch.setattr(module, "Report", MagicMock(return_value=report))
        storage = MagicMock()
        with pytest.raises(ValueError, match="No valid samples"):
            EvidentlyEngine(storage_client=storage).run_drift_report(*synthetic_datasets)
        storage.upload_file.assert_not_called()
