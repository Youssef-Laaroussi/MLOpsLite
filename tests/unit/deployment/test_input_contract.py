"""Logged examples and schemas stay model-specific and do not execute model code."""

import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pandas as pd
import pytest
from mlflow.models import Model, infer_signature

from apps.api.routers.deployments import deployment_test_input
from packages.deployment.input_contract import load_input_contract
from packages.deployment.server.predictor import BasePredictor


def manifest(tmp_path, example=True):
    frame = pd.DataFrame({"age": [42, 51], "active": [True, False], "segment": ["new", "returning"]})
    model = Model(
        signature=infer_signature(frame, pd.Series([1.2, 2.4])),
        flavors={"sklearn": {}}, metadata={"task_type": "regression"},
        saved_input_example_info={"artifact_path": "input_example.json", "type": "dataframe", "pandas_orient": "split"} if example else None,
    )
    model.save(str(tmp_path / "MLmodel"))
    split = json.loads(frame.to_json(orient="split"))
    (tmp_path / "input_example.json").write_text(json.dumps({"columns": split["columns"], "data": split["data"]}))
    return frame


def test_reads_real_mixed_schema_and_logged_example_without_loading_model(tmp_path, monkeypatch):
    import mlflow.pyfunc

    manifest(tmp_path)
    monkeypatch.setattr(mlflow.pyfunc, "load_model", lambda *_: pytest.fail("Metadata must not execute model code"))
    contract = load_input_contract(str(tmp_path))
    assert contract["task"] == "regression"
    assert [(field["name"], field["dtype"]) for field in contract["features"]] == [
        ("age", "long"), ("active", "boolean"), ("segment", "string"),
    ]
    assert contract["input_example"] == {"dataframe_split": {
        "columns": ["age", "active", "segment"], "data": [[42, True, "new"], [51, False, "returning"]],
    }}


def test_missing_example_does_not_fabricate_input(tmp_path):
    manifest(tmp_path, example=False)
    contract = load_input_contract(str(tmp_path))
    assert contract["input_example"] is None
    assert "No input example" in contract["example_message"]


def test_large_example_does_not_hide_the_schema(tmp_path):
    manifest(tmp_path)
    (tmp_path / "input_example.json").write_text(" " * 64001)
    contract = load_input_contract(str(tmp_path))
    assert contract["input_example"] is None
    assert contract["features"]
    assert "too large" in contract["example_message"]


def test_metadata_uses_signature_types_and_does_not_claim_unknown_models_are_classifiers(tmp_path):
    manifest(tmp_path)
    predictor = BasePredictor()
    predictor._model = SimpleNamespace(metadata=Model.load(str(tmp_path / "MLmodel")))
    metadata = predictor.get_metadata()
    assert metadata["features"][1]["dtype"] == "boolean"
    assert metadata["task"] == "regression"
    predictor._model = object()
    assert predictor.get_metadata()["task"] is None
    assert predictor.get_metadata()["features"] == []


@pytest.mark.asyncio
async def test_missing_owned_deployment_never_reads_artifacts(monkeypatch):
    from apps.api.errors import NotFoundError
    from packages.deployment import input_contract

    monkeypatch.setattr(input_contract, "load_input_contract", lambda *_: pytest.fail("Foreign artifact read"))
    service = SimpleNamespace(get_deployment=AsyncMock(return_value=None))
    with pytest.raises(NotFoundError):
        await deployment_test_input("foreign", service)
