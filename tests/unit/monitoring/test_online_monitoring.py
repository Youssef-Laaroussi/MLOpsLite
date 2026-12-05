"""Real SQL + real Evidently: capture, closed windows, delayed labels and isolation."""
import hashlib
import io
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import httpx
import pandas as pd
import pytest
import pytest_asyncio
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from apps.api.dependencies import get_db
from apps.api.main import create_app
from packages.core.db.base import Base
from packages.core.models.alert import Alert
from packages.core.models.dataset import Dataset, DatasetVersion
from packages.core.models.deployment import Deployment, DeploymentStatus
from packages.core.models.model_registry import ModelVersion, RegisteredModel
from packages.core.models.monitoring import (
    DriftEvaluation,
    ModelPerformanceHistory,
    PredictionFeedback,
)
from packages.core.models.online_monitoring import (
    InferenceObservation,
    MonitoringWindow,
    OnlineMonitor,
)
from packages.core.models.user import User
from packages.core.schemas.online_monitoring import OnlineMonitorConfig
from packages.core.security.dependencies import get_current_user
from packages.monitoring.capture import capture_predictions
from packages.monitoring.model_monitor import ModelPerformanceMonitor
from packages.monitoring.online import process_monitor, quality_metrics


class Objects:
    default_bucket = "datasets"

    def __init__(self, content):
        self.content, self.reports, self._s3 = content, {}, self

    def get_object(self, **kwargs):
        return {"Body": io.BytesIO(self.content)}

    def upload_file(self, path, key, **kwargs):
        from pathlib import Path
        self.reports[key] = Path(path).read_bytes()


@pytest_asyncio.fixture
async def online_database(tmp_path, monkeypatch):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'online.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    frame = pd.DataFrame({"x": [float(index) for index in range(100)], "segment": ["a", "b"] * 50})
    content = frame.to_csv(index=False).encode()
    objects = Objects(content)
    monkeypatch.setattr("packages.monitoring.online.get_storage_client", lambda: objects)
    monkeypatch.setattr("packages.monitoring.evidently_engine.get_storage_client", lambda: objects)
    async with factory.begin() as db:
        for owner in ("a", "b"):
            db.add(User(id=owner, username=owner, email=f"{owner}@test.local", hashed_password="test"))
            db.add(Dataset(id=f"data-{owner}", owner_id=owner, name=f"Reference {owner}"))
            db.add(RegisteredModel(id=f"model-{owner}", owner_id=owner, name=f"model-{owner}", storage_prefix=f"users/{owner}/models/model"))
            await db.flush()
            db.add(DatasetVersion(id=f"ref-{owner}", dataset_id=f"data-{owner}", version_num=1,
                hash_sha256=hashlib.sha256(content).hexdigest(), row_count=100, column_count=2, size_bytes=len(content),
                schema_json={"columns": [{"name": "x"}, {"name": "segment"}]}, s3_key="s3://datasets/reference.csv"))
            db.add(ModelVersion(model_id=f"model-{owner}", version=1, metrics={"accuracy": 1, "rmse": 1}))
            db.add(Deployment(id=f"dep-{owner}", owner_id=owner, model_name=f"model-{owner}", model_version=1,
                port=8100 if owner == "a" else 8101, endpoint_url="http://serving", status=DeploymentStatus.RUNNING))
    yield factory, frame, objects
    await engine.dispose()


def settings(task="classification"):
    return OnlineMonitorConfig(reference_version_id="ref-a", task_type=task, window_seconds=60,
        min_samples=50, max_samples=1000, min_labels=20, feature_columns=["x", "segment"], input_columns=["x", "segment"]).model_dump()


async def populate(factory, frame, task="classification", count=100):
    start = datetime.now(UTC) - timedelta(seconds=120)
    async with factory.begin() as db:
        db.add(OnlineMonitor(deployment_id="dep-a", revision=str(uuid4()), settings=settings(task), next_start=start))
        await db.flush()
        deployed = await db.get(Deployment, "dep-a")
        predictions = [index % 2 if task == "classification" else float(index) for index in range(count)]
        result = await capture_predictions(db, deployed, {"dataframe_records": frame.head(count).to_dict("records")}, {"predictions": predictions})
        for row in (await db.scalars(select(InferenceObservation))).all():
            row.created_at = start + timedelta(seconds=10)
    return start, result["prediction_ids"]


