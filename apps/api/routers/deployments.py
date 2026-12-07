"""Deployment management REST endpoints (Issues #11, #13).

CRUD, lifecycle control, and real-time health monitoring for container deployments.
"""

import asyncio
import json
from datetime import UTC, datetime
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
            "status": deployment.status.value,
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


@router.get("/{deployment_id}/logs", dependencies=[Depends(require_permission(Permission.DEPLOYMENT_VIEW))])
async def deployment_logs(deployment_id: str, tail: int = Query(200, ge=1, le=1000),
                          timestamps: bool = True, service: DeploymentService = Depends(_get_service)):
    deployment = await service.get_deployment(deployment_id)
    if deployment is None:
        raise NotFoundError("Deployment", deployment_id)
    if not deployment.container_id:
        raise HTTPException(409, "This deployment has no inference container.")
    def read_logs():
        client = service.docker_manager.client
        if client is None:
            raise RuntimeError("Docker is unavailable")
        return client.containers.get(deployment.container_id).logs(tail=tail, timestamps=timestamps).decode("utf-8", errors="replace")
    try:
        content = await asyncio.to_thread(read_logs)
    except Exception as exc:
        raise HTTPException(503, "Container logs could not be read. Check that the container and Docker are available.") from exc
    return {"deployment_id": deployment.id, "logs": content}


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

    return await _probe_deployment_health(deployment)


async def _probe_deployment_health(deployment) -> dict[str, Any]:
    deployment_id = deployment.id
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


class HealthSyncRequest(BaseModel):
    deployment_ids: list[str] = Field(min_length=1, max_length=100)
    model_config = {"extra": "forbid"}


@router.post("/health/sync")
async def sync_deployment_health(
    payload: HealthSyncRequest,
    request: Request,
    user: User = Depends(get_current_user),
    service: DeploymentService = Depends(_get_service),
):
    # Resolve every ID through the scoped session before making any network calls.
    deployments = []
    for identifier in dict.fromkeys(payload.deployment_ids):
        deployment = await service.get_deployment(identifier)
        if deployment is None:
            raise NotFoundError("Deployment", identifier)
        deployments.append(deployment)
    semaphore = asyncio.Semaphore(10)

    async def probe(item):
        async with semaphore:
            started = asyncio.get_running_loop().time()
            result = await _probe_deployment_health(item)
            return {"deployment_id": item.id, "model_name": item.model_name,
                    "model_version": item.model_version, "status": result["status"],
                    "checked_at": datetime.now(UTC).isoformat(),
                    "latency_ms": round((asyncio.get_running_loop().time() - started) * 1000, 2)}

    results = await asyncio.gather(*(probe(item) for item in deployments))
    entry = await AuditService(service.session).log(
        action=AuditAction.DEPLOYMENT_HEALTH_SYNC, resource_type="deployment",
        resource_name="Endpoint health checks", user_id=user.id, user_email=user.email,
        ip_address=request.client.host if request.client else None,
        changes={"results": results},
    )
    return {"results": results, "event_id": entry.id}


@router.get("/{deployment_id}/readiness")
async def deployment_readiness(deployment_id: str, target_version: int | None = Query(None, ge=1),
                               service: DeploymentService = Depends(_get_service)):
    from packages.deployment.readiness import DeploymentReadinessService
    deployment = await service.get_deployment(deployment_id)
    if deployment is None:
        raise NotFoundError("Deployment", deployment_id)
    return await DeploymentReadinessService(service.session).check(deployment, target_version=target_version)


@router.post("/{deployment_id}/readiness", dependencies=[Depends(require_permission(Permission.DEPLOYMENT_VIEW))])
async def verify_deployment_readiness(deployment_id: str, target_version: int | None = Query(None, ge=1), force_validation: bool = False,
                                      service: DeploymentService = Depends(_get_service)):
    from packages.deployment.readiness import DeploymentReadinessService
    deployment = await service.get_deployment(deployment_id)
    if deployment is None:
        raise NotFoundError("Deployment", deployment_id)
    return await DeploymentReadinessService(service.session).check(deployment, refresh=True, target_version=target_version, force=force_validation)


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
    import time
    request_started, request_status = time.perf_counter(), 502
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.request(
                "POST" if payload is not None else "GET", f"http://{name}:8000/{path}",
                json=payload, headers=serving_headers(deployment.config),
            )
        from fastapi.responses import JSONResponse
        request_status = response.status_code
        result = response.json()
        if path == "predict" and response.status_code == 200:
            from packages.monitoring.capture import capture_predictions
            result = await capture_predictions(service.session, deployment, payload, result)
        return JSONResponse(result, status_code=response.status_code)
    except (httpx.HTTPError, ValueError) as exc:
        request_status = 502
        raise HTTPException(502, "The inference container could not be reached.") from exc
    except HTTPException as exc:
        request_status = exc.status_code
        raise
    except Exception:
        request_status = 500
        raise
    finally:
        if path == "predict":
            from packages.alerting.window_metrics import record_request
            await record_request(deployment.id, (time.perf_counter()-request_started)*1000, request_status)


