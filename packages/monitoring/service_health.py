"""Live subsystem probes and persisted 15-minute nearest-rank p95 timings."""
import asyncio
import json
import math
import time
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import delete, select

from packages.core.models.deployment import Deployment, DeploymentStatus
from packages.core.models.monitoring import ServiceHealthSample

WINDOW_SECONDS = 900


def percentile95(values):
    ordered = sorted(value for value in values if math.isfinite(value) and value >= 0)
    return round(ordered[math.ceil(.95 * len(ordered)) - 1], 1) if ordered else None


async def probe_gateway(db):
    """Check a real owned upstream through the same authenticated serving proxy."""
    from apps.api.routers.deployments import _proxy_inference, endpoint_health_status
    from packages.deployment.service import DeploymentService

    target = await db.scalar(select(Deployment).where(Deployment.status == DeploymentStatus.RUNNING)
                             .order_by(Deployment.id).limit(1))
    if target is None:
        return "unavailable"
    response = await asyncio.wait_for(_proxy_inference(target.id, DeploymentService(db), "ready"), timeout=3)
    state = endpoint_health_status(response.status_code, json.loads(response.body))
    return {"healthy": "online", "degraded": "degraded", "unknown": "unavailable"}.get(state, "offline")


def probe_docker():
    import docker
    client = docker.from_env(timeout=2)
    try:
        return "online" if client.ping() else "offline"
    finally:
        client.close()


async def collect_service_health(settings, db):
    async def database():
        await db.execute(select(1))
        return "online"

    async def http_probe(url):
        async with httpx.AsyncClient(timeout=2) as client:
            response = await client.get(url)
            return "online" if response.status_code == 200 else "offline"

    async def measured(name, probe):
        start = time.perf_counter()
        try:
            status = await probe()
        except Exception:
            status = "offline"
        return name, status, (time.perf_counter() - start) * 1000

    # Keep database operations sequential on the request's AsyncSession.
    results = [await measured("Database", database)]
    results.extend(await asyncio.gather(
        measured("MLflow", lambda: http_probe(f"{settings.mlflow_tracking_uri.rstrip('/')}/health")),
        measured("MinIO", lambda: http_probe(f"{settings.minio_endpoint.rstrip('/')}/minio/health/live")),
        measured("Docker", lambda: asyncio.to_thread(probe_docker)),
    ))
    samples = []
    if results[0][1] == "online":
        results.append(await measured("Inference Gateway", lambda: probe_gateway(db)))
        cutoff = datetime.now(UTC) - timedelta(seconds=WINDOW_SECONDS)
        # Explicit owner predicates also protect callers outside FastAPI's scoped dependency.
        owner = db.info["workspace_user_id"]
        await db.execute(delete(ServiceHealthSample).where(
            ServiceHealthSample.owner_id == owner, ServiceHealthSample.created_at < cutoff))
        for name, status, latency in results:
            if status == "online":
                db.add(ServiceHealthSample(service=name, latency_ms=latency, owner_id=owner))
        await db.flush()
        samples = (await db.scalars(select(ServiceHealthSample).where(
            ServiceHealthSample.owner_id == owner, ServiceHealthSample.created_at >= cutoff))).all()
    else:
        await db.rollback()
        results.append(("Inference Gateway", "unavailable", 0))
    return [{
        "name": name, "status": status,
        "latency": f"{latency:.1f}ms" if status == "online" else "—",
        "uptime": "Operational" if status == "online" else status.title(),
        "p95_response_time_ms": percentile95([row.latency_ms for row in samples if row.service == name]) if status == "online" else None,
        "sample_count": sum(row.service == name for row in samples), "window_seconds": WINDOW_SECONDS,
    } for name, status, latency in results]
