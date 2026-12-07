"""Rollback management REST endpoints (Issues #23, #24).

Manual rollback operations, rollback history, and auto-rollback policy management.
"""

from typing import Any

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.api.dependencies import get_db
from apps.api.errors import NotFoundError
from packages.core.models.audit import AuditAction
from packages.core.models.rollback import RollbackTrigger
from packages.core.models.user import User
from packages.core.schemas.rollback import (
    PolicyCreate,
    PolicyListResponse,
    PolicyResponse,
    RollbackListResponse,
    RollbackRequest,
    RollbackResponse,
)
from packages.core.security.audit import AuditService
from packages.core.security.dependencies import get_current_user, require_permission
from packages.core.security.rbac import Permission
from packages.rollback.coordinator import RollbackCoordinator, RollbackError
from packages.rollback.policies import AutoRollbackEvaluator

router = APIRouter(prefix="/api/v1", tags=["Rollback & Reliability"])


def _get_coordinator(session: AsyncSession = Depends(get_db)) -> RollbackCoordinator:
    return RollbackCoordinator(session)


def _get_evaluator(session: AsyncSession = Depends(get_db)) -> AutoRollbackEvaluator:
    return AutoRollbackEvaluator(session)


# ── Manual Rollback ──────────────────────────────────────────────


@router.post(
    "/deployments/{deployment_id}/rollback",
    response_model=RollbackResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission(Permission.DEPLOYMENT_ROLLBACK))],
)
async def rollback_deployment(
    deployment_id: str,
    payload: RollbackRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Any:
    """Initiate a rollback for a specific deployment.

    Atomically switches production traffic to the target model version
    and archives the faulty version.
    """
    coordinator = RollbackCoordinator(session=db)

    # Retrieve the deployment to get model_name
    from packages.deployment.service import DeploymentService

    service = DeploymentService(session=db)
    deployment = await service.get_deployment(deployment_id)
    if deployment is None:
        raise NotFoundError("Deployment", deployment_id)

    try:
        from packages.deployment.readiness import DeploymentReadinessService
        preflight = await DeploymentReadinessService(db).target(deployment, payload.target_version, refresh=True, force=True)
        if not preflight["available"]:
            raise RollbackError("; ".join(preflight["reasons"]))
        record = await coordinator.execute_rollback(
            deployment_id=deployment_id,
            model_name=deployment.model_name,
            target_version=preflight["version"],
            reason=payload.reason,
            trigger=RollbackTrigger.API,
            initiated_by=current_user.email or current_user.username,
        )

        audit = AuditService(session=db)
        await audit.log(
            action=AuditAction.DEPLOYMENT_ROLLBACK,
            resource_type="deployment",
            resource_id=deployment_id,
            resource_name=deployment.model_name,
            user_id=current_user.id,
            user_email=current_user.email,
            ip_address=request.client.host if request.client else None,
            changes={
                "target_version": payload.target_version,
                "reason": payload.reason,
                "record_id": record.id,
            },
        )

        # Make the completed rollback and its audit durable before the client
        # can refresh the dashboard; request-scoped cleanup can run after send.
        await db.commit()
        return record
    except RollbackError as exc:
        from fastapi import HTTPException

        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        )


@router.post(
    "/models/{model_name}/rollback",
    response_model=RollbackResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission(Permission.DEPLOYMENT_ROLLBACK))],
)
async def rollback_model(
    model_name: str,
    payload: RollbackRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    coordinator: RollbackCoordinator = Depends(_get_coordinator),
) -> Any:
    """Initiate a rollback by model name.

    Finds the active deployment for the model and rolls back to the
    specified or previous version.
    """
    try:
        from packages.deployment.readiness import DeploymentReadinessService
        deployment = await coordinator._get_active_deployment(model_name)
        if deployment is None:
            raise RollbackError("No active deployment found for this model.")
        preflight = await DeploymentReadinessService(db).target(deployment, payload.target_version, refresh=True, force=True)
        if not preflight["available"]:
            raise RollbackError("; ".join(preflight["reasons"]))
        record = await coordinator.execute_rollback(
            deployment_id=deployment.id,
            model_name=model_name,
            target_version=preflight["version"],
            reason=payload.reason,
            trigger=RollbackTrigger.API,
            initiated_by=current_user.email or current_user.username,
        )

        audit = AuditService(session=db)
        await audit.log(
            action=AuditAction.DEPLOYMENT_ROLLBACK,
            resource_type="model",
            resource_id=record.id,
            resource_name=model_name,
            user_id=current_user.id,
            user_email=current_user.email,
            ip_address=request.client.host if request.client else None,
            changes={
                "target_version": payload.target_version,
                "reason": payload.reason,
                "record_id": record.id,
            },
        )

        await db.commit()
        return record
    except RollbackError as exc:
        from fastapi import HTTPException

        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        )


