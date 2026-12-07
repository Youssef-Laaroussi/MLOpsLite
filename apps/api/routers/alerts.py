"""Alerting, incident management, rules, and webhook channel REST endpoints (Issues #21, #22)."""

from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.api.dependencies import get_app_settings, get_db
from apps.api.config import Settings
from apps.api.errors import NotFoundError
from packages.alerting.dispatchers.manager import NotificationManager
from packages.alerting.engine import AlertEngine
from packages.alerting.rules import build_dispatcher, evaluate_rules, load_dispatchers, observe
from packages.core.models.alert import (
    Alert,
    AlertRule,
    AlertSeverity,
    AlertStatus,
    NotificationChannel,
)
from packages.core.schemas.alert import (
    AlertCreate,
    AlertListResponse,
    AlertResponse,
    AlertRuleCreate,
    AlertRuleResponse,
    AlertRuleUpdate,
    AlertRulePreviewRequest,
    AlertRulePreviewResponse,
    AlertSummaryResponse,
    NotificationChannelCreate,
    NotificationChannelResponse,
    RuleEvaluationResponse,
)
from packages.core.models.deployment import Deployment, DeploymentMetric
from packages.core.models.model_registry import RegisteredModel
from packages.core.models.monitoring import DriftEvaluation
from packages.core.security.dependencies import require_permission
from packages.core.security.rbac import Permission
from packages.core.security.dependencies import get_current_user
from packages.core.models.user import User

router = APIRouter(prefix="/api/v1/alerts", tags=["Alerts"])


async def _get_engine(session: AsyncSession = Depends(get_db)) -> AlertEngine:
    dispatchers = await load_dispatchers(session)
    notifier = NotificationManager(dispatchers=dispatchers)
    return AlertEngine(session=session, notification_manager=notifier)


# ── Alerts CRUD & Actions ──────────────────────────────────────────


@router.post("/", response_model=AlertResponse, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_permission(Permission.ALERT_CONFIGURE))])
async def create_alert(
    payload: AlertCreate,
    engine: AlertEngine = Depends(_get_engine),
) -> Any:
    """Manually trigger or ingest an alert event."""
    alert = await engine.trigger_alert(
        event_type=payload.event_type,
        title=payload.title,
        message=payload.message or payload.description or payload.title,
        severity=payload.severity,
        model_name=payload.model_name,
        deployment_id=payload.deployment_id,
        project_id=payload.project_id,
        details=payload.details_json,
    )
    if alert is None:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Alert suppressed by active cooldown window",
        )
    return alert


@router.get("/", response_model=AlertListResponse)
async def list_alerts(
    status: AlertStatus | None = Query(
        None, description="Filter by status (OPEN, ACKNOWLEDGED, RESOLVED)"
    ),
    severity: AlertSeverity | None = Query(
        None, description="Filter by severity (INFO, WARNING, HIGH, CRITICAL)"
    ),
    model_name: str | None = Query(None, description="Filter by model name"),
    limit: int = Query(50, ge=1, le=200),
    engine: AlertEngine = Depends(_get_engine),
) -> Any:
    """Query recent alerts and incident history."""
    alerts = await engine.list_alerts(
        status=status,
        severity=severity,
        model_name=model_name,
        limit=limit,
    )
    return {
        "alerts": alerts,
        "total": len(alerts),
    }


@router.get("/feed")
async def paginated_alerts(
    page: int = Query(1, ge=1), page_size: int = Query(25, ge=1, le=50),
    days: int = Query(7, ge=1, le=365), search: str = Query("", max_length=300),
    project_id: str | None = None, source: Literal["Model", "Deployment", "Dataset", "Service"] | None = None,
    severity: AlertSeverity | None = None,
    db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user),
) -> Any:
    from packages.alerting.feed import alert_feed
    return await alert_feed(db, user, page=page, page_size=page_size, days=days,
                           search=search, project_id=project_id, source=source, severity=severity)


