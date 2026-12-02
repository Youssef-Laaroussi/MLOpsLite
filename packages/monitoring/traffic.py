"""Complete, workspace-scoped traffic history from recorded counter deltas.

Reported p95 snapshots are averaged explicitly; this is not a fleet-wide percentile.
Missing dates remain null. No history is silently truncated to a sample limit.
"""

import math
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select

from packages.core.models.deployment import Deployment, DeploymentMetric


async def traffic_history(session, deployment_ids, days, timezone, *, now=None):
    try:
        zone = ZoneInfo(timezone)
    except (KeyError, ValueError) as exc:
        raise HTTPException(422, "Unknown IANA timezone.") from exc
    identifiers = set(deployment_ids)
    visible = set(
        (await session.scalars(select(Deployment.id).where(Deployment.id.in_(identifiers)))).all()
    )
    if visible != identifiers:
        raise HTTPException(404, "One or more deployments are unavailable in this workspace.")
    now = now or datetime.now(UTC)
    start = (now.astimezone(zone) - timedelta(days=days - 1)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    buckets = {
        (start + timedelta(days=index)).date().isoformat(): {
            "requests": 0,
            "errors": 0,
            "latencies": 0,
            "latency_sum": 0.0,
            "samples": 0,
        }
        for index in range(days)
    }
    query = select(
        DeploymentMetric.timestamp,
        DeploymentMetric.requests_count,
        DeploymentMetric.error_count,
        DeploymentMetric.latency_p95_ms,
    ).where(
        DeploymentMetric.deployment_id.in_(visible),
        DeploymentMetric.timestamp >= start.astimezone(UTC),
        DeploymentMetric.timestamp <= now,
    )
    invalid = 0
    async for timestamp, requests, errors, latency in await session.stream(
        query.execution_options(yield_per=1000)
    ):
        if requests <= 0:
            continue  # Health probe failures are not inference requests.
        if errors < 0 or errors > requests:
            invalid += 1
            continue
        observed = timestamp.replace(tzinfo=UTC) if timestamp.tzinfo is None else timestamp
        bucket = buckets[observed.astimezone(zone).date().isoformat()]
        bucket["requests"] += requests
        bucket["errors"] += errors
        bucket["samples"] += 1
        if latency is not None and math.isfinite(latency) and latency >= 0:
            bucket["latencies"] += 1
            bucket["latency_sum"] += latency
    series = [
        {
            "date": day,
            "requests": item["requests"] if item["samples"] else None,
            "errors": item["errors"] if item["samples"] else None,
            "p95": item["latency_sum"] / item["latencies"] if item["latencies"] else None,
            "rate": item["errors"] / item["requests"] * 100 if item["requests"] else None,
        }
        for day, item in buckets.items()
    ]
    requests = sum(item["requests"] for item in buckets.values())
    errors = sum(item["errors"] for item in buckets.values())
    latencies = sum(item["latencies"] for item in buckets.values())
    return {
        "series": series,
        "timezone": timezone,
        "latency_aggregation": "mean_reported_p95",
        "average_p95": sum(item["latency_sum"] for item in buckets.values()) / latencies
        if latencies
        else None,
        "error_rate": errors / requests * 100 if requests else None,
        "invalid_samples": invalid,
        "checked_at": now.isoformat(),
    }
