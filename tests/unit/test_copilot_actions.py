"""Actions require scoped targets and explicit confirmation; retries never repeat effects."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from packages.core.models.alert import AlertRule
from packages.core.models.deployment import Deployment
from packages.core.models.user import User, UserRole
from packages.core.security.credential_vault import seal, unseal
from packages.core.security.workspace import SCOPE_KEY
from packages.core.services import copilot_actions as actions
from tests.unit.security.test_workspace_api import workspace_client  # noqa: F401
from tests.unit.security.test_workspace_isolation import database  # noqa: F401


@pytest.fixture
async def action_db(database):  # noqa: F811
    engine = create_async_engine("sqlite+aiosqlite:///" + database.url.database)
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        db.info[SCOPE_KEY] = "a"
        user = await db.scalar(select(User).where(User.id == "a"))
        yield db, user
    await engine.dispose()


def rule(**extra):
    return actions.RuleAction(
        operation="create_alert_rule",
        name="Reviewed drift",
        model_name="model-a",
        metric="drift_share",
        threshold=0.2,
        **extra,
    )


@pytest.mark.asyncio
async def test_prepare_does_not_write_and_confirm_is_durable_idempotent(action_db):
    db, user = action_db
    before = len((await db.scalars(select(AlertRule))).all())
    proposal = await actions.prepare_action(db, user, rule(), "p-a")
    assert len((await db.scalars(select(AlertRule))).all()) == before
    result = await actions.confirm_action(db, user, proposal["token"])
    assert result["status"] == "created"
    created = await db.scalar(select(AlertRule).where(AlertRule.id == result["resource_id"]))
    assert created.owner_id == user.id and created.threshold == 0.2
    assert created.notification_channel_ids == []
    assert await actions.confirm_action(db, user, proposal["token"]) == result
    assert len((await db.scalars(select(AlertRule))).all()) == before + 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "action,project",
    [
        (rule(), "p-b"),
        (
            actions.RuleAction(
                operation="create_alert_rule",
                name="Foreign",
                model_name="model-b",
                metric="drift_share",
                threshold=0.2,
            ),
            None,
        ),
        (actions.StopAction(operation="stop_deployment", deployment_id="dep-b"), None),
        (
            actions.RuleAction(
                operation="create_alert_rule",
                name="Wrong model",
                model_name="model-b",
                deployment_id="dep-a",
                metric="drift_share",
                threshold=0.2,
            ),
            None,
        ),
    ],
)
async def test_foreign_and_mismatched_targets_rejected(action_db, action, project):
    db, user = action_db
    with pytest.raises(HTTPException) as error:
        await actions.prepare_action(db, user, action, project)
    assert error.value.status_code in (404, 422)


@pytest.mark.asyncio
async def test_confirmation_rejects_tamper_foreign_expired_and_role_change(action_db):
    db, user = action_db
    proposal = await actions.prepare_action(db, user, rule())
    envelope = unseal(proposal["token"])
    for token in (
        proposal["token"][:40] + "!" + proposal["token"][41:],
        seal({**envelope, "user_id": "b"}),
        seal({**envelope, "expires": 0}),
    ):
        with pytest.raises(HTTPException):
            await actions.confirm_action(db, user, token)
    user.role = UserRole.VIEWER
    with pytest.raises(HTTPException) as error:
        await actions.confirm_action(db, user, proposal["token"])
    assert error.value.status_code == 403


@pytest.mark.asyncio
async def test_changed_deployment_never_executes(action_db, monkeypatch):
    db, user = action_db
    proposal = await actions.prepare_action(
        db, user, actions.StopAction(operation="stop_deployment", deployment_id="dep-a")
    )
    deployment = await db.scalar(select(Deployment).where(Deployment.id == "dep-a"))
    deployment.model_version = 2
    await db.commit()
    execute = AsyncMock()
    monkeypatch.setattr(actions, "execute_operation", execute)
    with pytest.raises(HTTPException) as error:
        await actions.confirm_action(db, user, proposal["token"])
    assert error.value.status_code == 409
    execute.assert_not_awaited()


@pytest.mark.asyncio
async def test_interrupted_operation_cannot_be_automatically_retried(action_db, monkeypatch):
    db, user = action_db
    proposal = await actions.prepare_action(db, user, rule())
    execute = AsyncMock(side_effect=RuntimeError("private infrastructure error"))
    monkeypatch.setattr(actions, "execute_operation", execute)
    for _ in range(2):
        await db.refresh(user)
        with pytest.raises(HTTPException) as error:
            await actions.confirm_action(db, user, proposal["token"])
        assert "private infrastructure" not in str(error.value.detail)
    assert execute.await_count == 1


@pytest.mark.asyncio
async def test_deploy_and_stop_call_existing_services(action_db, monkeypatch):
    db, user = action_db
    service = SimpleNamespace(
        deploy_model=AsyncMock(
            return_value=SimpleNamespace(
                id="real-dep", status=SimpleNamespace(value="FAILED"), model_version=1
            )
        ),
        stop_deployment=AsyncMock(
            return_value=SimpleNamespace(
                id="dep-a", status=SimpleNamespace(value="STOPPED"), model_version=1
            )
        ),
    )
    monkeypatch.setattr("packages.deployment.service.DeploymentService", lambda *_: service)
    deploy = actions.DeployAction(operation="deploy_model", model_name="model-a", model_version=1)
    prepared = await actions.prepare_action(db, user, deploy, "p-a")
    result = await actions.confirm_action(db, user, prepared["token"])
    assert (
        result["status"] == "FAILED"
    )  # A returned failed container is never presented as successful.
    service.deploy_model.assert_awaited_once_with("model-a", 1, project_id="p-a")
    stop = await actions.prepare_action(
        db, user, actions.StopAction(operation="stop_deployment", deployment_id="dep-a")
    )
    assert (await actions.confirm_action(db, user, stop["token"]))["status"] == "STOPPED"
    service.stop_deployment.assert_awaited_once_with("dep-a")


@pytest.mark.asyncio
async def test_rollback_uses_readiness_gate_and_explicit_target(action_db, monkeypatch):
    db, user = action_db
    deployment = await db.scalar(select(Deployment).where(Deployment.id == "dep-a"))
    deployment.model_version = 2
    await db.commit()
    readiness = SimpleNamespace(target=AsyncMock(return_value={"available": False}))
    coordinator = SimpleNamespace(execute_rollback=AsyncMock())
    monkeypatch.setattr(
        "packages.deployment.readiness.DeploymentReadinessService", lambda *_: readiness
    )
    monkeypatch.setattr("packages.rollback.coordinator.RollbackCoordinator", lambda *_: coordinator)
    action = actions.RollbackAction(
        operation="rollback_deployment",
        deployment_id="dep-a",
        target_version=1,
        reason="Requested rollback",
    )
    proposal = await actions.prepare_action(db, user, action)
    with pytest.raises(HTTPException) as error:
        await actions.confirm_action(db, user, proposal["token"])
    assert error.value.status_code == 422
    coordinator.execute_rollback.assert_not_awaited()
    await db.refresh(user)
    readiness.target.return_value = {"available": True}
    coordinator.execute_rollback.return_value = SimpleNamespace(
        id="rollback", status=SimpleNamespace(value="COMPLETED"), from_version=2, to_version=1
    )
    proposal = await actions.prepare_action(db, user, action)
    result = await actions.confirm_action(db, user, proposal["token"])
    assert result["to_version"] == 1 and result["status"] == "COMPLETED"
    assert coordinator.execute_rollback.await_args.kwargs["target_version"] == 1


@pytest.mark.parametrize(
    "extra",
    [
        {"notification_channel_ids": ["channel-a"]},
        {"automatic": True},
        {"threshold": 20},
        {"shell": "echo unsafe"},
    ],
)
def test_no_outgoing_messages_automatic_rules_or_untyped_arguments(extra):
    parameters = {
        "operation": "create_alert_rule",
        "name": "Drift",
        "model_name": "model-a",
        "metric": "drift_share",
        "threshold": 0.2,
    }
    with pytest.raises(ValidationError):
        actions.ACTION.validate_python({**parameters, **extra})


@pytest.mark.asyncio
async def test_confirmation_http_contract(workspace_client):  # noqa: F811
    client, _ = workspace_client
    for payload in ({"token": "invalid"}, {"token": "invalid", "confirmed": False}):
        response = await client.post("/api/v1/copilot/actions/confirm", json=payload)
        assert response.status_code == 422
    response = await client.post(
        "/api/v1/copilot/actions/confirm", json={"token": "invalid", "confirmed": True}
    )
    assert response.status_code == 409