@router.get("/summary", response_model=AlertSummaryResponse)
async def get_alerts_summary(
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Compute real KPI metrics: active criticals, warnings, 7d resolved, and MTTR in minutes."""
    # 1. Open critical count
    crit_q = select(func.count(Alert.id)).where(
        Alert.status != AlertStatus.RESOLVED,
        Alert.severity == AlertSeverity.CRITICAL,
    )
    crit_res = await db.execute(crit_q)
    open_critical = crit_res.scalar() or 0

    # 2. Open warning/high count
    warn_q = select(func.count(Alert.id)).where(
        Alert.status != AlertStatus.RESOLVED,
        Alert.severity.in_([AlertSeverity.WARNING, AlertSeverity.HIGH, AlertSeverity.INFO]),
    )
    warn_res = await db.execute(warn_q)
    open_warning = warn_res.scalar() or 0

    # 3. Resolved in last 7 days
    seven_days_ago = datetime.now(UTC) - timedelta(days=7)
    res_7d_q = select(func.count(Alert.id)).where(
        Alert.status == AlertStatus.RESOLVED,
        Alert.resolved_at >= seven_days_ago,
    )
    res_7d_res = await db.execute(res_7d_q)
    resolved_7d = res_7d_res.scalar() or 0

    # 4. Mean Time To Resolve (MTTR) across all resolved alerts
    resolved_alerts_q = select(Alert.created_at, Alert.resolved_at).where(
        Alert.status == AlertStatus.RESOLVED,
        Alert.resolved_at.is_not(None),
    )
    resolved_res = await db.execute(resolved_alerts_q)
    rows = resolved_res.all()
    mttr_minutes: float | None = None
    if rows:
        durations = [
            (resolved_at - created_at).total_seconds() / 60.0
            for created_at, resolved_at in rows
            if resolved_at and created_at and resolved_at >= created_at
        ]
        if durations:
            mttr_minutes = round(sum(durations) / len(durations), 1)

    return AlertSummaryResponse(
        open_critical=open_critical,
        open_warning=open_warning,
        resolved_7d=resolved_7d,
        mttr_minutes=mttr_minutes,
    )


@router.post("/{alert_id}/acknowledge", response_model=AlertResponse, dependencies=[Depends(require_permission(Permission.ALERT_ACKNOWLEDGE))])
async def acknowledge_alert(
    alert_id: str,
    user: str = Query("operator", description="Acknowledged by operator name"),
    engine: AlertEngine = Depends(_get_engine),
) -> Any:
    """Mark an alert as acknowledged."""
    alert = await engine.acknowledge_alert(alert_id, acknowledged_by=user)
    if alert is None:
        raise NotFoundError("Alert", alert_id)
    return alert


@router.post("/{alert_id}/resolve", response_model=AlertResponse, dependencies=[Depends(require_permission(Permission.ALERT_ACKNOWLEDGE))])
async def resolve_alert(
    alert_id: str,
    engine: AlertEngine = Depends(_get_engine),
) -> Any:
    """Mark an alert as resolved."""
    alert = await engine.resolve_alert(alert_id)
    if alert is None:
        raise NotFoundError("Alert", alert_id)
    return alert


# ── Alert Rules ────────────────────────────────────────────────────


@router.get("/rules", response_model=list[AlertRuleResponse])
async def list_alert_rules(
    db: AsyncSession = Depends(get_db),
) -> Any:
    """List all configured persistent alert threshold rules."""
    result = await db.execute(select(AlertRule).order_by(AlertRule.created_at.desc()))
    return list(result.scalars().all())


@router.post("/rules", response_model=AlertRuleResponse, status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_permission(Permission.ALERT_CONFIGURE))])
async def create_alert_rule(
    payload: AlertRuleCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
) -> Any:
    """Create and persist a new threshold alert rule in PostgreSQL."""
    await validate_rule_scope(db, user, payload.model_name, payload.deployment_id)
    if payload.notification_channel_ids:
        available = set((await db.scalars(select(NotificationChannel.id).where(
            NotificationChannel.id.in_(payload.notification_channel_ids),
            NotificationChannel.enabled.is_(True),
        ))).all())
        if available != set(payload.notification_channel_ids):
            raise HTTPException(422, "Choose active notification channels from your workspace.")
    rule = AlertRule(
        name=payload.name,
        metric=payload.metric,
        operator=payload.operator,
        threshold=payload.threshold,
        model_name=payload.model_name,
        deployment_id=payload.deployment_id,
        window_seconds=payload.window_seconds,
        min_requests=payload.min_requests,
        automatic=payload.automatic,
        severity=payload.severity,
        enabled=payload.enabled,
        notification_channel_ids=payload.notification_channel_ids,
    )
    db.add(rule)
    await db.flush()
    await db.refresh(rule)
    return rule


async def validate_rule_scope(db, user, model_name, deployment_id):
    if model_name and not await db.scalar(select(RegisteredModel.id).where(RegisteredModel.name == model_name, RegisteredModel.owner_id == user.id)):
        raise HTTPException(422, "Choose a model from your workspace.")
    if deployment_id:
        deployment = await db.scalar(select(Deployment).where(Deployment.id == deployment_id, Deployment.owner_id == user.id))
        if deployment is None or (model_name and deployment.model_name != model_name):
            raise HTTPException(422, "Choose a deployment of the selected model in your workspace.")


@router.post("/rules/preview", response_model=AlertRulePreviewResponse,
             dependencies=[Depends(require_permission(Permission.ALERT_CONFIGURE))])
async def preview_alert_rule(
    payload: AlertRulePreviewRequest,
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    user: User = Depends(get_current_user),
) -> Any:
    """Read actual observations without creating alerts or sending notifications."""
    await validate_rule_scope(db, user, payload.model_name, payload.deployment_id)
    if payload.window_seconds and payload.metric != "failed_deployments":
        from packages.alerting.window_metrics import observe_window
        observations = await observe_window(db, payload.metric, payload.window_seconds, owner_id=user.id,
            model_name=payload.model_name, deployment_id=payload.deployment_id, minimum=payload.min_requests)
    elif payload.metric == "error_rate":
        raise HTTPException(422, "Select an analysis window for the error rate.")
    else:
        observations = await observe(db, payload.metric)
        if payload.deployment_id:
            deployment = await db.scalar(select(Deployment).where(Deployment.id == payload.deployment_id, Deployment.owner_id == user.id))
            observations = {deployment.model_name: float(deployment.status.value == "FAILED")}
    if payload.model_name:
        observations = {name: value for name, value in observations.items() if name == payload.model_name}
    now = datetime.now(UTC)
    snapshot = payload.metric == "failed_deployments"
    truncated = False
    if snapshot:
        points = [{"model_name": name, "timestamp": now, "value": value} for name, value in observations.items()]
    elif payload.window_seconds and payload.metric in ("latency_p95_ms", "error_rate"):
        from packages.alerting.window_metrics import preview_windows
        points, truncated = await preview_windows(db, user.id, payload)
    else:
        if payload.metric == "drift_share":
            query = select(DriftEvaluation.model_name, DriftEvaluation.created_at, DriftEvaluation.drift_share)
            model_column, timestamp_column = DriftEvaluation.model_name, DriftEvaluation.created_at
        else:
            query = select(Deployment.model_name, DeploymentMetric.timestamp, DeploymentMetric.latency_p95_ms).join(
                Deployment, DeploymentMetric.deployment_id == Deployment.id,
            ).where(DeploymentMetric.latency_p95_ms.is_not(None))
            model_column, timestamp_column = Deployment.model_name, DeploymentMetric.timestamp
        query = query.where(timestamp_column >= now - timedelta(hours=payload.hours), timestamp_column <= now)
        if payload.model_name:
            query = query.where(model_column == payload.model_name)
        if payload.deployment_id:
            query = query.where((DriftEvaluation.deployment_id if payload.metric == "drift_share" else Deployment.id) == payload.deployment_id)
        rows = (await db.execute(query.order_by(timestamp_column.desc()).limit(501))).all()
        truncated = len(rows) > 500
        points = [{"model_name": name, "timestamp": timestamp, "value": value}
                  for name, timestamp, value in reversed(rows[:500])]
    return {
        "metric": payload.metric, "observations": observations,
        "points": points, "snapshot": snapshot, "history_truncated": truncated,
        "evaluation_interval_seconds": settings.evaluation_interval_seconds or (settings.alert_interval_seconds if payload.automatic else 0),
    }


@router.patch("/rules/{rule_id}", response_model=AlertRuleResponse, dependencies=[Depends(require_permission(Permission.ALERT_CONFIGURE))])
async def update_alert_rule(
    rule_id: str,
    payload: AlertRuleUpdate,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Enable or disable a threshold alert rule."""
    result = await db.execute(select(AlertRule).where(AlertRule.id == rule_id))
    rule = result.scalar_one_or_none()
    if not rule:
        raise NotFoundError("AlertRule", rule_id)
    rule.enabled = payload.enabled
    await db.flush()
    await db.refresh(rule)
    return rule


@router.delete("/rules/{rule_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_permission(Permission.ALERT_CONFIGURE))])
async def delete_alert_rule(
    rule_id: str,
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete a threshold alert rule."""
    result = await db.execute(select(AlertRule).where(AlertRule.id == rule_id))
    rule = result.scalar_one_or_none()
    if not rule:
        raise NotFoundError("AlertRule", rule_id)
    await db.delete(rule)
    await db.flush()


@router.post("/rules/evaluate", response_model=RuleEvaluationResponse, dependencies=[Depends(require_permission(Permission.ALERT_CONFIGURE))])
async def trigger_rule_evaluation(
    db: AsyncSession = Depends(get_db),
    engine: AlertEngine = Depends(_get_engine),
) -> Any:
    """Evaluate active rules against real PostgreSQL metrics."""
    evaluated, triggered = await evaluate_rules(db, engine)
    return {
        "evaluated": evaluated,
        "triggered": triggered,
    }


# ── Notification Channels ──────────────────────────────────────────


@router.get("/channels", response_model=list[NotificationChannelResponse])
async def list_notification_channels(
    db: AsyncSession = Depends(get_db),
) -> Any:
    """List configured outbound webhook notification channels."""
    result = await db.execute(
        select(NotificationChannel).order_by(NotificationChannel.created_at.desc())
    )
    return list(result.scalars().all())


@router.post(
    "/channels", response_model=NotificationChannelResponse, status_code=status.HTTP_201_CREATED
, dependencies=[Depends(require_permission(Permission.ALERT_CONFIGURE))])
async def create_notification_channel(
    payload: NotificationChannelCreate,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Add and persist a new Slack / Discord / Webhook outbound channel."""
    from packages.core.security.credential_vault import seal
    channel = NotificationChannel(
        name=payload.name,
        kind=payload.kind,
        url=str(payload.url),
        enabled=True,
        encrypted_headers=seal(payload.headers) if payload.headers else None,
        payload_fields=payload.payload_fields,
        custom_fields=payload.custom_fields,
    )
    db.add(channel)
    await db.flush()
    await db.refresh(channel)
    return channel


@router.delete("/channels/{channel_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(require_permission(Permission.ALERT_CONFIGURE))])
async def delete_notification_channel(
    channel_id: str,
    db: AsyncSession = Depends(get_db),
) -> None:
    """Delete a notification channel."""
    result = await db.execute(
        select(NotificationChannel).where(NotificationChannel.id == channel_id)
    )
    channel = result.scalar_one_or_none()
    if not channel:
        raise NotFoundError("NotificationChannel", channel_id)
    await db.delete(channel)
    await db.flush()


@router.post("/channels/{channel_id}/test", dependencies=[Depends(require_permission(Permission.ALERT_CONFIGURE))])
async def test_notification_channel(
    channel_id: str,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Dispatch a test synthetic event through the real dispatcher and record the result."""
    result = await db.execute(
        select(NotificationChannel).where(NotificationChannel.id == channel_id)
    )
    channel = result.scalar_one_or_none()
    if not channel:
        raise NotFoundError("NotificationChannel", channel_id)

    dummy_alert = Alert(
        id="test-ping",
        event_type="TEST_PROBE",
        severity=AlertSeverity.INFO,
        title="MLOpsLite Notification Probe",
        message=f"Synthetic test event sent to channel '{channel.name}'",
        model_name="mlite-core",
        status=AlertStatus.OPEN,
    )

    try:
        dispatcher = build_dispatcher(channel)
    except Exception as exc:
        raise HTTPException(422, "Channel credentials could not be read. Recreate this destination.") from exc
    delivered = False
    error_msg: str | None = None
    try:
        delivered = await dispatcher.dispatch(dummy_alert)
    except Exception as exc:
        error_msg = str(exc)

    channel.last_test_at = datetime.now(UTC)
    channel.last_test_ok = delivered
    await db.flush()

    return {
        "channel_id": channel.id,
        "name": channel.name,
        "delivered": delivered,
        "error": error_msg,
    }
