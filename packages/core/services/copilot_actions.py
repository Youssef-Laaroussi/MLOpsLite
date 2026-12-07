"""Typed, reviewed Copilot operations. Inference can prepare, never execute.

A durable append-only claim precedes side effects. A repeated or interrupted
confirmation never automatically retries a container operation.
"""

import time
from typing import Annotated, Literal
from uuid import uuid4

from cryptography.fernet import InvalidToken
from fastapi import HTTPException
from pydantic import BaseModel, Field, TypeAdapter
from sqlalchemy import select

from packages.core.models.alert import AlertRule
from packages.core.models.audit import AuditAction, AuditLog
from packages.core.models.deployment import Deployment
from packages.core.models.model_registry import RegisteredModel
from packages.core.models.user import User
from packages.core.schemas.alert import AlertRuleCreate
from packages.core.security.audit import AuditService
from packages.core.security.credential_vault import seal, unseal
from packages.core.security.rbac import Permission, has_permission
from packages.core.security.workspace import SCOPE_KEY


class RuleAction(AlertRuleCreate):
    operation: Literal["create_alert_rule"]
    # Copilot never configures outgoing messages or workspace-wide rules.
    notification_channel_ids: list[str] = Field(default_factory=list, max_length=0)
    model_name: str = Field(min_length=1, max_length=200)
    automatic: Literal[False] = False
    model_config = {"extra": "forbid"}


class DeployAction(BaseModel):
    operation: Literal["deploy_model"]
    model_name: str = Field(min_length=1, max_length=200)
    model_version: int = Field(ge=1)
    model_config = {"extra": "forbid"}


class StopAction(BaseModel):
    operation: Literal["stop_deployment"]
    deployment_id: str = Field(min_length=1, max_length=36)
    model_config = {"extra": "forbid"}


class RollbackAction(BaseModel):
    operation: Literal["rollback_deployment"]
    deployment_id: str = Field(min_length=1, max_length=36)
    target_version: int = Field(ge=1)
    reason: str = Field(min_length=1, max_length=1000)
    model_config = {"extra": "forbid"}


Action = Annotated[
    RuleAction | DeployAction | StopAction | RollbackAction, Field(discriminator="operation")
]
ACTION = TypeAdapter(Action)


class PrepareAction(BaseModel):
    action: Action
    model_config = {"extra": "forbid"}


PERMISSIONS = {
    "create_alert_rule": Permission.ALERT_CONFIGURE,
    "deploy_model": Permission.DEPLOYMENT_CREATE,
    "stop_deployment": Permission.DEPLOYMENT_STOP,
    "rollback_deployment": Permission.DEPLOYMENT_ROLLBACK,
}
AUDIT = {
    "create_alert_rule": AuditAction.ALERT_CONFIG_UPDATE,
    "deploy_model": AuditAction.DEPLOYMENT_CREATE,
    "stop_deployment": AuditAction.DEPLOYMENT_STOP,
    "rollback_deployment": AuditAction.DEPLOYMENT_ROLLBACK,
}


async def validate_target(db, user, action, project_id, *, lock=False):
    if db.info.get(SCOPE_KEY) != user.id:
        raise HTTPException(403, "An authenticated workspace is required.")
    if not has_permission(user.role, PERMISSIONS[action.operation]):
        raise HTTPException(403, "Your role does not allow this operation.")
    if isinstance(action, (StopAction, RollbackAction)) or getattr(action, "deployment_id", None):
        query = select(Deployment).where(
            Deployment.id == action.deployment_id, Deployment.owner_id == user.id
        )
        target = await db.scalar(query.with_for_update() if lock else query)
        if target is None or (project_id and target.project_id != project_id):
            raise HTTPException(404, "Deployment unavailable in the selected project.")
        if isinstance(action, RuleAction) and target.model_name != action.model_name:
            raise HTTPException(422, "Deployment must belong to the selected model.")
        if isinstance(action, (StopAction, RollbackAction)):
            if target.status.value != "RUNNING":
                raise HTTPException(409, "This operation requires a running deployment.")
            if isinstance(action, RollbackAction) and action.target_version >= target.model_version:
                raise HTTPException(422, "Choose an explicit earlier model version for rollback.")
            return {
                "id": target.id,
                "version": target.model_version,
                "status": target.status.value,
                "updated_at": target.updated_at.isoformat(),
                "model_name": target.model_name,
            }
    query = select(RegisteredModel).where(
        RegisteredModel.name == action.model_name, RegisteredModel.owner_id == user.id
    )
    model = await db.scalar(query.with_for_update() if lock else query)
    if model is None or (project_id and model.project_id != project_id):
        raise HTTPException(404, "Model unavailable in the selected project.")
    if isinstance(action, DeployAction):
        from packages.registry.service import ModelRegistryService

        if (
            await ModelRegistryService(db).get_version(action.model_name, action.model_version)
            is None
        ):
            raise HTTPException(404, "Registered model version unavailable.")
    return {"id": model.id, "project_id": model.project_id}


