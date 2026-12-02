"""Traffic history must be complete, scoped and honest about sampled percentiles."""

from datetime import UTC, datetime

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from packages.core.db.base import Base
from packages.core.models.deployment import Deployment, DeploymentMetric, DeploymentStatus
from packages.core.security.workspace import SCOPE_KEY
from packages.monitoring.traffic import traffic_history

NOW = datetime(2026, 12, 2, 12, tzinfo=UTC)


@pytest_asyncio.fixture
async def session(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'traffic.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions.begin() as db:
        for identifier, owner in (("mine", "me"), ("other", "someone")):
            db.add(
                Deployment(
                    id=identifier,
                    owner_id=owner,
                    model_name="model",
                    model_version=1,
                    port=8100,
                    endpoint_url="http://localhost:8100",
                    status=DeploymentStatus.RUNNING,
                )
            )
        for _ in range(501):
            db.add(
                DeploymentMetric(
                    deployment_id="mine",
                    timestamp=datetime(2026, 12, 1, 12, tzinfo=UTC),
                    requests_count=1,
                    error_count=0,
                    latency_p95_ms=10,
                    cpu_percent=0,
                    memory_mb=0,
                    memory_limit_mb=0,
                )
            )
        for identifier, requests, errors, timestamp in (
            ("mine", 4, 2, datetime(2026, 12, 1, 23, 30, tzinfo=UTC)),
            ("mine", 0, 1, NOW),  # Legacy health failure must not inflate request errors.
            ("other", 999, 999, NOW),
        ):
            db.add(
                DeploymentMetric(
                    deployment_id=identifier,
                    timestamp=timestamp,
                    requests_count=requests,
                    error_count=errors,
                    latency_p95_ms=None,
                    cpu_percent=0,
                    memory_mb=0,
                    memory_limit_mb=0,
                )
            )
    async with sessions() as db:
        db.info[SCOPE_KEY] = "me"
        yield db
    await engine.dispose()


@pytest.mark.asyncio
async def test_all_samples_are_counted_and_error_rate_is_request_weighted(session):
    result = await traffic_history(session, ["mine"], 3, "UTC", now=NOW)
    assert sum(day["requests"] or 0 for day in result["series"]) == 505
    assert result["error_rate"] == pytest.approx(2 / 505 * 100)
    assert result["average_p95"] == 10
    assert result["latency_aggregation"] == "mean_reported_p95"
    assert result["series"][0]["requests"] is None
    assert result["series"][2]["rate"] is None  # No inference requests observed on Dec 2 UTC.


@pytest.mark.asyncio
async def test_local_midnight_and_missing_latency_are_preserved(session):
    result = await traffic_history(session, ["mine"], 1, "Europe/Paris", now=NOW)
    assert result["series"][0]["date"] == "2026-12-02"
    assert result["series"][0]["requests"] == 4
    assert result["series"][0]["rate"] == 50
    assert result["series"][0]["p95"] is None


@pytest.mark.asyncio
async def test_foreign_deployment_cannot_be_mixed_into_personal_totals(session):
    with pytest.raises(HTTPException) as error:
        await traffic_history(session, ["mine", "other"], 14, "UTC", now=NOW)
    assert error.value.status_code == 404
