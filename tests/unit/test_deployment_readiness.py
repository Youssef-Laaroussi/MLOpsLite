"""The readiness matrix is based on current checks, with rollback eligibility separate."""

from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from packages.core.models.deployment import DeploymentStatus
from packages.deployment.readiness import DeploymentReadinessService


def report(signature=None):
    return {
        "checked_at": datetime.now(UTC).isoformat(),
        "signature": signature
        or {"inputs": '[{"type":"double"}]', "outputs": '[{"type":"double"}]'},
        "checks": dict.fromkeys(("schema_valid", "signature_valid", "artifact_available", "model_card_complete"), True),
        "check_details": {},
    }


def service(versions):
    checker = DeploymentReadinessService(AsyncMock())
    checker.registry.get_versions = AsyncMock(
        return_value=[SimpleNamespace(version=v, id=str(v)) for v in versions]
    )
    checker.registry.get_version = AsyncMock(
        side_effect=lambda _, v: SimpleNamespace(version=v, id=str(v))
    )
    checker.validation.check = AsyncMock(return_value=report())
    checker.live_health = AsyncMock(return_value=True)
    return checker


def deployment(version=3, status=DeploymentStatus.RUNNING):
    return SimpleNamespace(
        id="deployment", model_name="fraud", model_version=version, status=status
    )


@pytest.mark.asyncio
async def test_ready_uses_current_model_checks_and_actual_previous_registered_version():
    checker = service([1, 3])  # Version 2 does not exist.
    result = await checker.check(deployment(), refresh=True)
    assert result["status"] == "Ready"
    assert all(result["checks"].values())
    assert result["rollback"]["version"] == 1
    assert result["rollback"]["available"]


@pytest.mark.asyncio
async def test_version_one_checks_finish_but_no_target_produces_explained_warning():
    checker = service([1])
    result = await checker.check(deployment(1), refresh=True)
    assert all(result["checks"].values())
    assert result["status"] == "Warning"
    assert "No earlier" in result["rollback"]["reasons"][0]


@pytest.mark.asyncio
async def test_stopped_deployment_has_no_network_or_artifact_checks():
    checker = service([1, 3])
    result = await checker.check(deployment(status=DeploymentStatus.STOPPED), refresh=True)
    assert result["status"] == "Not Applicable"
    assert all(value is None for value in result["checks"].values())
    checker.live_health.assert_not_called()
    checker.validation.check.assert_not_called()


@pytest.mark.asyncio
async def test_all_green_current_checks_do_not_hide_incompatible_rollback_outputs():
    checker = service([1, 3])

    async def check(version, **kwargs):
        return (
            report()
            if version.version == 3
            else report({"inputs": '[{"type":"double"}]', "outputs": '[{"type":"string"}]'})
        )

    checker.validation.check.side_effect = check
    result = await checker.check(deployment(), refresh=True)
    assert all(result["checks"].values())
    assert result["status"] == "Warning"
    assert not result["rollback"]["available"]
    assert any("incompatible" in reason for reason in result["rollback"]["reasons"])


@pytest.mark.asyncio
async def test_live_endpoint_failure_cannot_be_ready_even_with_valid_artifact():
    checker = service([1, 3])
    checker.live_health.return_value = False
    result = await checker.check(deployment(), refresh=True)
    assert result["status"] == "Warning"
    assert result["checks"]["health"] is False
    assert result["rollback"]["available"]  # Current failure must not prevent recovery.


@pytest.mark.asyncio
async def test_selected_deployment_is_used_even_when_another_newer_instance_exists(tmp_path):
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    from packages.core.db.base import Base
    from packages.core.models.deployment import Deployment
    from packages.core.models.model_registry import ModelVersion
    from packages.rollback.coordinator import RollbackCoordinator

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'selection.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions.begin() as session:
        for identifier, version in (("selected", 3), ("newer", 5), ("target", 1)):
            session.add(
                Deployment(
                    id=identifier,
                    owner_id="owner",
                    model_name="fraud",
                    model_version=version,
                    port=8100 + version,
                    endpoint_url=f"http://localhost:{8100 + version}",
                    status=DeploymentStatus.RUNNING,
                )
            )
    async with sessions.begin() as session:
        coordinator = RollbackCoordinator(session)
        target = await session.get(Deployment, "target")
        coordinator._get_model_version = AsyncMock(return_value=ModelVersion(version=1))
        coordinator._start_target_container = AsyncMock(return_value=target)
        coordinator._check_health = AsyncMock(return_value=True)
        coordinator._update_registry_stages = AsyncMock()
        coordinator._stop_deployment = AsyncMock()
        record = await coordinator.execute_rollback(
            "fraud", target_version=1, deployment_id="selected"
        )
        assert record.deployment_id == "selected"
        assert record.from_version == 3
        assert coordinator._stop_deployment.await_args.args[0].id == "selected"
    await engine.dispose()
