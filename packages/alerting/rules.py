"""Evaluates persisted AlertRules against real metrics stored in PostgreSQL."""

import operator
import logging
from datetime import UTC, datetime, timedelta
from collections.abc import Callable

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.alerting.dispatchers import (
    BaseDispatcher,
    DiscordDispatcher,
    SlackDispatcher,
    WebhookDispatcher,
)
from packages.alerting.engine import AlertEngine
from packages.core.models.alert import Alert, AlertRule, NotificationChannel
from packages.core.models.deployment import Deployment, DeploymentMetric, DeploymentStatus
from packages.core.models.model_registry import RegisteredModel
from packages.core.models.monitoring import DriftEvaluation

OPERATORS: dict[str, Callable[[float, float], bool]] = {
    ">": operator.gt,
    ">=": operator.ge,
    "<": operator.lt,
    "<=": operator.le,
}

_DISPATCHERS: dict[str, type[BaseDispatcher]] = {
    "SLACK": SlackDispatcher,
    "DISCORD": DiscordDispatcher,
    "WEBHOOK": WebhookDispatcher,
}


def build_dispatcher(channel: NotificationChannel) -> BaseDispatcher:
    from packages.core.security.credential_vault import unseal
    options = {"headers": unseal(channel.encrypted_headers), "payload_fields": channel.payload_fields,
               "custom_fields": channel.custom_fields} if channel.kind == "WEBHOOK" else {}
    dispatcher = _DISPATCHERS[channel.kind](channel.url, **options)
    dispatcher.workspace_owner_id = channel.owner_id
    dispatcher.channel_id = channel.id
    return dispatcher


async def load_dispatchers(session: AsyncSession) -> list[BaseDispatcher]:
    res = await session.execute(
        select(NotificationChannel).where(NotificationChannel.enabled.is_(True))
    )
    dispatchers = []
    for channel in res.scalars().all():
        try:
            dispatchers.append(build_dispatcher(channel))
        except Exception:
            logging.getLogger(__name__).warning("Could not load credentials for notification channel %s", channel.id)
    return dispatchers


def _latest_per_model(rows) -> dict[str, float]:
    """rows ordered newest-first as (model_name, value) -> keep first value per model."""
    out: dict[str, float] = {}
    for model, value in rows:
        if model is not None and value is not None:
            out.setdefault(model, float(value))
    return out


async def observe(session: AsyncSession, metric: str) -> dict[str, float]:
    """Return the current observed value of `metric` per model, read from real tables."""
    if metric == "drift_share":
        q = select(DriftEvaluation.model_name, DriftEvaluation.drift_share).order_by(
            DriftEvaluation.created_at.desc()
        )
        return _latest_per_model((await session.execute(q)).all())
    if metric == "latency_p95_ms":
        q = (
            select(Deployment.model_name, DeploymentMetric.latency_p95_ms)
            .join(Deployment, DeploymentMetric.deployment_id == Deployment.id)
            .order_by(DeploymentMetric.timestamp.desc())
        )
        return _latest_per_model((await session.execute(q)).all())
    if metric == "failed_deployments":
        q = (
            select(Deployment.model_name, func.sum(case((Deployment.status == DeploymentStatus.FAILED, 1), else_=0)))
            .group_by(Deployment.model_name)
        )
        return {m: float(c) for m, c in (await session.execute(q)).all()}
    raise ValueError(f"Unsupported metric: {metric}")


async def evaluate_rules(session: AsyncSession, engine: AlertEngine, *, automatic_only=False) -> tuple[int, list[Alert]]:
    """Evaluate every enabled rule; returns (rules evaluated, alerts actually created)."""
    rules = (
        (await session.execute(select(AlertRule).where(AlertRule.enabled.is_(True))))
        .scalars()
        .all()
    )
    cache: dict[str, dict[str, float]] = {}
    triggered: list[Alert] = []
    for rule in rules:
        seconds = getattr(rule, "window_seconds", None)
        if automatic_only and not getattr(rule, "automatic", False):
            continue
        target = getattr(rule, "deployment_id", None)
        key = (rule.metric, seconds, rule.owner_id, rule.model_name, target, getattr(rule, "min_requests", 20))
        if key not in cache:
            if seconds:
                from packages.alerting.window_metrics import observe_window
                cache[key] = await observe_window(session, rule.metric, seconds, owner_id=rule.owner_id,
                    model_name=rule.model_name, deployment_id=target, minimum=rule.min_requests)
            else:
                cache[key] = await observe(session, rule.metric)
                if target:
                    deployment = await session.scalar(select(Deployment).where(Deployment.id == target, Deployment.owner_id == rule.owner_id))
                    cache[key] = {deployment.model_name: float(deployment.status == DeploymentStatus.FAILED)} if deployment else {}
        for model, value in cache[key].items():
            if rule.model_name and model != rule.model_name:
                continue
            if not OPERATORS[rule.operator](value, rule.threshold):
                continue
            owner_id = await session.scalar(
                select(RegisteredModel.owner_id).where(RegisteredModel.name == model)
                .where(RegisteredModel.owner_id == rule.owner_id)
            )
            if not owner_id or getattr(rule, "owner_id", None) != owner_id:
                continue
            project_id = await session.scalar(
                select(RegisteredModel.project_id).where(RegisteredModel.name == model)
                .where(RegisteredModel.owner_id == rule.owner_id)
            )
            now = datetime.now(UTC)
            percent = rule.metric in ("drift_share", "error_rate")
            observed_text = f"{value * 100:g}%" if percent else f"{value:g} ms" if rule.metric == "latency_p95_ms" else f"{value:g}"
            threshold_text = f"{rule.threshold * 100:g}%" if percent else f"{rule.threshold:g} ms" if rule.metric == "latency_p95_ms" else f"{rule.threshold:g}"
            alert = await engine.trigger_alert(
                event_type=f"RULE_{rule.metric.upper()}",
                title=rule.name,
                message=f"{rule.metric}: {observed_text} ({rule.operator} {threshold_text}) on {model}" + (f" over the last {seconds // 60} minutes." if seconds else "."),
                severity=rule.severity,
                model_name=model,
                deployment_id=target,
                project_id=project_id,
                details={"rule_id": rule.id, "observed": value, "threshold": rule.threshold,
                         "metric": rule.metric, "window_seconds": seconds,
                         **({"start": (now-timedelta(seconds=seconds)).isoformat(), "end": now.isoformat()} if seconds else {}),
                         **({"notification_channel_ids": rule.notification_channel_ids}
                            if getattr(rule, "notification_channel_ids", None) is not None else {})},
            )
            if alert is not None:  # None => suppressed by cooldown (deduplicated)
                triggered.append(alert)
    return len(rules), triggered
