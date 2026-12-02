"""Deployment audit records must capture outcome at action time."""
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from starlette.requests import Request

from apps.api.routers.deployments import create_deployment
from packages.core.models.deployment import DeploymentStatus
from packages.core.schemas.deployment import DeploymentCreate


@pytest.mark.asyncio
@pytest.mark.parametrize("state", [DeploymentStatus.RUNNING, DeploymentStatus.FAILED])
async def test_creation_audit_records_outcome(state):
    deployment = SimpleNamespace(id="d1", status=state, port=8001)
    service = SimpleNamespace(deploy_model=AsyncMock(return_value=deployment))
    with patch("apps.api.routers.deployments.AuditService.log", new_callable=AsyncMock) as log:
        await create_deployment(
            DeploymentCreate(model_name="fraud", model_version=2),
            Request({"type": "http", "headers": []}), AsyncMock(),
            SimpleNamespace(id="me", email="me@example.com"), service,
        )
    assert log.await_args.kwargs["changes"]["status"] == state.value


@pytest.mark.asyncio
async def test_health_sync_survives_new_database_session(tmp_path):
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
    from sqlalchemy import select
    from packages.core.models.audit import AuditLog, AuditAction
    from apps.api.routers.deployments import HealthSyncRequest, sync_deployment_health

    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'history.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(AuditLog.__table__.create)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    deployment = SimpleNamespace(id="d1", model_name="fraud", model_version=2)
    async with sessions() as session:
        service = SimpleNamespace(session=session, get_deployment=AsyncMock(return_value=deployment))
        with patch("apps.api.routers.deployments._probe_deployment_health", AsyncMock(return_value={"status": "healthy"})):
            result = await sync_deployment_health(HealthSyncRequest(deployment_ids=["d1", "d1"]),
                Request({"type": "http", "headers": []}),
                SimpleNamespace(id="me", email="me@example.com"), service)
        await session.commit()
    async with sessions() as session:
        event = (await session.execute(select(AuditLog).where(AuditLog.id == result["event_id"]))).scalar_one()
        assert event.action == AuditAction.DEPLOYMENT_HEALTH_SYNC
        assert event.user_id == "me"
        assert len(event.changes_json["results"]) == 1
        assert event.changes_json["results"][0]["status"] == "healthy"
    await engine.dispose()


@pytest.mark.asyncio
async def test_health_sync_rejects_inaccessible_deployments_before_probing():
    from apps.api.errors import NotFoundError
    from apps.api.routers.deployments import HealthSyncRequest, sync_deployment_health
    service = SimpleNamespace(session=AsyncMock(), get_deployment=AsyncMock(return_value=None))
    with patch("apps.api.routers.deployments._probe_deployment_health", new_callable=AsyncMock) as probe:
        with pytest.raises(NotFoundError):
            await sync_deployment_health(HealthSyncRequest(deployment_ids=["other-account"]),
                Request({"type": "http", "headers": []}),
                SimpleNamespace(id="me", email="me@example.com"), service)
        probe.assert_not_called()
