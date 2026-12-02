"""Continuous, persisted endpoint readiness with explicit transition thresholds."""
import asyncio
import logging
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import select

from packages.core.models.deployment import Deployment, DeploymentMetric, DeploymentStatus
from packages.core.models.monitoring import EndpointHealthState
from packages.deployment.serving_auth import serving_headers

logger = logging.getLogger(__name__)


def utc(value):
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value


def transition(previous, raw, failures, successes, policy):
    if raw == "unknown":
        return "unknown", 0, 0
    if raw == "degraded":
        return "degraded", 0, 0
    if raw == "unhealthy":
        failures += 1
        state = "unhealthy" if failures >= policy.endpoint_health_failure_threshold else (
            "degraded" if previous == "healthy" else previous)
        return state, failures, 0
    successes += 1
    state = "healthy" if previous == "healthy" or successes >= policy.endpoint_health_success_threshold else previous
    return state, 0, successes


async def observe(client, deployment):
    from apps.api.routers.deployments import endpoint_health_status

    # Use container DNS in Compose; use the registered URL outside container serving.
    url = (f"http://mlite-{deployment.model_name}-v{deployment.model_version}-{deployment.port}:8000"
           if deployment.container_id else deployment.endpoint_url.rstrip("/"))
    try:
        response = await client.get(f"{url}/ready", headers=serving_headers(deployment.config))
        try:
            body = response.json()
        except ValueError:
            return "unknown", "Readiness returned a non-JSON response.", response.status_code
        state = endpoint_health_status(response.status_code, body)
        reason = {"healthy": "Model readiness passed.", "unhealthy": "Model readiness failed.",
                  "degraded": "Endpoint reported degraded readiness.", "unknown": "Readiness could not be established."}[state]
        return state, reason, response.status_code
    except httpx.TimeoutException:
        return "unhealthy", "Readiness request timed out.", None
    except httpx.HTTPError:
        return "unhealthy", "Readiness connection failed.", None


async def collect_endpoint(session_factory, client, identifier, policy):
    async with session_factory.begin() as db:
        # One worker probes each deployment per interval; PostgreSQL skips peers' locks.
        deployment = await db.scalar(select(Deployment).where(
            Deployment.id == identifier, Deployment.status == DeploymentStatus.RUNNING,
        ).with_for_update(skip_locked=True))
        if deployment is None:
            return
        now = datetime.now(UTC)
        record = await db.get(EndpointHealthState, identifier)
        same_container = record is not None and record.container_id == deployment.container_id
        if same_container and record.checked_at and (now - utc(record.checked_at)).total_seconds() < policy.endpoint_health_interval_seconds:
            return
        if record is None:
            record = EndpointHealthState(deployment_id=identifier, state="unknown", failures=0, successes=0, history=[])
            db.add(record)
        if not same_container or not record.checked_at or (now - utc(record.checked_at)).total_seconds() > policy.endpoint_health_stale_seconds:
            record.state, record.failures, record.successes = "unknown", 0, 0
        raw, reason, code = await observe(client, deployment)
        metrics = (await db.scalars(select(DeploymentMetric).where(
            DeploymentMetric.deployment_id == identifier, DeploymentMetric.timestamp >= now - timedelta(minutes=5),
        ).order_by(DeploymentMetric.timestamp.desc()))).all()
        requests = sum(max(0, row.requests_count) for row in metrics)
        if raw == "healthy" and requests >= policy.endpoint_health_min_requests:
            errors = sum(max(0, row.error_count) for row in metrics if row.requests_count > 0)
            latest_p95 = next((row.latency_p95_ms for row in metrics if row.latency_p95_ms is not None), None)
            if errors / requests > policy.endpoint_health_error_rate:
                raw, reason = "degraded", f"5-minute error rate {errors / requests:.1%} exceeds {policy.endpoint_health_error_rate:.1%}."
            elif latest_p95 is not None and latest_p95 > policy.endpoint_health_latency_ms:
                raw, reason = "degraded", f"Latest reported p95 {latest_p95:g} ms exceeds {policy.endpoint_health_latency_ms:g} ms."
        state, failures, successes = transition(record.state, raw, record.failures, record.successes, policy)
        if state != record.state:
            record.changed_at = now
        if state != raw:
            reason += f" Confirming transition: {failures} failures, {successes} successes."
        record.state, record.probe_state = state, raw
        record.failures, record.successes = failures, successes
        record.checked_at, record.container_id, record.reason = now, deployment.container_id, reason
        record.history = [*(record.history or [])[-99:], {
            "checked_at": now.isoformat(), "state": state, "probe_state": raw,
            "reason": reason, "http_status": code,
        }]


async def collect_cycle(session_factory, policy):
    async with session_factory() as db:
        identifiers = (await db.scalars(select(Deployment.id).where(Deployment.status == DeploymentStatus.RUNNING))).all()
    semaphore = asyncio.Semaphore(8)
    async with httpx.AsyncClient(timeout=policy.endpoint_health_timeout_seconds) as client:
        async def collect(identifier):
            async with semaphore:
                try:
                    await collect_endpoint(session_factory, client, identifier, policy)
                except Exception:
                    logger.exception("Endpoint health collection failed for %s", identifier)
        await asyncio.gather(*(collect(identifier) for identifier in identifiers))


async def monitor_endpoints(session_factory=None, policy=None):
    from apps.api.config import get_settings
    from packages.core.db.session import async_session_factory

    session_factory, policy = session_factory or async_session_factory, policy or get_settings()
    while True:
        try:
            await collect_cycle(session_factory, policy)
        except Exception:
            logger.exception("Endpoint health collection cycle failed")
        await asyncio.sleep(policy.endpoint_health_interval_seconds)


async def endpoint_health_snapshot(db, policy, now=None):
    now = now or datetime.now(UTC)
    rows = (await db.execute(select(Deployment, EndpointHealthState).outerjoin(
        EndpointHealthState, EndpointHealthState.deployment_id == Deployment.id,
    ).where(Deployment.status == DeploymentStatus.RUNNING))).all()
    result = []
    for deployment, record in rows:
        fresh = bool(record and record.container_id == deployment.container_id and record.checked_at
                     and (now - utc(record.checked_at)).total_seconds() <= policy.endpoint_health_stale_seconds)
        result.append({
            "deployment_id": deployment.id, "state": record.state if fresh else "unknown",
            "checked_at": record.checked_at if record else None, "changed_at": record.changed_at if record else None,
            "reason": record.reason if fresh else "No recent readiness observation for this container.",
            "history": record.history if record else [],
        })
    return {"endpoints": result, "interval_seconds": policy.endpoint_health_interval_seconds,
            "stale_after_seconds": policy.endpoint_health_stale_seconds}