class RolloutAnalysis(BaseModel):
    window_seconds: int = Field(300, ge=30, le=3600)
    min_requests: int = Field(20, ge=1, le=100000)
    error_rate_threshold: float = Field(0.05, ge=0, le=1, allow_inf_nan=False)
    latency_p95_ms: float = Field(500.0, gt=0, allow_inf_nan=False)
    failure_limit: int = Field(3, ge=1, le=20)
    health_failure_limit: int = Field(3, ge=1, le=10)
    model_config = {"extra": "forbid"}


class RolloutUpdate(BaseModel):
    mode: Literal["stable", "staging", "canary"]
    analysis: RolloutAnalysis = Field(default_factory=RolloutAnalysis)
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
    targets = {rollout_config(item).get("canary_id") if rollout_config(item).get("mode") == "canary"
               else rollout_config(item).get("aborted_canary_id") for item in deployments}
    routes = [rollout_view(item, indexed.get(rollout_config(item).get("canary_id")))
              for item in deployments if item.id not in targets]
    return {"rollouts": [item for item in routes if item["active"]]}


@router.put("/{deployment_id}/rollout", dependencies=[Depends(require_permission(Permission.DEPLOYMENT_CREATE))])
async def configure_rollout(deployment_id: str, payload: RolloutUpdate, request: Request,
                            user: User = Depends(get_current_user), service: DeploymentService = Depends(_get_service)):
    from packages.deployment.guardrails import lock_rollout
    from packages.deployment.rollouts import ROLLOUT_KEY, rollout_config, rollout_view
    from packages.registry.service import ModelRegistryService
    stable = await lock_rollout(service.session, deployment_id)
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
    for item in ([] if payload.mode == "staging" else [stable, canary]):
        if item is not None:
            try:
                ready = await asyncio.wait_for(_proxy_inference(item.id, service, "ready"), timeout=5)
            except TimeoutError as exc:
                raise HTTPException(409, f"Version {item.model_version} did not pass its readiness check in time.") from exc
            if ready.status_code != 200:
                raise HTTPException(409, f"Version {item.model_version} is not ready to serve requests.")
    previous = rollout_config(stable)
    configured = {"mode": payload.mode, "canary_id": payload.canary_id, "canary_percent": payload.canary_percent,
                  "analysis": payload.analysis.model_dump(), "started_at": datetime.now(UTC).isoformat(),
                  "state": "running", "analysis_state": "pending", "stable_ready": True,
                  "canary_ready": True if canary else None}
    stable.config = {**(stable.config or {}), ROLLOUT_KEY: configured}
    await service.session.flush()
    await AuditService(service.session).log(action=AuditAction.DEPLOYMENT_ROLLOUT_UPDATE,
        resource_type="deployment", resource_id=stable.id, resource_name=stable.model_name,
        user_id=user.id, user_email=user.email, ip_address=request.client.host if request.client else None,
        changes={"previous": previous, "current": configured,
                 "model_version": stable.model_version,
                 "canary_version": canary.model_version if canary else None})
    return rollout_view(stable, canary)


@router.post("/{deployment_id}/rollout/predict", dependencies=[Depends(require_permission(Permission.DEPLOYMENT_PREDICT))])
async def predict_rollout(deployment_id: str, payload: PredictionRequest, service: DeploymentService = Depends(_get_service)):
    from packages.deployment.guardrails import abort_canary, ready
    from packages.deployment.rollouts import choose_target, rollout_config, rollout_view
    stable = await service.get_deployment(deployment_id)
    if stable is None:
        raise NotFoundError("Deployment", deployment_id)
    config = rollout_config(stable)
    canary = await service.get_deployment(config.get("canary_id")) if config.get("mode") == "canary" else None
    invalid_canary = config.get("mode") == "canary" and (canary is None or canary.status != DeploymentStatus.RUNNING
        or canary.model_name != stable.model_name or canary.project_id != stable.project_id
        or canary.id == stable.id or canary.model_version == stable.model_version)
    if invalid_canary:
        # No prediction was sent yet: switching this request to Stable is safe.
        applied = await abort_canary(service.session, stable.id, config.get("canary_id"), "Canary deployment is stopped, missing or incompatible.")
        await service.session.commit()  # Preserve the incident even when no safe fallback exists.
        if not applied:
            # A concurrent operator may have changed the route while we waited for its lock.
            await service.session.refresh(stable)
        config = rollout_config(stable)
        canary = None if config.get("mode") != "canary" else canary
    route = rollout_view(stable, canary)
    if config.get("mode") != "staging" and not route["available"]:
        raise HTTPException(503, route["unavailable_reason"])
    target_id, role = choose_target(stable.id, config)
    target = await service.get_deployment(target_id)
    if target is None or target.model_name != stable.model_name or target.project_id != stable.project_id:
        raise HTTPException(503, "The configured rollout target is unavailable.")
    try:
        response = await _proxy_inference(target_id, service, "predict", payload.model_dump(exclude_none=True))
    except HTTPException as exc:
        if role == "canary" and exc.status_code >= 500 and not await ready(target):
            await abort_canary(service.session, stable.id, target.id, "Canary prediction failed and its readiness check failed.")
            await service.session.commit()
        raise
    if role == "canary" and response.status_code >= 500 and not await ready(target):
        await abort_canary(service.session, stable.id, target.id, f"Canary prediction returned HTTP {response.status_code} and its readiness check failed.")
        await service.session.commit()
        # Do not replay a request whose execution on the Canary may have started.
    response.headers["X-MLite-Deployment-Id"] = target_id
    response.headers["X-MLite-Model-Version"] = str(target.model_version)
    response.headers["X-MLite-Traffic-Role"] = role
    response.headers["X-MLite-Rollout-State"] = rollout_config(stable).get("state", "running")
    return response


