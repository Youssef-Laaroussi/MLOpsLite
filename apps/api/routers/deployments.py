"""Deployment management REST endpoints (Issues #11, #13).

CRUD, lifecycle control, and real-time health monitoring for container deployments.
"""

import asyncio
import json
from typing import Any, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.api.dependencies import get_db
from apps.api.errors import NotFoundError
from packages.core.models.audit import AuditAction
from packages.core.models.deployment import DeploymentStatus
from packages.core.models.user import User
from packages.core.schemas.deployment import (
    DeploymentCreate,
    DeploymentFeedbackCreate,
    DeploymentListResponse,
    DeploymentMetricResponse,
    DeploymentResponse,
)
from packages.core.security.audit import AuditService
from packages.core.security.dependencies import get_current_user, require_permission
from packages.core.security.rbac import Permission
from packages.deployment.server.schemas import PredictionRequest
from packages.deployment.service import DeploymentService
from packages.deployment.serving_auth import serving_headers

router = APIRouter(prefix="/api/v1/deployments", tags=["Deployments"])


def _get_service(session: AsyncSession = Depends(get_db)) -> DeploymentService:
    return DeploymentService(session)


@router.post(
    "/",
    response_model=DeploymentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission(Permission.DEPLOYMENT_CREATE))],
)
async def create_deployment(
    payload: DeploymentCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    service: DeploymentService = Depends(_get_service),
) -> Any:
    """Deploy a registered model version into an isolated inference container."""
    try:
        deployment = await service.deploy_model(
            model_name=payload.model_name,
            model_version=payload.model_version,
            requested_port=payload.port,
            project_id=payload.project_id,
            config=payload.config,
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc

    audit = AuditService(session=db)
    await audit.log(
        action=AuditAction.DEPLOYMENT_CREATE,
        resource_type="deployment",
        resource_id=deployment.id,
        resource_name=f"{payload.model_name}:v{payload.model_version}",
        user_id=current_user.id,
        user_email=current_user.email,
        ip_address=request.client.host if request.client else None,
        changes={
            "model_name": payload.model_name,
            "model_version": payload.model_version,
            "port": deployment.port,
        },
    )

    return deployment


@router.get("/", response_model=DeploymentListResponse)
async def list_deployments(
    project_id: str | None = Query(None, description="Filter by project ID"),
    status: DeploymentStatus | None = Query(None, description="Filter by status"),
    service: DeploymentService = Depends(_get_service),
) -> Any:
    """List all deployed model containers."""
    deployments = await service.list_deployments(project_id=project_id, status=status)
    return {
        "deployments": deployments,
        "total": len(deployments),
    }


@router.get("/{deployment_id}", response_model=DeploymentResponse)
async def get_deployment(
    deployment_id: str,
    service: DeploymentService = Depends(_get_service),
) -> Any:
    """Get metadata and current status of a specific deployment."""
    deployment = await service.get_deployment(deployment_id)
    if deployment is None:
        raise NotFoundError("Deployment", deployment_id)
    return deployment


@router.post(
    "/{deployment_id}/stop",
    response_model=DeploymentResponse,
    dependencies=[Depends(require_permission(Permission.DEPLOYMENT_STOP))],
)
async def stop_deployment(
    deployment_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    service: DeploymentService = Depends(_get_service),
) -> Any:
    """Halt and remove the deployment container, releasing its allocated port."""
    deployment = await service.stop_deployment(deployment_id)
    if deployment is None:
        raise NotFoundError("Deployment", deployment_id)

    audit = AuditService(session=db)
    await audit.log(
        action=AuditAction.DEPLOYMENT_STOP,
        resource_type="deployment",
        resource_id=deployment.id,
        resource_name=f"{deployment.model_name}:v{deployment.model_version}",
        user_id=current_user.id,
        user_email=current_user.email,
        ip_address=request.client.host if request.client else None,
        changes={"status": "STOPPED"},
    )

    return deployment


def endpoint_health_status(http_status: int, payload: Any) -> str:
    """A responding HTTP server is not necessarily a ready model endpoint."""
    body = payload if isinstance(payload, dict) else {}
    if isinstance(body.get("detail"), dict):
        body = body["detail"]
    state = str(body.get("status", "")).lower()
    if body.get("model_loaded") is False or state in {"unhealthy", "not_ready", "failed", "error"}:
        return "unhealthy"
    if http_status >= 500:
        return "unhealthy"
    if state == "degraded" or http_status == 429:
        return "degraded"
    if http_status == 200 and (body.get("model_loaded") is True or state in {"healthy", "ready", "ok"}):
        return "healthy"
    return "unknown"


@router.get("/{deployment_id}/health")
async def check_deployment_health(
    deployment_id: str,
    service: DeploymentService = Depends(_get_service),
) -> dict[str, Any]:
    """Probe the live health endpoint of the deployed container."""
    deployment = await service.get_deployment(deployment_id)
    if deployment is None:
        raise NotFoundError("Deployment", deployment_id)

    if deployment.status != DeploymentStatus.RUNNING:
        return {
            "deployment_id": deployment_id,
            "status": deployment.status.value,
            "healthy": False,
            "detail": f"Container status is {deployment.status.value}",
        }

    # Attempt HTTP probe: try endpoint_url, and if in Docker container fallback to host.docker.internal or container name
    urls_to_try = [f"{deployment.endpoint_url}/health"]
    if deployment.container_id:
        # If in docker, localhost:port refers to the api container itself; try container port 8000 directly via container name or host.docker.internal
        urls_to_try.append(f"http://host.docker.internal:{deployment.port}/health")
        try:
            c_name = f"mlite-{deployment.model_name}-v{deployment.model_version}-{deployment.port}"
            urls_to_try.append(f"http://{c_name}:8000/health")
        except Exception:
            pass

    last_error = None
    for health_url in urls_to_try:
        try:
            async with httpx.AsyncClient(timeout=2.0) as client:
                resp = await client.get(health_url)
                try:
                    payload = resp.json()
                except ValueError:
                    payload = resp.text
                health = endpoint_health_status(resp.status_code, payload)
                return {
                    "deployment_id": deployment_id,
                    "status": health,
                    "healthy": None if health == "unknown" else health == "healthy",
                    "http_status": resp.status_code,
                    "response": payload,
                }
        except Exception as exc:
            last_error = exc

    return {
        "deployment_id": deployment_id,
        "status": "unreachable",
        "healthy": False,
        "error": str(last_error),
    }


@router.get("/{deployment_id}/metrics", response_model=list[DeploymentMetricResponse])
async def get_deployment_metrics(
    deployment_id: str,
    limit: int = Query(50, ge=1, le=500),
    service: DeploymentService = Depends(_get_service),
) -> Any:
    """Fetch historical CPU, memory, and latency metrics for the deployment."""
    deployment = await service.get_deployment(deployment_id)
    if deployment is None:
        raise NotFoundError("Deployment", deployment_id)

    metrics = await service.get_metrics(deployment_id, limit=limit)
    return metrics


async def _proxy_inference(deployment_id, service, path, payload=None):
    deployment = await service.get_deployment(deployment_id)
    if deployment is None:
        raise NotFoundError("Deployment", deployment_id)
    if deployment.status != DeploymentStatus.RUNNING:
        raise HTTPException(409, "This deployment is not running.")
    name = f"mlite-{deployment.model_name}-v{deployment.model_version}-{deployment.port}"
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.request(
                "POST" if payload is not None else "GET", f"http://{name}:8000/{path}",
                json=payload, headers=serving_headers(deployment.config),
            )
        from fastapi.responses import JSONResponse
        return JSONResponse(response.json(), status_code=response.status_code)
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(502, "The inference container could not be reached.") from exc


class RolloutUpdate(BaseModel):
    mode: Literal["stable", "staging", "canary"]
    canary_id: str | None = None
    canary_percent: int = Field(0, ge=0, le=100, strict=True)
    model_config = {"extra": "forbid"}

    @model_validator(mode="after")
    def check_split(self):
        if self.mode == "canary" and (not self.canary_id or not self.canary_percent):
            raise ValueError("Select a Canary deployment and a percentage between 1 and 100.")
        if self.mode != "canary" and (self.canary_id or self.canary_percent):
            raise ValueError("Stable and Staging modes do not have a Canary allocation.")
        return self


@router.get("/rollouts/configurations")
async def list_rollout_configurations(service: DeploymentService = Depends(_get_service)):
    from packages.deployment.rollouts import rollout_config, rollout_view
    deployments = await service.list_deployments()
    indexed = {item.id: item for item in deployments}
    targets = {rollout_config(item).get("canary_id") for item in deployments}
    routes = [rollout_view(item, indexed.get(rollout_config(item).get("canary_id")))
              for item in deployments if item.id not in targets]
    return {"rollouts": [item for item in routes if item["active"]]}


@router.put("/{deployment_id}/rollout", dependencies=[Depends(require_permission(Permission.DEPLOYMENT_CREATE))])
async def configure_rollout(deployment_id: str, payload: RolloutUpdate, request: Request,
                            user: User = Depends(get_current_user), service: DeploymentService = Depends(_get_service)):
    from packages.deployment.rollouts import ROLLOUT_KEY, rollout_config, rollout_view
    from packages.registry.service import ModelRegistryService
    stable = await service.get_deployment(deployment_id)
    if stable is None:
        raise NotFoundError("Deployment", deployment_id)
    if stable.status != DeploymentStatus.RUNNING:
        raise HTTPException(409, "The Stable deployment must be running before configuring a rollout.")
    canary = None
    if payload.mode == "canary":
        canary = await service.get_deployment(payload.canary_id)
        if canary is None:
            raise NotFoundError("Deployment", payload.canary_id)
        if (canary.id == stable.id or canary.model_name != stable.model_name or
            canary.project_id != stable.project_id or canary.model_version == stable.model_version):
            raise HTTPException(422, "Canary must be another version of the same model and project.")
        if canary.status != DeploymentStatus.RUNNING:
            raise HTTPException(409, "The Canary deployment must be running.")
        for item in await service.list_deployments():
            if item.id not in {stable.id, canary.id} and rollout_config(item).get("canary_id") in {stable.id, canary.id}:
                raise HTTPException(409, "This deployment is already assigned to another rollout.")
        if rollout_config(canary).get("canary_id"):
            raise HTTPException(409, "A rollout with its own Canary cannot be used as a Canary target.")
        versions = [await ModelRegistryService(service.session).get_version(stable.model_name, number)
                    for number in (stable.model_version, canary.model_version)]
        if any(version is None or not version.mlflow_model_uri for version in versions):
            raise HTTPException(422, "Both versions require registered MLflow signatures.")
        def signatures():
            from mlflow.models import get_model_info

            from packages.tracking.mlflow_client import configure_mlflow_environment
            configure_mlflow_environment()
            values = [get_model_info(version.mlflow_model_uri).signature for version in versions]
            if any(not value or not value.inputs or not value.outputs for value in values):
                return None
            return [json.dumps({key: json.loads(value) if isinstance(value, str) else value
                                for key, value in signature.to_dict().items()}, sort_keys=True) for signature in values]
        try:
            schemas = await asyncio.wait_for(asyncio.to_thread(signatures), timeout=20)
        except Exception as exc:
            raise HTTPException(502, "Could not check rollout input/output compatibility.") from exc
        if not schemas or schemas[0] != schemas[1]:
            raise HTTPException(422, "Stable and Canary input/output signatures must match.")
    for item in ([canary] if payload.mode == "canary" and payload.canary_percent == 100 else [stable, canary]):
        if item is not None:
            try:
                ready = await asyncio.wait_for(_proxy_inference(item.id, service, "ready"), timeout=5)
            except TimeoutError as exc:
                raise HTTPException(409, f"Version {item.model_version} did not pass its readiness check in time.") from exc
            if ready.status_code != 200:
                raise HTTPException(409, f"Version {item.model_version} is not ready to serve requests.")
    previous = rollout_config(stable)
    configured = {"mode": payload.mode, "canary_id": payload.canary_id, "canary_percent": payload.canary_percent}
    stable.config = {**(stable.config or {}), ROLLOUT_KEY: configured}
    await service.session.flush()
    await AuditService(service.session).log(action=AuditAction.DEPLOYMENT_ROLLOUT_UPDATE,
        resource_type="deployment", resource_id=stable.id, resource_name=stable.model_name,
        user_id=user.id, user_email=user.email, ip_address=request.client.host if request.client else None,
        changes={"previous": previous, "current": configured})
    return rollout_view(stable, canary)


@router.post("/{deployment_id}/rollout/predict")
async def predict_rollout(deployment_id: str, payload: PredictionRequest, service: DeploymentService = Depends(_get_service)):
    from packages.deployment.rollouts import choose_target, rollout_config
    stable = await service.get_deployment(deployment_id)
    if stable is None:
        raise NotFoundError("Deployment", deployment_id)
    target_id, role = choose_target(stable.id, rollout_config(stable))
    target = await service.get_deployment(target_id)
    if target is None or target.model_name != stable.model_name or target.project_id != stable.project_id:
        raise HTTPException(409, "The configured rollout target is unavailable.")
    response = await _proxy_inference(target_id, service, "predict", payload.model_dump(exclude_none=True))
    response.headers["X-MLite-Deployment-Id"] = target_id
    response.headers["X-MLite-Model-Version"] = str(target.model_version)
    response.headers["X-MLite-Traffic-Role"] = role
    return response


@router.post("/{deployment_id}/predict")
async def predict_owned_deployment(deployment_id: str, payload: PredictionRequest,
                                   service: DeploymentService = Depends(_get_service)):
    return await _proxy_inference(deployment_id, service, "predict", payload.model_dump(exclude_none=True))


@router.get("/{deployment_id}/metadata")
async def owned_deployment_metadata(deployment_id: str, service: DeploymentService = Depends(_get_service)):
    return await _proxy_inference(deployment_id, service, "metadata")


@router.get("/{deployment_id}/ready")
async def owned_deployment_readiness(deployment_id: str, service: DeploymentService = Depends(_get_service)):
    return await _proxy_inference(deployment_id, service, "ready")


@router.post("/{deployment_id}/feedback", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_permission(Permission.MONITORING_CONFIGURE))])
async def ingest_prediction_feedback(
    deployment_id: str,
    payload: DeploymentFeedbackCreate,
    db: AsyncSession = Depends(get_db),
    service: DeploymentService = Depends(_get_service),
) -> dict[str, Any]:
    """Ingest delayed ground-truth feedback for a prediction (Issue #20)."""
    from packages.monitoring.model_monitor import ModelPerformanceMonitor

    deployment = await service.get_deployment(deployment_id)
    if deployment is None:
        raise NotFoundError("Deployment", deployment_id)

    monitor = ModelPerformanceMonitor(session=db)
    feedback = await monitor.ingest_feedback(
        deployment_id=deployment_id,
        prediction_id=payload.prediction_id,
        ground_truth=payload.ground_truth,
        predicted_value=payload.predicted_value,
        latency_ms=payload.latency_ms,
    )
    # Persist measured performance once enough real labelled predictions exist.
    # Previously feedback was stored but never reached the dashboard's history.
    from packages.core.models.monitoring import PredictionFeedback
    from packages.registry.service import ModelRegistryService

    history = (await db.execute(select(PredictionFeedback).where(
        PredictionFeedback.deployment_id == deployment_id,
    ).order_by(PredictionFeedback.created_at.desc()).limit(1000))).scalars().all()
    pairs = [item for item in history if item.ground_truth is not None and item.predicted_value is not None]
    if len(pairs) >= 5:
        registered = await ModelRegistryService(db).get_version(deployment.model_name, deployment.model_version)
        baseline = dict(registered.metrics or {}) if registered else {}
        if "f1_score" in baseline and "f1" not in baseline:
            baseline["f1"] = baseline["f1_score"]
        try:
            task_type = monitor.resolve_task_type((deployment.config or {}).get("task_type"), baseline)
            await monitor.record_performance_snapshot(
                model_name=deployment.model_name, deployment_id=deployment_id,
                task_type=task_type,
                y_true=[item.ground_truth for item in pairs],
                y_pred=[item.predicted_value for item in pairs], baseline_metrics=baseline,
            )
        except (ValueError, TypeError) as exc:
            raise HTTPException(422, "Feedback labels are incompatible with this model's task and existing labels.") from exc
    return {
        "id": feedback.id,
        "deployment_id": deployment_id,
        "prediction_id": feedback.prediction_id,
        "status": "ingested",
    }
