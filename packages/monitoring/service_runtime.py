"""Read-only runtime measurements for the Services table."""
import asyncio
import socket
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from urllib.parse import urlsplit

from sqlalchemy import select
from sqlalchemy.engine import make_url

from packages.core.models.deployment import Deployment, DeploymentStatus


def _snapshot(container):
    state = container.attrs.get("State", {})
    if not state.get("Running"):
        return {"uptime_text": "Stopped", "resources_text": "Not running"}
    result = {}
    try:
        start = datetime.fromisoformat(state["StartedAt"].replace("Z", "+00:00"))
        if start.year >= 1970:
            result["uptime_seconds"] = max(0, int((datetime.now(UTC) - start).total_seconds()))
    except (KeyError, ValueError, TypeError):
        pass
    try:
        stats = container.stats(stream=False)
        cpu, previous = stats.get("cpu_stats", {}), stats.get("precpu_stats", {})
        delta = cpu.get("cpu_usage", {}).get("total_usage", 0) - previous.get("cpu_usage", {}).get("total_usage", 0)
        system = cpu.get("system_cpu_usage", 0) - previous.get("system_cpu_usage", 0)
        cores = cpu.get("online_cpus") or len(cpu.get("cpu_usage", {}).get("percpu_usage", []))
        result["cpu_percent"] = round(delta / system * cores * 100, 2) if system > 0 and delta >= 0 and cores else None
        memory = stats.get("memory_stats", {})
        used = memory.get("usage")
        cache = memory.get("stats", {}).get("inactive_file", memory.get("stats", {}).get("total_inactive_file", 0))
        result["memory_mb"] = round(max(0, used - cache) / 1024**2, 1) if used is not None else None
    except Exception:
        result["resources_text"] = "Unavailable"
    return result


def _matches(container, host, port):
    network = container.attrs.get("NetworkSettings", {})
    names = {container.name, container.attrs.get("Config", {}).get("Hostname")}
    for entry in network.get("Networks", {}).values():
        names.update(entry.get("Aliases") or [])
        names.add(entry.get("IPAddress"))
    if host in names:
        return True
    return host in {"localhost", "127.0.0.1", "::1", "host.docker.internal"} and any(
        str(binding.get("HostPort")) == str(port)
        for values in network.get("Ports", {}).values() for binding in values or []
    )


def _docker_measurements(endpoints, deployments):
    import docker
    client = docker.from_env(timeout=3)
    try:
        try:
            own = client.containers.get(socket.gethostname())
        except Exception:
            own = None
        project = (own.labels or {}).get("com.docker.compose.project") if own else None
        candidates = client.containers.list(all=True, filters={"label": f"com.docker.compose.project={project}"} if project else {})
        selected = {"api": own} if own else {}
        for key, (host, port) in endpoints.items():
            matches = [container for container in candidates if _matches(container, host, port)]
            if len(matches) == 1:
                selected[key] = matches[0]
        for deployment in deployments:
            if deployment.status == DeploymentStatus.RUNNING and deployment.container_id:
                try:
                    selected[deployment.id] = client.containers.get(deployment.container_id)
                except Exception:
                    pass
        with ThreadPoolExecutor(max_workers=6) as pool:
            results = dict(zip(selected, pool.map(_snapshot, selected.values())))
        info = client.info()
        results["Docker"] = {
            "uptime_text": "Not exposed", "uptime_note": "Docker Engine does not expose its start time through this API.",
            "resources_text": f"Host: {info.get('NCPU', '?')} CPUs · {info.get('MemTotal', 0) / 1024**3:.1f} GiB",
        }
        return results
    finally:
        client.close()


async def collect_service_runtime(settings, db):
    owner = db.info.get("workspace_user_id")
    deployments = list((await db.scalars(select(Deployment).where(Deployment.owner_id == owner))).all()) if owner else []
    url = make_url(settings.database_url)
    endpoints = {"Database": (url.host, url.port or 5432)}
    for key, address in (("MLflow", settings.mlflow_tracking_uri), ("MinIO", settings.minio_endpoint)):
        endpoint = urlsplit(address)
        endpoints[key] = (endpoint.hostname, endpoint.port or (443 if endpoint.scheme == "https" else 80))
    try:
        services = await asyncio.to_thread(_docker_measurements, endpoints, deployments)
    except Exception:
        services = {}
    unavailable = {"uptime_text": "Unavailable", "resources_text": "Unavailable"}
    for key in ("api", "Database", "MLflow", "MinIO", "Docker"):
        services.setdefault(key, dict(unavailable))
    services["Inference Gateway"] = {**services["api"], "resources_text": "Shared with API", "cpu_percent": None, "memory_mb": None}
    for deployment in deployments:
        stopped = deployment.status in (DeploymentStatus.STOPPED, DeploymentStatus.FAILED)
        services.setdefault(deployment.id, {"uptime_text": "Stopped" if stopped else "Unavailable",
                                            "resources_text": "Not running" if stopped else "Unavailable"})
    return {"observed_at": datetime.now(UTC).isoformat(), "services": services}
