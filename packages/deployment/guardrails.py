"""Canary analysis and explicit, durable rollback of shared-endpoint traffic.

Health checks run without user traffic. Metrics are evaluated once per completed,
non-overlapping window. Missing data never authorizes promotion or rollback.
"""

import asyncio
import logging
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import select

from packages.core.models.alert import Alert, AlertSeverity
from packages.core.models.audit import AuditAction
from packages.core.models.deployment import Deployment, DeploymentMetric, DeploymentStatus
from packages.core.security.audit import AuditService
from packages.deployment.rollouts import ROLLOUT_KEY, rollout_config
from packages.deployment.serving_auth import serving_headers

logger = logging.getLogger(__name__)
DEFAULT_ANALYSIS = {
    "window_seconds": 300,
    "min_requests": 20,
    "error_rate_threshold": 0.05,
    "latency_p95_ms": 500.0,
    "failure_limit": 3,
    "health_failure_limit": 3,
}


def utc(value):
    if isinstance(value, str):
        value = datetime.fromisoformat(value)
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


async def ready(deployment) -> bool:
    if deployment is None or deployment.status != DeploymentStatus.RUNNING:
        return False
    name = f"mlite-{deployment.model_name}-v{deployment.model_version}-{deployment.port}"
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            result = await client.get(
                f"http://{name}:8000/ready", headers=serving_headers(deployment.config)
            )
        body = result.json()
        return (
            result.status_code == 200
            and isinstance(body, dict)
            and body.get("model_loaded") is True
            and body.get("status") == "ready"
        )
    except (httpx.HTTPError, ValueError):
        return False