async def prepare_action(db, user, action, project_id=None):
    target = await validate_target(db, user, action, project_id)
    identifier = str(uuid4())
    parameters = action.model_dump(mode="json")
    token = seal(
        {
            "kind": "copilot_action",
            "id": identifier,
            "user_id": user.id,
            "project_id": project_id,
            "expires": time.time() + 600,
            "action": parameters,
            "target": target,
        }
    )
    return {
        "id": identifier,
        "operation": action.operation,
        "parameters": parameters,
        "target_label": getattr(action, "model_name", None) or f"{target['model_name']} · v{target['version']}",
        "token": token,
        "expires_in_seconds": 600,
        "status": "awaiting_confirmation",
    }


async def execute_operation(db, user, action, target):
    """Use the same operational services and rollback readiness gate as the REST API."""
    if isinstance(action, RuleAction):
        parameters = action.model_dump(exclude={"operation"})
        rule = AlertRule(**parameters)
        db.add(rule)
        await db.flush()
        return {
            "resource_id": rule.id,
            "status": "created",
            "enabled": rule.enabled,
            "href": "/app/alerts",
        }
    if isinstance(action, (DeployAction, StopAction)):
        from packages.deployment.service import DeploymentService

        service = DeploymentService(db)
        if isinstance(action, DeployAction):
            record = await service.deploy_model(
                action.model_name, action.model_version, project_id=target["project_id"]
            )
        else:
            record = await service.stop_deployment(action.deployment_id)
        if record is None:
            raise HTTPException(404, "Deployment unavailable.")
        return {
            "resource_id": record.id,
            "status": record.status.value,
            "model_version": record.model_version,
            "href": "/app/deployments",
        }
    from packages.core.models.rollback import RollbackTrigger
    from packages.deployment.readiness import DeploymentReadinessService
    from packages.rollback.coordinator import RollbackCoordinator

    deployment = await db.scalar(select(Deployment).where(Deployment.id == action.deployment_id))
    preflight = await DeploymentReadinessService(db).target(
        deployment, action.target_version, refresh=True, force=True
    )
    if not preflight["available"]:
        raise HTTPException(422, "Rollback readiness checks failed. Review deployment readiness.")
    record = await RollbackCoordinator(db).execute_rollback(
        model_name=deployment.model_name,
        target_version=action.target_version,
        reason=action.reason,
        trigger=RollbackTrigger.API,
        initiated_by=user.email or user.username,
        deployment_id=deployment.id,
    )
    return {
        "resource_id": record.id,
        "status": record.status.value,
        "from_version": record.from_version,
        "to_version": record.to_version,
        "href": "/app/deployments",
    }


async def confirm_action(db, user, token):
    try:
        envelope = unseal(token)
        if envelope.get("kind") != "copilot_action" or envelope.get("user_id") != user.id:
            raise ValueError("Invalid action")
        action = ACTION.validate_python(envelope["action"])
        identifier = envelope["id"]
    except (InvalidToken, ValueError, TypeError, KeyError) as exc:
        raise HTTPException(409, "Invalid action. Ask Copilot to prepare it again.") from exc
    if db.info.get(SCOPE_KEY) != user.id:
        raise HTTPException(403, "An authenticated workspace is required.")
    if not has_permission(user.role, PERMISSIONS[action.operation]):
        raise HTTPException(403, "Your role does not allow this operation.")
    # Serialize claims across workers, then commit the claim BEFORE external effects.
    await db.scalar(select(User).where(User.id == user.id).with_for_update())
    prior = (
        await db.scalars(
            select(AuditLog)
            .where(
                AuditLog.user_id == user.id,
                AuditLog.resource_type == "copilot_action",
                AuditLog.resource_id == identifier,
            )
            .order_by(AuditLog.timestamp.desc())
        )
    ).all()
    if prior:
        finished = next(
            (
                entry.changes_json
                for entry in prior
                if entry.changes_json.get("phase") == "finished"
            ),
            None,
        )
        if finished:
            return finished["result"]
        raise HTTPException(
            409,
            "This action was already submitted. Inspect the dashboard before preparing another action; its outcome may be pending or interrupted.",
        )
    if envelope.get("expires", 0) <= time.time():
        raise HTTPException(409, "Action expired. Ask Copilot to prepare it again.")
    target = await validate_target(db, user, action, envelope.get("project_id"))
    if target != envelope["target"]:
        raise HTTPException(409, "The target changed since review. Prepare the operation again.")
    await AuditService(db).log(
        action=AUDIT[action.operation],
        resource_type="copilot_action",
        resource_id=identifier,
        user_id=user.id,
        user_email=user.email,
        resource_name=action.operation,
        details={"phase": "started", "parameters": action.model_dump(mode="json")},
    )
    await db.commit()
    try:
        # Recheck after the claim transaction; other dashboard operations can change resources.
        if await validate_target(db, user, action, envelope.get("project_id"), lock=True) != target:
            raise HTTPException(409, "Target changed. No operation was executed.")
        result = await execute_operation(db, user, action, target)
        result = {"id": identifier, "operation": action.operation, **result}
        await AuditService(db).log(
            action=AUDIT[action.operation],
            resource_type="copilot_action",
            resource_id=identifier,
            user_id=user.id,
            user_email=user.email,
            resource_name=action.operation,
            details={"phase": "finished", "result": result},
        )
        await db.commit()
        return result
    except Exception as exc:
        await db.rollback()
        # The durable started claim remains. Do not retry an uncertain external side effect.
        if isinstance(exc, HTTPException):
            raise
        raise HTTPException(
            409,
            "Operation did not complete reliably. Inspect the dashboard before preparing another action.",
        ) from exc