@pytest.mark.asyncio
@pytest.mark.parametrize("task,shift", [("classification", 0), ("classification", 1000), ("regression", 1000)])
async def test_closed_windows_and_real_delayed_quality(online_database, task, shift):
    factory, frame, objects = online_database
    current = frame.copy()
    current["x"] += shift
    start, identifiers = await populate(factory, current, task)
    await process_monitor(factory, "dep-a", start + timedelta(seconds=61))
    async with factory() as db:
        window = await db.scalar(select(MonitoringWindow))
        report = await db.get(DriftEvaluation, window.drift_id)
        assert window.state == "evaluated" and window.sample_count == 100
        assert report.drift_share == (.5 if shift else 0)
        assert report.metrics_json["mlite_engine"] == "evidently"
        assert report.metrics_json["mlite_context"]["reference"]["version_id"] == "ref-a"
        assert window.performance_id is None  # No invented labels or quality.
    async with factory.begin() as db:
        monitor = ModelPerformanceMonitor(db)
        for index, identifier in enumerate(identifiers):
            truth = 1 - index % 2 if task == "classification" else float(index + 10)
            await monitor.ingest_feedback("dep-a", identifier, truth)
    await process_monitor(factory, "dep-a", start + timedelta(seconds=62))
    await process_monitor(factory, "dep-a", start + timedelta(seconds=63))
    async with factory() as db:
        window = await db.scalar(select(MonitoringWindow))
        result = await db.get(ModelPerformanceHistory, window.performance_id)
        assert result.sample_count == 100 and window.label_count == 100
        assert result.model_version == 1 and result.degraded
        assert result.evaluation_context["engine"] == "evidently"
        assert result.evaluation_context["label_coverage"] == 1
        if task == "classification":
            assert result.metrics_json["accuracy"] == 0
        else:
            assert result.metrics_json["rmse"] == 10 and result.metrics_json["mae"] == 10
        assert await db.scalar(select(func.count()).select_from(DriftEvaluation)) == 1
        assert await db.scalar(select(func.count()).select_from(ModelPerformanceHistory)) == 1
        assert await db.scalar(select(func.count()).select_from(Alert)) == (2 if shift else 1)
    assert any(path.endswith("report.html") for path in objects.reports)


@pytest.mark.asyncio
async def test_open_and_insufficient_windows_never_report_stability(online_database):
    factory, frame, _ = online_database
    start, _ = await populate(factory, frame, count=2)
    await process_monitor(factory, "dep-a", start + timedelta(seconds=59))
    async with factory() as db:
        assert await db.scalar(select(func.count()).select_from(MonitoringWindow)) == 0
    await process_monitor(factory, "dep-a", start + timedelta(seconds=61))
    async with factory() as db:
        window = await db.scalar(select(MonitoringWindow))
        assert window.state == "insufficient_data" and window.drift_id is None and window.row_count == 2


@pytest.mark.asyncio
async def test_engine_failure_is_persisted_as_failure(online_database, monkeypatch):
    factory, frame, _ = online_database
    start, _ = await populate(factory, frame)
    def unavailable(*args, **kwargs):
        raise RuntimeError("Evidently unavailable")
    monkeypatch.setattr("packages.monitoring.evidently_engine.EvidentlyEngine.run_drift_report", unavailable)
    await process_monitor(factory, "dep-a", start + timedelta(seconds=61))
    async with factory() as db:
        window = await db.scalar(select(MonitoringWindow))
        assert window.state == "failed" and window.drift_id is None
        assert await db.scalar(select(func.count()).select_from(DriftEvaluation)) == 0


@pytest.mark.asyncio
async def test_delayed_labels_are_not_hidden_by_many_empty_windows(online_database):
    factory, frame, _ = online_database
    start, identifiers = await populate(factory, frame)
    await process_monitor(factory, "dep-a", start + timedelta(seconds=61))
    async with factory.begin() as db:
        for index in range(110):
            db.add(MonitoringWindow(deployment_id="dep-a", revision="empty-history",
                start=start + timedelta(seconds=120 + index * 60), end=start + timedelta(seconds=180 + index * 60),
                settings=settings(), state="insufficient_data", row_count=0, sample_count=0, label_count=0))
        for index, identifier in enumerate(identifiers[:30]):
            await ModelPerformanceMonitor(db).ingest_feedback("dep-a", identifier, index % 2)
    await process_monitor(factory, "dep-a", start + timedelta(seconds=62))
    async with factory() as db:
        first = await db.scalar(select(MonitoringWindow).where(MonitoringWindow.row_count > 0))
        assert first.label_count == 30 and first.performance_id is not None


@pytest.mark.asyncio
async def test_csv_round_trip_preserves_binary_float_categories(online_database):
    factory, frame, objects = online_database
    frame["segment"] = [-0.044641636506989144, 0.05068011873981862] * 50
    objects.content = frame.to_csv(index=False).encode()
    async with factory.begin() as db:
        (await db.get(DatasetVersion, "ref-a")).hash_sha256 = hashlib.sha256(objects.content).hexdigest()
    start, _ = await populate(factory, frame)
    await process_monitor(factory, "dep-a", start + timedelta(seconds=61))
    async with factory() as db:
        report = await db.scalar(select(DriftEvaluation))
        assert report.drift_share == 0


