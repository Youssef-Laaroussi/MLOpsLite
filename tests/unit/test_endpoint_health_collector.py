"""Persisted health decisions advance without dashboard requests and remain scoped."""
from datetime import UTC, datetime, timedelta

import httpx
import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from apps.api.config import Settings
from packages.core.db.base import Base
from packages.core.models.deployment import Deployment, DeploymentMetric, DeploymentStatus
from packages.core.models.monitoring import EndpointHealthState
from packages.core.security.workspace import SCOPE_KEY
from packages.monitoring.endpoint_health import (
    collect_endpoint,
    endpoint_health_snapshot,
    transition,
)

POLICY = Settings()


@pytest_asyncio.fixture
async def factory(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'endpoint-health.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions.begin() as db:
        for identifier, owner in (("mine", "me"), ("foreign", "another")):
            db.add(Deployment(id=identifier, owner_id=owner, model_name="model", model_version=1,
                              port=8100, endpoint_url="http://serving", status=DeploymentStatus.RUNNING))
    yield sessions
    await engine.dispose()


async def next_probe(factory):
    async with factory.begin() as db:
        state = await db.get(EndpointHealthState, "mine")
        state.checked_at = datetime.now(UTC) - timedelta(seconds=31)


@pytest.mark.asyncio
async def test_background_failures_recovery_dedup_and_read_only_snapshot(factory):
    outcomes = iter([503, 503, 503, 200, 200])
    calls = []
    def response(request):
        calls.append(request.url.path)
        code = next(outcomes)
        return httpx.Response(code, json={"status": "ready" if code == 200 else "not_ready", "model_loaded": code == 200})
    async with httpx.AsyncClient(transport=httpx.MockTransport(response)) as client:
        for expected in ("unknown", "unknown", "unhealthy", "unhealthy", "healthy"):
            await collect_endpoint(factory, client, "mine", POLICY)
            async with factory() as db:
                assert (await db.get(EndpointHealthState, "mine")).state == expected
            await collect_endpoint(factory, client, "mine", POLICY)  # Another API worker skips this interval.
            await next_probe(factory)
    assert calls == ["/ready"] * 5
    async with factory() as db:
        db.info[SCOPE_KEY] = "me"
        snapshot = await endpoint_health_snapshot(db, POLICY)
        assert [item["deployment_id"] for item in snapshot["endpoints"]] == ["mine"]
        assert snapshot["endpoints"][0]["state"] == "healthy"
        assert len(snapshot["endpoints"][0]["history"]) == 5
        stale = await endpoint_health_snapshot(db, POLICY, now=datetime.now(UTC) + timedelta(minutes=3))
        assert stale["endpoints"][0]["state"] == "unknown"
        assert len((await db.get(EndpointHealthState, "mine")).history) == 5  # Reads do not probe.


@pytest.mark.asyncio
async def test_real_request_errors_degrade_a_ready_endpoint(factory):
    async with factory.begin() as db:
        db.add(DeploymentMetric(deployment_id="mine", requests_count=20, error_count=2))
    async with httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(200, json={"status": "ready"}))) as client:
        await collect_endpoint(factory, client, "mine", POLICY)
    async with factory() as db:
        state = await db.get(EndpointHealthState, "mine")
        assert state.state == "degraded"
        assert "10.0%" in state.reason


def test_failure_confirmation_and_unknown_do_not_invent_health():
    assert transition("healthy", "unhealthy", 0, 5, POLICY) == ("degraded", 1, 0)
    assert transition("degraded", "unhealthy", 2, 0, POLICY) == ("unhealthy", 3, 0)
    assert transition("healthy", "unknown", 0, 5, POLICY) == ("unknown", 0, 0)
