"""Do not acknowledge a completed rollback before its database commit succeeds."""
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from apps.api.routers.rollback import rollback_deployment, rollback_model
from packages.core.schemas.rollback import RollbackRequest


@pytest.mark.asyncio
@pytest.mark.parametrize("by_model", [False, True])
@pytest.mark.parametrize("commit_fails", [False, True])
async def test_rollback_response_waits_for_commit(by_model, commit_fails):
    db = AsyncMock()
    if commit_fails:
        db.commit.side_effect = RuntimeError("Commit unavailable")
    deployment = SimpleNamespace(id="dep", model_name="qa-model")
    record = SimpleNamespace(id="rollback-record")
    coordinator = MagicMock()
    coordinator.execute_rollback = AsyncMock(return_value=record)
    coordinator._get_active_deployment = AsyncMock(return_value=deployment)
    service = MagicMock()
    service.get_deployment = AsyncMock(return_value=deployment)
    request = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"))
    user = SimpleNamespace(id="qa-user", email="qa@example.test", username="qa-user")
    with (
        patch("apps.api.routers.rollback.RollbackCoordinator", return_value=coordinator),
        patch("packages.deployment.service.DeploymentService", return_value=service),
        patch("packages.deployment.readiness.DeploymentReadinessService.target", new=AsyncMock(return_value={"available": True, "version": 1})),
        patch("apps.api.routers.rollback.AuditService") as audit,
    ):
        audit.return_value.log = AsyncMock()
        async def invoke():
            if by_model:
                return await rollback_model("qa-model", RollbackRequest(target_version=1), request, db, user, coordinator)
            return await rollback_deployment("dep", RollbackRequest(target_version=1), request, db, user)
        if commit_fails:
            with pytest.raises(RuntimeError, match="Commit unavailable"):
                await invoke()
        else:
            assert await invoke() is record
        db.commit.assert_awaited_once()