@pytest.mark.asyncio
async def test_restart_skips_long_quiet_gaps_without_losing_real_data(online_database):
    factory, frame, _ = online_database
    start, _ = await populate(factory, frame)
    async with factory.begin() as db:
        monitor = await db.get(OnlineMonitor, "dep-a")
        monitor.next_start = start - timedelta(days=10)
    await process_monitor(factory, "dep-a", start + timedelta(seconds=61))
    async with factory() as db:
        windows = (await db.scalars(select(MonitoringWindow).order_by(MonitoringWindow.start))).all()
        assert len(windows) == 2
        assert windows[0].settings["empty_window_count"] == 14400
        assert windows[1].row_count == 100 and windows[1].drift_id is not None


@pytest.mark.asyncio
@pytest.mark.parametrize("payload", [
    {"inputs": [[1, "a"]]}, {"dataframe_records": [{"segment": "a", "x": 1}]},
    {"dataframe_split": {"columns": ["segment", "x"], "data": [["a", 1]]}},
])
async def test_gateway_captures_named_features_and_returns_real_ids(online_database, payload):
    from apps.api.routers.deployments import _proxy_inference
    factory, _, _ = online_database
    async with factory.begin() as db:
        db.add(OnlineMonitor(deployment_id="dep-a", revision="r", settings=settings(), next_start=datetime.now(UTC)))
        await db.flush()
        deployment = await db.get(Deployment, "dep-a")
        remote = AsyncMock()
        remote.request.return_value = httpx.Response(200, json={"predictions": [1]})
        with patch("apps.api.routers.deployments.httpx.AsyncClient") as client:
            client.return_value.__aenter__.return_value = remote
            response = await _proxy_inference("dep-a", SimpleNamespace(session=db, get_deployment=AsyncMock(return_value=deployment)), "predict", payload)
        import json
        result = json.loads(response.body)
        observation = await db.get(InferenceObservation, result["prediction_ids"][0])
        assert observation.inputs == {"x": 1, "segment": "a"}
        assert observation.prediction == 1 and result["deployment_id"] == "dep-a"


@pytest.mark.asyncio
async def test_owner_isolation_pinned_reference_and_idempotent_labels(online_database):
    factory, frame, _ = online_database
    _, identifiers = await populate(factory, frame, count=2)
    app = create_app()
    async def connection():
        async with factory.begin() as db:
            yield db
    app.dependency_overrides[get_db] = connection
    async with factory() as db:
        user = await db.get(User, "a")
    app.dependency_overrides[get_current_user] = lambda: user
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://test/api/v1") as client:
        for suffix in ("", "/predictions"):
            assert (await client.get("/monitoring/online/dep-b" + suffix)).status_code == 404
        assert (await client.put("/monitoring/online/dep-a", json={**settings(), "reference_version_id": "ref-b"})).status_code == 404
        saved = await client.put("/monitoring/online/dep-a", json=settings())
        assert saved.status_code == 200, saved.text
        status = await client.get("/monitoring/online/dep-a")
        assert status.json()["configuration"]["reference_version_id"] == "ref-a"
        assert status.json()["captured_predictions"] == 2
        body = {"labels": [{"prediction_id": identifiers[0], "ground_truth": 1}]}
        assert (await client.post("/monitoring/online/dep-b/labels", json=body)).status_code == 404
        assert (await client.post("/monitoring/online/dep-a/labels", json={"labels": [{"prediction_id": "unknown", "ground_truth": 1}]})).status_code == 404
        for _ in range(2):
            accepted = await client.post("/monitoring/online/dep-a/labels", json=body)
            assert accepted.status_code == 200, accepted.text
        rejected = await client.post("/monitoring/online/dep-a/labels", json={"labels": [{"prediction_id": identifiers[0], "ground_truth": 1, "predicted_value": 999}]})
        assert rejected.status_code == 422
    async with factory() as db:
        assert await db.scalar(select(func.count()).select_from(PredictionFeedback)) == 1


def test_quality_uses_evidently_for_multiclass_and_regression():
    assert quality_metrics("classification", [0, 1, 2] * 20, [0, 1, 2] * 20)["accuracy"] == 1
    metrics = quality_metrics("regression", [float(i) for i in range(60)], [float(i + 2) for i in range(60)])
    assert metrics["mae"] == 2 and metrics["rmse"] == 2


def test_schema_upgrade_from_an_existing_installation_is_repeatable():
    import importlib

    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy import create_engine, inspect

    migration = importlib.import_module("apps.api.migrations.versions.0012_online_monitoring")
    new_tables = {"inference_observations", "online_monitors", "monitoring_windows"}
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        Base.metadata.create_all(connection, tables=[table for name, table in Base.metadata.tables.items() if name not in new_tables])
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
            migration.upgrade()
        inspector = inspect(connection)
        for name in new_tables:
            assert {column["name"] for column in inspector.get_columns(name)} == set(Base.metadata.tables[name].columns.keys())
        assert {constraint["name"] for constraint in inspector.get_unique_constraints("monitoring_windows")} == {"uq_monitoring_window"}
    engine.dispose()
