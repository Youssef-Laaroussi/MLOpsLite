"""Real transactions exercise persisted rollback, failure windows and audit isolation."""

from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, patch

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from packages.core.db.base import Base
from packages.core.models.alert import Alert
from packages.core.models.audit import AuditLog
from packages.core.models.deployment import Deployment, DeploymentMetric, DeploymentStatus
from packages.core.security.audit import AuditService
from packages.deployment.guardrails import DEFAULT_ANALYSIS, abort_canary, analyze_canary
from packages.deployment.rollouts import ROLLOUT_KEY, rollout_view


@pytest_asyncio.fixture
async def database(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'guardrails.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions.begin() as session:
        for identifier, version in (("stable", 1), ("candidate", 2)):
            session.add(
                Deployment(
                    id=identifier,
                    owner_id="owner",
                    model_name="fraud",
                    model_version=version,
                    port=8100 + version,
                    endpoint_url=f"http://localhost:{8100 + version}",
                    status=DeploymentStatus.RUNNING,
                    config={
                        ROLLOUT_KEY: {
                            "mode": "canary",
                            "canary_id": "candidate",
                            "canary_percent": 20,
                            "started_at": (datetime.now(UTC) - timedelta(hours=1)).isoformat(),
                            "analysis": DEFAULT_ANALYSIS.copy(),
                        }
                    }
                    if identifier == "stable"
                    else {},
                )
            )
    yield sessions
    await engine.dispose()


@pytest.mark.asyncio
async def test_abort_is_durable_idempotent_and_has_system_identity(database):
    async with database.begin() as session:
        with patch("packages.deployment.guardrails.ready", AsyncMock(return_value=True)):
            assert await abort_canary(session, "stable", "candidate", "Readiness failed")
            assert not await abort_canary(session, "stable", "candidate", "Readiness failed")
    async with database() as session:
        stable = await session.get(Deployment, "stable")
        view = rollout_view(stable)
        assert view["stable_percent"] == 100 and view["canary_percent"] == 0
        assert view["state"] == "aborted" and view["available"]
        events = list((await session.scalars(select(AuditLog))).all())
        assert len(events) == 1 and events[0].user_id is None
        assert events[0].changes_json["event"] == "canary_aborted"
        assert len(list((await session.scalars(select(Alert))).all())) == 1
        assert (
            len(
                await AuditService(session).query(
                    user_id="owner", include_owned_deployment_events=True
                )
            )
            == 1
        )
        assert (
            await AuditService(session).query(
                user_id="another-owner", include_owned_deployment_events=True
            )
            == []
        )


@pytest.mark.asyncio
async def test_unhealthy_stable_blocks_rollback_without_promoting_canary(database):
    async with database.begin() as session:
        with patch("packages.deployment.guardrails.ready", AsyncMock(return_value=False)):
            assert not await abort_canary(session, "stable", "candidate", "Canary failed")
    async with database() as session:
        stable = await session.get(Deployment, "stable")
        canary = await session.get(Deployment, "candidate")
        route = rollout_view(stable, canary)
        assert route["state"] == "blocked" and not route["available"]
        assert route["canary_percent"] == 20  # No unsafe automatic promotion to 100%.


@pytest.mark.asyncio
async def test_background_checks_abort_without_prediction_or_browser(database):
    for cycle in range(3):
        async with database.begin() as session:
            stable = await session.get(Deployment, "stable")
            config = dict(stable.config[ROLLOUT_KEY])
            config.pop("checked_at", None)
            stable.config = {ROLLOUT_KEY: config}

            async def probe(item):
                return item.id == "stable"

            with patch("packages.deployment.guardrails.ready", side_effect=probe):
                await analyze_canary(session, stable)
    async with database() as session:
        stable = await session.get(Deployment, "stable")
        assert stable.config[ROLLOUT_KEY]["state"] == "aborted"


@pytest.mark.asyncio
async def test_metric_window_is_counted_once_and_empty_window_is_inconclusive(database):
    now = datetime.now(UTC)
    end = datetime.fromtimestamp(int(now.timestamp()) // 300 * 300, UTC)
    async with database.begin() as session:
        stable = await session.get(Deployment, "stable")
        stable.config = {
            ROLLOUT_KEY: {
                **stable.config[ROLLOUT_KEY],
                "analysis": {**DEFAULT_ANALYSIS, "failure_limit": 2},
            }
        }
        session.add(
            DeploymentMetric(
                deployment_id="candidate",
                timestamp=end - timedelta(seconds=10),
                requests_count=100,
                error_count=20,
                cpu_percent=0,
                memory_mb=0,
                memory_limit_mb=0,
            )
        )
        await session.flush()
        with patch("packages.deployment.guardrails.ready", AsyncMock(return_value=True)):
            await analyze_canary(session, stable)
            assert stable.config[ROLLOUT_KEY]["metric_failures"] == 1
            config = dict(stable.config[ROLLOUT_KEY])
            config.pop("checked_at", None)
            stable.config = {ROLLOUT_KEY: config}
            await analyze_canary(session, stable)
            assert stable.config[ROLLOUT_KEY]["metric_failures"] == 1
            assert stable.config[ROLLOUT_KEY]["mode"] == "canary"
    async with database.begin() as session:
        stable = await session.get(Deployment, "stable")
        config = dict(stable.config[ROLLOUT_KEY])
        config.pop("checked_at", None)
        config.pop("last_window_end", None)
        stable.config = {ROLLOUT_KEY: config}
        # Raising the minimum sample size makes the same measurement inconclusive.
        stable.config = {
            ROLLOUT_KEY: {**config, "analysis": {**DEFAULT_ANALYSIS, "min_requests": 1000}}
        }
        with patch("packages.deployment.guardrails.ready", AsyncMock(return_value=True)):
            await analyze_canary(session, stable)
        assert stable.config[ROLLOUT_KEY]["analysis_state"] == "inconclusive"
        assert stable.config[ROLLOUT_KEY]["metric_failures"] == 0


@pytest.mark.asyncio
async def test_blocked_rollback_is_completed_when_stable_recovers(database):
    async with database.begin() as session:
        with patch("packages.deployment.guardrails.ready", AsyncMock(return_value=False)):
            assert not await abort_canary(session, "stable", "candidate", "Error rate alarm")
    async with database.begin() as session:
        stable = await session.get(Deployment, "stable")
        # Both models have recovered: the already-triggered abort must still complete.
        with patch("packages.deployment.guardrails.ready", AsyncMock(return_value=True)):
            await analyze_canary(session, stable)
        assert stable.config[ROLLOUT_KEY]["state"] == "aborted"
        assert stable.config[ROLLOUT_KEY]["mode"] == "stable"


@pytest.mark.asyncio
async def test_two_distinct_breaching_windows_trigger_rollback(database):
    import packages.deployment.guardrails as guard

    initial = datetime.now(UTC)
    for cycle in range(2):
        current = initial + timedelta(seconds=300 * cycle)

        class Clock(datetime):
            instant = current

            @classmethod
            def now(cls, tz=None):
                return cls.instant

        end = datetime.fromtimestamp(int(current.timestamp()) // 300 * 300, UTC)
        async with database.begin() as session:
            stable = await session.get(Deployment, "stable")
            config = dict(stable.config[ROLLOUT_KEY])
            config["analysis"] = {**DEFAULT_ANALYSIS, "failure_limit": 2}
            stable.config = {ROLLOUT_KEY: config}
            session.add(
                DeploymentMetric(
                    deployment_id="candidate",
                    timestamp=end - timedelta(seconds=10),
                    requests_count=100,
                    error_count=20,
                    cpu_percent=0,
                    memory_mb=0,
                    memory_limit_mb=0,
                )
            )
            await session.flush()
            with (
                patch.object(guard, "datetime", Clock),
                patch.object(guard, "ready", AsyncMock(return_value=True)),
            ):
                await analyze_canary(session, stable)
    async with database() as session:
        stable = await session.get(Deployment, "stable")
        assert stable.config[ROLLOUT_KEY]["state"] == "aborted"
        assert "2 consecutive windows" in stable.config[ROLLOUT_KEY]["reason"]


@pytest.mark.asyncio
async def test_latency_alarm_works_without_error_alarm(database):
    import packages.deployment.guardrails as guard

    initial = datetime.now(UTC)
    for cycle in range(2):
        current = initial + timedelta(seconds=300 * cycle)

        class Clock(datetime):
            instant = current

            @classmethod
            def now(cls, tz=None):
                return cls.instant

        end = datetime.fromtimestamp(int(current.timestamp()) // 300 * 300, UTC)
        async with database.begin() as session:
            stable = await session.get(Deployment, "stable")
            config = dict(stable.config[ROLLOUT_KEY])
            config["analysis"] = {**DEFAULT_ANALYSIS, "failure_limit": 2, "latency_p95_ms": 500}
            stable.config = {ROLLOUT_KEY: config}
            session.add(
                DeploymentMetric(
                    deployment_id="candidate",
                    timestamp=end - timedelta(seconds=10),
                    requests_count=100,
                    error_count=0,
                    latency_p95_ms=800,
                    cpu_percent=0,
                    memory_mb=0,
                    memory_limit_mb=0,
                )
            )
            await session.flush()
            with (
                patch.object(guard, "datetime", Clock),
                patch.object(guard, "ready", AsyncMock(return_value=True)),
            ):
                await analyze_canary(session, stable)
    async with database() as session:
        stable = await session.get(Deployment, "stable")
        route = rollout_view(stable)
        assert route["state"] == "aborted" and route["stable_percent"] == 100
        assert route["signals"]["errors"]["state"] == "passed"
        assert route["signals"]["latency"]["failures"] == 2
        assert "800 ms exceeded 500 ms" in route["reason"]
        alert = (await session.scalars(select(Alert))).one()
        assert alert.details_json["last_measurement"]["max_sampled_p95_ms"] == 800


@pytest.mark.asyncio
async def test_alternating_error_and_latency_breaches_do_not_combine(database):
    import packages.deployment.guardrails as guard

    initial = datetime.now(UTC)
    for cycle in range(3):
        current = initial + timedelta(seconds=300 * cycle)

        class Clock(datetime):
            instant = current

            @classmethod
            def now(cls, tz=None):
                return cls.instant

        end = datetime.fromtimestamp(int(current.timestamp()) // 300 * 300, UTC)
        async with database.begin() as session:
            stable = await session.get(Deployment, "stable")
            stable.config = {
                ROLLOUT_KEY: {
                    **stable.config[ROLLOUT_KEY],
                    "analysis": {**DEFAULT_ANALYSIS, "failure_limit": 2},
                }
            }
            session.add(
                DeploymentMetric(
                    deployment_id="candidate",
                    timestamp=end - timedelta(seconds=10),
                    requests_count=100,
                    error_count=20 if cycle % 2 == 0 else 0,
                    latency_p95_ms=100 if cycle % 2 == 0 else 800,
                    cpu_percent=0,
                    memory_mb=0,
                    memory_limit_mb=0,
                )
            )
            await session.flush()
            with (
                patch.object(guard, "datetime", Clock),
                patch.object(guard, "ready", AsyncMock(return_value=True)),
            ):
                await analyze_canary(session, stable)
            assert stable.config[ROLLOUT_KEY]["mode"] == "canary"
            assert stable.config[ROLLOUT_KEY]["metric_failures"] == 1


@pytest.mark.asyncio
async def test_configure_saves_both_alarms_and_exposes_saved_limits(database):
    from types import SimpleNamespace

    from fastapi.responses import JSONResponse
    from starlette.requests import Request

    from apps.api.routers.deployments import RolloutAnalysis, RolloutUpdate, configure_rollout

    async with database.begin() as session:

        async def get(identifier):
            return await session.get(Deployment, identifier)

        async def list_all():
            return list((await session.scalars(select(Deployment))).all())

        service = SimpleNamespace(session=session, get_deployment=get, list_deployments=list_all)
        policy = RolloutAnalysis(
            latency_p95_ms=750,
            error_rate_threshold=0.02,
            min_requests=10,
            window_seconds=60,
            failure_limit=2,
        )
        with (
            patch(
                "packages.registry.service.ModelRegistryService.get_version",
                AsyncMock(return_value=SimpleNamespace(mlflow_model_uri="uri")),
            ),
            patch(
                "apps.api.routers.deployments.asyncio.to_thread",
                AsyncMock(return_value=["signature", "signature"]),
            ),
            patch(
                "apps.api.routers.deployments._proxy_inference",
                AsyncMock(return_value=JSONResponse({"status": "ready", "model_loaded": True})),
            ),
        ):
            await configure_rollout(
                "stable",
                RolloutUpdate(
                    mode="canary", canary_id="candidate", canary_percent=20, analysis=policy
                ),
                Request({"type": "http", "headers": []}),
                SimpleNamespace(id="owner", email="owner@example.com"),
                service,
            )
    async with database() as session:
        stable = await session.get(Deployment, "stable")
        candidate = await session.get(Deployment, "candidate")
        view = rollout_view(stable, candidate)
        assert view["analysis"]["latency_p95_ms"] == 750
        assert view["signals"]["latency"]["threshold"] == 750
        assert view["signals"]["errors"]["threshold"] == 0.02
        assert view["signals"]["errors"]["limit"] == 2
        assert view["analysis"]["min_requests"] == 10