# ── Rollback History ─────────────────────────────────────────────


@router.get("/rollbacks", response_model=RollbackListResponse)
async def list_rollbacks(
    model_name: str | None = Query(None, description="Filter by model name"),
    limit: int = Query(50, ge=1, le=500),
    coordinator: RollbackCoordinator = Depends(_get_coordinator),
) -> Any:
    """Query rollback audit log history."""
    records = await coordinator.get_rollback_history(model_name=model_name, limit=limit)
    return {"rollbacks": records, "total": len(records)}


@router.get("/rollbacks/{rollback_id}", response_model=RollbackResponse)
async def get_rollback(
    rollback_id: str,
    coordinator: RollbackCoordinator = Depends(_get_coordinator),
) -> Any:
    """Fetch details of a specific rollback operation."""
    record = await coordinator.get_rollback(rollback_id)
    if record is None:
        raise NotFoundError("RollbackRecord", rollback_id)
    return record


# ── Auto-Rollback Policies ──────────────────────────────────────


@router.post(
    "/rollback-policies",
    response_model=PolicyResponse,
    status_code=status.HTTP_201_CREATED,
dependencies=[Depends(require_permission(Permission.ROLLBACK_POLICY_MANAGE))])
async def create_policy(
    payload: PolicyCreate,
    evaluator: AutoRollbackEvaluator = Depends(_get_evaluator),
) -> Any:
    """Create a new auto-rollback policy."""
    policy = await evaluator.create_policy(
        model_name=payload.model_name,
        deployment_id=payload.deployment_id,
        enabled=payload.enabled,
        require_approval=payload.require_approval,
        metric=payload.metric,
        threshold=payload.threshold,
        evaluation_window_seconds=payload.evaluation_window_seconds,
        consecutive_violations=payload.consecutive_violations,
        cooldown_hours=payload.cooldown_hours,
    )
    return policy


@router.get("/rollback-policies", response_model=PolicyListResponse)
async def list_policies(
    model_name: str | None = Query(None, description="Filter by model name"),
    enabled_only: bool = Query(False, description="Only show enabled policies"),
    evaluator: AutoRollbackEvaluator = Depends(_get_evaluator),
) -> Any:
    """List all auto-rollback policies."""
    policies = await evaluator.list_policies(model_name=model_name, enabled_only=enabled_only)
    return {"policies": policies, "total": len(policies)}


@router.get("/rollback-policies/{policy_id}", response_model=PolicyResponse)
async def get_policy(
    policy_id: str,
    evaluator: AutoRollbackEvaluator = Depends(_get_evaluator),
) -> Any:
    """Fetch an auto-rollback policy by ID."""
    policy = await evaluator.get_policy(policy_id)
    if policy is None:
        raise NotFoundError("RollbackPolicy", policy_id)
    return policy


@router.patch("/rollback-policies/{policy_id}", response_model=PolicyResponse, dependencies=[Depends(require_permission(Permission.ROLLBACK_POLICY_MANAGE))])
async def update_policy(
    policy_id: str,
    payload: PolicyCreate,
    evaluator: AutoRollbackEvaluator = Depends(_get_evaluator),
) -> Any:
    """Update an auto-rollback policy."""
    policy = await evaluator.update_policy(
        policy_id,
        enabled=payload.enabled,
        require_approval=payload.require_approval,
        metric=payload.metric,
        threshold=payload.threshold,
        evaluation_window_seconds=payload.evaluation_window_seconds,
        consecutive_violations=payload.consecutive_violations,
        cooldown_hours=payload.cooldown_hours,
    )
    if policy is None:
        raise NotFoundError("RollbackPolicy", policy_id)
    return policy


@router.delete("/rollback-policies/{policy_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_permission(Permission.ROLLBACK_POLICY_MANAGE))])
async def delete_policy(
    policy_id: str,
    evaluator: AutoRollbackEvaluator = Depends(_get_evaluator),
) -> None:
    """Delete an auto-rollback policy."""
    deleted = await evaluator.delete_policy(policy_id)
    if not deleted:
        raise NotFoundError("RollbackPolicy", policy_id)


@router.post("/rollback-policies/evaluate", dependencies=[Depends(require_permission(Permission.ROLLBACK_POLICY_MANAGE))])
async def trigger_evaluation(
    evaluator: AutoRollbackEvaluator = Depends(_get_evaluator),
) -> Any:
    """Manually trigger evaluation of all enabled auto-rollback policies.

    Normally run by the background scheduler, but can be triggered
    manually for testing or immediate evaluation.
    """
    results = await evaluator.evaluate_all_policies()
    return {"evaluations": results, "total": len(results)}