async def lock_rollout(session, identifier):
    return await session.scalar(
        select(Deployment)
        .where(Deployment.id == identifier)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


async def abort_canary(session, stable_id, expected_canary_id, reason):
    """Called inside a transaction; row lock makes rollback and audit idempotent."""
    await session.flush()
    stable = await lock_rollout(session, stable_id)
    if stable is None:
        return False
    previous = dict(rollout_config(stable))
    if previous.get("mode") != "canary" or previous.get("canary_id") != expected_canary_id:
        return False  # Another worker/operator already changed this rollout.
    healthy = await ready(stable)
    event = "canary_aborted" if healthy else "canary_abort_blocked"
    if healthy:
        current = {
            **previous,
            "mode": "stable",
            "canary_id": None,
            "canary_percent": 0,
            "state": "aborted",
            "stable_ready": True,
            "reason": reason,
            "aborted_canary_id": expected_canary_id,
            "aborted_at": datetime.now(UTC).isoformat(),
        }
    else:
        current = {
            **previous,
            "state": "blocked",
            "abort_reason": reason,
            "reason": f"{reason} Stable is not ready; no safe rollback target.",
        }
    stable.config = {**(stable.config or {}), ROLLOUT_KEY: current}
    # Do not emit the same incident on every check while Stable remains unavailable.
    if healthy or previous.get("state") != "blocked":
        await AuditService(session).log(
            action=AuditAction.DEPLOYMENT_ROLLOUT_UPDATE,
            resource_type="deployment",
            resource_id=stable.id,
            resource_name=stable.model_name,
            changes={
                "event": event,
                "actor": "system",
                "reason": current["reason"],
                "previous": previous,
                "current": current,
                "model_version": stable.model_version,
            },
        )
        session.add(
            Alert(
                owner_id=stable.owner_id,
                project_id=stable.project_id,
                deployment_id=stable.id,
                model_name=stable.model_name,
                event_type="CANARY_ROLLBACK",
                severity=AlertSeverity.HIGH if healthy else AlertSeverity.CRITICAL,
                title="Canary aborted — Stable 100%" if healthy else "Canary rollback blocked",
                message=current["reason"],
                details_json={
                    "canary_id": expected_canary_id,
                    "actor": "system",
                    "analysis": previous.get("analysis"),
                    "last_measurement": previous.get("last_measurement"),
                    "error_failures": previous.get("error_failures", 0),
                    "latency_failures": previous.get("latency_failures", 0),
                },
            )
        )
    await session.flush()
    return healthy


async def analyze_canary(session, stable):
    config = dict(rollout_config(stable))
    if config.get("mode") != "canary":
        return
    now = datetime.now(UTC)
    last = config.get("checked_at")
    if last and (now - utc(last)).total_seconds() < 15:
        return  # Prevent multiple API workers counting one probe cycle repeatedly.
    canary = await session.scalar(
        select(Deployment).where(
            Deployment.id == config["canary_id"], Deployment.owner_id == stable.owner_id
        )
    )
    compatible = (
        canary is not None
        and canary.model_name == stable.model_name
        and canary.project_id == stable.project_id
        and canary.id != stable.id
        and canary.model_version != stable.model_version
    )
    policy = {**DEFAULT_ANALYSIS, **config.get("analysis", {})}
    config.setdefault("started_at", now.isoformat())
    if policy.get("latency_p95_ms") is None:
        policy["latency_p95_ms"] = DEFAULT_ANALYSIS["latency_p95_ms"]
    config["analysis"] = policy
    stable_ready = await ready(stable)
    healthy = compatible and await ready(canary)
    failures = 0 if healthy else int(config.get("health_failures", 0)) + 1
    config.update(
        checked_at=now.isoformat(),
        health_failures=failures,
        stable_ready=stable_ready,
        canary_ready=healthy,
    )
    if config.get("state") != "blocked":
        config["state"] = "running" if stable_ready and healthy else "degraded"
    reason = config.get("abort_reason") if config.get("state") == "blocked" else None
    if (
        not compatible
        or (canary is not None and canary.status != DeploymentStatus.RUNNING)
        or failures >= policy["health_failure_limit"]
    ):
        reason = f"Canary unavailable or failed {failures} consecutive readiness checks."
    # Only evaluate completed, disjoint windows wholly after this rollout began.
    seconds = policy["window_seconds"]
    end = datetime.fromtimestamp(int(now.timestamp()) // seconds * seconds, UTC)
    start = end - timedelta(seconds=seconds)
    began = utc(config.get("started_at", now.isoformat()))
    if compatible and start >= began and config.get("last_window_end") != end.isoformat():
        samples = list(
            (
                await session.scalars(
                    select(DeploymentMetric).where(
                        DeploymentMetric.deployment_id == canary.id,
                        DeploymentMetric.requests_count > 0,
                        DeploymentMetric.timestamp > start,
                        DeploymentMetric.timestamp <= end,
                    )
                )
            ).all()
        )
        total = sum(item.requests_count for item in samples)
        errors = sum(item.error_count for item in samples)
        rate = errors / total if total else None
        latencies = [item.latency_p95_ms for item in samples if item.latency_p95_ms is not None]
        latency = max(latencies) if latencies else None
        enough = total >= policy["min_requests"]
        error_breached = enough and rate > policy["error_rate_threshold"]
        latency_complete = enough and all(item.latency_p95_ms is not None for item in samples)
        latency_breached = enough and latency is not None and latency > policy["latency_p95_ms"]
        prior = rollout_config(stable)
        consecutive_window = prior.get("last_window_end") == start.isoformat()
        # Each alarm has its own consecutive-window counter. Alternating error
        # and latency breaches must not masquerade as one sustained alarm.
        error_failures = (
            (int(prior.get("error_failures", 0)) if consecutive_window else 0) + 1
            if error_breached
            else 0
        )
        latency_failures = (
            (int(prior.get("latency_failures", 0)) if consecutive_window else 0) + 1
            if latency_breached
            else 0
        )
        error_state = "inconclusive" if not enough else "failed" if error_breached else "passed"
        latency_state = (
            "failed" if latency_breached else "inconclusive" if not latency_complete else "passed"
        )
        analysis_state = (
            "failed"
            if "failed" in (error_state, latency_state)
            else "inconclusive"
            if "inconclusive" in (error_state, latency_state)
            else "passed"
        )
        config.update(
            last_window_end=end.isoformat(),
            analysis_state=analysis_state,
            error_state=error_state,
            latency_state=latency_state,
            error_failures=error_failures,
            latency_failures=latency_failures,
            metric_failures=max(error_failures, latency_failures),
            last_measurement={
                "window_start": start.isoformat(),
                "window_end": end.isoformat(),
                "requests": total,
                "errors": errors,
                "error_rate": rate,
                "max_sampled_p95_ms": latency,
            },
        )
        if error_failures >= policy["failure_limit"]:
            reason = f"Canary error rate {rate:.2%} exceeded {policy['error_rate_threshold']:.2%} for {error_failures} consecutive windows."
        elif latency_failures >= policy["failure_limit"]:
            reason = f"Canary maximum sampled p95 {latency:g} ms exceeded {policy['latency_p95_ms']:g} ms for {latency_failures} consecutive windows."
    stable.config = {**(stable.config or {}), ROLLOUT_KEY: config}
    if reason:
        await abort_canary(session, stable.id, config["canary_id"], reason)
    await session.flush()


async def monitor_canaries():
    """Independent controller; no browser visit or prediction is needed to run it."""
    from packages.core.db.session import async_session_factory

    while True:
        try:
            async with async_session_factory() as session:
                deployments = list((await session.scalars(select(Deployment))).all())
                identifiers = [
                    item.id for item in deployments if rollout_config(item).get("mode") == "canary"
                ]
            for identifier in identifiers:
                try:
                    async with async_session_factory.begin() as session:
                        stable = await lock_rollout(session, identifier)
                        if stable is not None:
                            await analyze_canary(session, stable)
                except Exception:
                    logger.exception("Canary analysis failed for %s", identifier)
        except Exception:
            logger.exception("Canary controller could not load rollouts")
        await asyncio.sleep(15)
