"""Service p95 excludes expired/foreign samples; gateway state comes from readiness."""
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from packages.core.db.base import Base
from packages.core.models.deployment import Deployment, DeploymentStatus
from packages.core.models.monitoring import ServiceHealthSample
from packages.core.security.workspace import SCOPE_KEY
from packages.monitoring.service_health import (
    collect_service_health,
    percentile95,
    probe_docker,
    probe_gateway,
)


def test_p95_is_not_the_last_sample_or_the_mean():
    assert percentile95(list(range(1, 101)) + [float("nan")]) == 95
    assert percentile95([]) is None


def test_docker_client_is_closed_without_context_manager_support(monkeypatch):
    client = SimpleNamespace(ping=Mock(return_value=True), close=Mock())
    monkeypatch.setattr("docker.from_env", lambda **kwargs: client)
    assert probe_docker() == "online"
    client.close.assert_called_once()


@pytest.mark.asyncio
async def test_history_window_and_workspace_isolation(tmp_path, monkeypatch):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'services.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    async with factory() as db:
        now = datetime.now(UTC)
        db.add_all([
            ServiceHealthSample(owner_id="mine", service="Database", latency_ms=500, created_at=now),
            ServiceHealthSample(owner_id="mine", service="Database", latency_ms=9000, created_at=now - timedelta(hours=1)),
            ServiceHealthSample(owner_id="other", service="Database", latency_ms=8000, created_at=now),
        ])
        await db.commit()
        db.info[SCOPE_KEY] = "mine"

        class Client:
            def __init__(self, **kwargs): pass
            async def __aenter__(self): return self
            async def __aexit__(self, *args): pass
            async def get(self, url): return SimpleNamespace(status_code=200)

        monkeypatch.setattr("packages.monitoring.service_health.httpx.AsyncClient", Client)
        monkeypatch.setattr("packages.monitoring.service_health.probe_docker", lambda: "online")
        settings = SimpleNamespace(mlflow_tracking_uri="http://tracking", minio_endpoint="http://storage")
        result = await collect_service_health(settings, db)
        assert [row["name"] for row in result] == ["Database", "MLflow", "MinIO", "Docker", "Inference Gateway"]
        assert result[0]["p95_response_time_ms"] == 500
        assert result[0]["sample_count"] == 2
        assert result[-1]["status"] == "unavailable"
        assert result[-1]["p95_response_time_ms"] is None
        assert not (await db.scalars(select(ServiceHealthSample).where(ServiceHealthSample.latency_ms == 9000))).all()
    await engine.dispose()


@pytest.mark.asyncio
@pytest.mark.parametrize("code,body,expected", [
    (200, {"status": "ready", "model_loaded": True}, "online"),
    (503, {"status": "not_ready", "model_loaded": False}, "offline"),
])
async def test_gateway_checks_the_real_proxy_readiness(monkeypatch, code, body, expected):
    target = Deployment(id="owned", model_name="model", model_version=1, port=8100, status=DeploymentStatus.RUNNING)
    db = SimpleNamespace(scalar=AsyncMock(return_value=target))
    proxy = AsyncMock(return_value=JSONResponse(body, status_code=code))
    monkeypatch.setattr("apps.api.routers.deployments._proxy_inference", proxy)
    assert await probe_gateway(db) == expected
    assert proxy.call_args.args[0] == "owned"
    assert proxy.call_args.args[2] == "ready"