@router.post("/{deployment_id}/predict", dependencies=[Depends(require_permission(Permission.DEPLOYMENT_PREDICT))])
async def predict_owned_deployment(deployment_id: str, payload: PredictionRequest,
                                   service: DeploymentService = Depends(_get_service)):
    return await _proxy_inference(deployment_id, service, "predict", payload.model_dump(exclude_none=True))


@router.get("/{deployment_id}/metadata")
async def owned_deployment_metadata(deployment_id: str, service: DeploymentService = Depends(_get_service)):
    return await _proxy_inference(deployment_id, service, "metadata")


@router.get("/{deployment_id}/test-input")
async def deployment_test_input(deployment_id: str, service: DeploymentService = Depends(_get_service)):
    """Inspect the owned registered version's schema and logged example; no inference."""
    from packages.deployment.input_contract import load_input_contract
    from packages.registry.service import ModelRegistryService

    deployment = await service.get_deployment(deployment_id)
    if deployment is None:
        raise NotFoundError("Deployment", deployment_id)
    version = await ModelRegistryService(service.session).get_version(deployment.model_name, deployment.model_version)
    if version is None:
        raise NotFoundError("Model version", str(deployment.model_version))
    uri = version.mlflow_model_uri or version.artifact_path
    if not uri:
        raise HTTPException(409, "This model version has no registered artifact. Enter your own test data.")
    try:
        contract = await asyncio.wait_for(asyncio.to_thread(load_input_contract, uri), timeout=20)
    except Exception as exc:
        raise HTTPException(502, "The model schema could not be read. Retry or enter your own JSON data.") from exc
    return {"model": deployment.model_name, "version": str(deployment.model_version), **contract}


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

    if payload.dataset_version_id is not None:
        from packages.core.models.dataset import DatasetVersion
        if await db.scalar(select(DatasetVersion.id).where(DatasetVersion.id == payload.dataset_version_id)) is None:
            raise NotFoundError("DatasetVersion", payload.dataset_version_id)
    monitor = ModelPerformanceMonitor(session=db)
    feedback = await monitor.ingest_feedback(
        deployment_id=deployment_id,
        prediction_id=payload.prediction_id,
        ground_truth=payload.ground_truth,
        predicted_value=payload.predicted_value,
        latency_ms=payload.latency_ms,
        dataset_version_id=payload.dataset_version_id,
    )
    # Persist measured performance once enough real labelled predictions exist.
    # Previously feedback was stored but never reached the dashboard's history.
    from packages.core.models.monitoring import PredictionFeedback
    from packages.registry.service import ModelRegistryService

    history = (await db.execute(select(PredictionFeedback).where(
        PredictionFeedback.deployment_id == deployment_id,
        PredictionFeedback.dataset_version_id == payload.dataset_version_id,
    ).order_by(PredictionFeedback.created_at.desc()).limit(1000))).scalars().all()
    pairs = list({item.prediction_id: item for item in reversed(history) if item.ground_truth is not None and item.predicted_value is not None}.values())
    from packages.core.models.online_monitoring import OnlineMonitor
    online = await db.scalar(select(OnlineMonitor).where(OnlineMonitor.deployment_id == deployment_id))
    if len(pairs) >= 5 and online is None:
        registered = await ModelRegistryService(db).get_version(deployment.model_name, deployment.model_version)
        baseline = dict(registered.metrics or {}) if registered else {}
        if "f1_score" in baseline and "f1" not in baseline:
            baseline["f1"] = baseline["f1_score"]
        try:
            task_type = monitor.resolve_task_type((deployment.config or {}).get("task_type"), baseline)
            await monitor.record_performance_snapshot(
                model_name=deployment.model_name, deployment_id=deployment_id,
                task_type=task_type, model_version=deployment.model_version, dataset_version_id=payload.dataset_version_id,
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
