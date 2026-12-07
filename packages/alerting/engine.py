"""Alert engine for threshold evaluation, deduplication, cooldown, and notification dispatch."""

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from packages.alerting.dispatchers.manager import NotificationManager
from packages.core.models.alert import Alert, AlertSeverity, AlertStatus

logger = logging.getLogger(__name__)


class AlertEngine:
    """Evaluates incoming monitoring events, enforces cooldowns, and dispatches notifications."""

    DEFAULT_COOLDOWN_SECONDS = 3600  # 1 hour

    def __init__(
        self,
        session: AsyncSession,
        notification_manager: NotificationManager | None = None,
        cooldown_seconds: int = DEFAULT_COOLDOWN_SECONDS,
    ) -> None:
        self.session = session
        self.notifier = notification_manager or NotificationManager()
        self.cooldown_seconds = cooldown_seconds

    async def is_in_cooldown(
        self,
        event_type: str,
        model_name: str | None = None,
        deployment_id: str | None = None,
        rule_id: str | None = None,
    ) -> bool:
        """Check if an identical alert was recently created within the cooldown window."""
        cutoff = datetime.now(UTC) - timedelta(seconds=self.cooldown_seconds)

        conditions = [
            Alert.event_type == event_type,
            Alert.created_at >= cutoff,
            Alert.status != AlertStatus.RESOLVED,
        ]
        if model_name:
            conditions.append(Alert.model_name == model_name)
        if deployment_id:
            conditions.append(Alert.deployment_id == deployment_id)
        if rule_id:
            conditions.append(Alert.details_json["rule_id"].as_string() == rule_id)

        query = select(Alert).where(and_(*conditions)).limit(1)
        result = await self.session.execute(query)
        recent_alert = result.scalars().first()
        return recent_alert is not None

    async def trigger_alert(
        self,
        event_type: str,
        title: str,
        message: str,
        severity: AlertSeverity = AlertSeverity.WARNING,
        model_name: str | None = None,
        deployment_id: str | None = None,
        project_id: str | None = None,
        details: dict[str, Any] | None = None,
    ) -> Alert | None:
        """Evaluate cooldown, persist alert, and broadcast to notification channels."""
        # 1. Cooldown / deduplication check
        if await self.is_in_cooldown(event_type, model_name, deployment_id, (details or {}).get("rule_id")):
            logger.info("Alert suppressed by cooldown: %s for model=%s", event_type, model_name)
            return None

        # Background workers use an unscoped session; resolve the destination
        # owner from the resource instead of broadcasting across accounts.
        from packages.core.models.deployment import Deployment
        from packages.core.models.model_registry import RegisteredModel

        owner_id = self.session.info.get("workspace_user_id")
        if not isinstance(owner_id, str):
            owner_id = None
        if owner_id is None and model_name:
            owner_id = await self.session.scalar(select(RegisteredModel.owner_id).where(RegisteredModel.name == model_name))
        if owner_id is None and deployment_id:
            owner_id = await self.session.scalar(select(Deployment.owner_id).where(Deployment.id == deployment_id))
        if not isinstance(owner_id, str):
            owner_id = None
        # 2. Persist to DB
        alert = Alert(
            owner_id=owner_id,
            project_id=project_id,
            model_name=model_name,
            deployment_id=deployment_id,
            event_type=event_type,
            severity=severity,
            title=title,
            message=message,
            details_json=details,
            status=AlertStatus.OPEN,
        )
        self.session.add(alert)
        await self.session.flush()
        await self.session.refresh(alert)

        # 3. Broadcast to external channels asynchronously
        try:
            from packages.core.models.account_settings import AccountSettings
            account = await self.session.get(AccountSettings, owner_id) if owner_id else None
            # Once personal delivery is configured, its durable worker owns
            # channel switches, category filtering and digests. Avoid duplicates.
            explicit_destinations = details is not None and "notification_channel_ids" in details
            if explicit_destinations or not isinstance(account, AccountSettings) or not account.notifications:
                await self.notifier.broadcast_alert(alert)
        except Exception as exc:
            logger.warning("Notification broadcast failed: %s", exc)

        return alert

    async def acknowledge_alert(
        self, alert_id: str, acknowledged_by: str = "operator"
    ) -> Alert | None:
        """Transition alert status to ACKNOWLEDGED."""
        alert = await self.get_alert(alert_id)
        if alert is None:
            return None

        alert.status = AlertStatus.ACKNOWLEDGED
        alert.acknowledged_by = acknowledged_by
        await self.session.flush()
        await self.session.refresh(alert)
        return alert

    async def resolve_alert(self, alert_id: str) -> Alert | None:
        """Transition alert status to RESOLVED."""
        alert = await self.get_alert(alert_id)
        if alert is None:
            return None

        alert.status = AlertStatus.RESOLVED
        alert.resolved_at = datetime.now(UTC)
        await self.session.flush()
        await self.session.refresh(alert)
        return alert

    async def get_alert(self, alert_id: str) -> Alert | None:
        """Fetch alert by UUID."""
        query = select(Alert).where(Alert.id == alert_id)
        result = await self.session.execute(query)
        return result.scalar_one_or_none()

    async def list_alerts(
        self,
        status: AlertStatus | None = None,
        severity: AlertSeverity | None = None,
        model_name: str | None = None,
        limit: int = 50,
    ) -> list[Alert]:
        """Query alert history ordered by creation time descending."""
        query = select(Alert).order_by(Alert.created_at.desc()).limit(limit)
        if status:
            query = query.where(Alert.status == status)
        if severity:
            query = query.where(Alert.severity == severity)
        if model_name:
            query = query.where(Alert.model_name == model_name)

        result = await self.session.execute(query)
        return list(result.scalars().all())
