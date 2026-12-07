"""Unit tests for AlertEngine threshold evaluation, cooldown, and lifecycle states (Issue #21)."""

from unittest.mock import AsyncMock, MagicMock

import pytest

from packages.alerting.dispatchers.manager import NotificationManager
from packages.alerting.engine import AlertEngine
from packages.core.models.alert import Alert, AlertSeverity, AlertStatus


class TestAlertEngine:
    """Test alert creation, cooldown suppression, acknowledgement, and resolution."""

    @pytest.mark.asyncio
    async def test_trigger_alert_creates_and_broadcasts(self):
        session = AsyncMock()
        notifier = MagicMock(spec=NotificationManager)
        notifier.broadcast_alert = AsyncMock(return_value=[True])

        engine = AlertEngine(session=session, notification_manager=notifier)
        engine.is_in_cooldown = AsyncMock(return_value=False)

        alert = await engine.trigger_alert(
            event_type="DATA_DRIFT",
            title="High data drift detected",
            message="Feature 'transaction_amount' shifted significantly",
            severity=AlertSeverity.HIGH,
            model_name="fraud-detector",
        )

        assert alert is not None
        assert alert.event_type == "DATA_DRIFT"
        assert alert.severity == AlertSeverity.HIGH
        assert alert.status == AlertStatus.OPEN
        session.add.assert_called_once()
        notifier.broadcast_alert.assert_called_once()

    @pytest.mark.asyncio
    async def test_cooldown_suppresses_duplicate_alert(self):
        session = AsyncMock()
        notifier = MagicMock(spec=NotificationManager)

        engine = AlertEngine(session=session, notification_manager=notifier)
        engine.is_in_cooldown = AsyncMock(return_value=True)  # Already fired recently

        alert = await engine.trigger_alert(
            event_type="DATA_DRIFT",
            title="High data drift detected",
            message="Feature shifted",
            severity=AlertSeverity.HIGH,
            model_name="fraud-detector",
        )

        assert alert is None
        session.add.assert_not_called()

    @pytest.mark.asyncio
    async def test_acknowledge_and_resolve_lifecycle(self):
        session = AsyncMock()
        existing_alert = Alert(
            id="al-123",
            event_type="CONTAINER_CRASH",
            title="Container crashed",
            message="Exited with code 137",
            status=AlertStatus.OPEN,
        )

        engine = AlertEngine(session=session)
        engine.get_alert = AsyncMock(return_value=existing_alert)

        # Acknowledge
        acked = await engine.acknowledge_alert("al-123", acknowledged_by="alice")
        assert acked.status == AlertStatus.ACKNOWLEDGED
        assert acked.acknowledged_by == "alice"

        # Resolve
        resolved = await engine.resolve_alert("al-123")
        assert resolved.status == AlertStatus.RESOLVED
        assert resolved.resolved_at is not None


@pytest.mark.asyncio
async def test_evaluated_rule_keeps_model_project_for_dashboard_filters():
    from types import SimpleNamespace

    from packages.alerting.rules import evaluate_rules

    session = AsyncMock()
    result = MagicMock()
    result.scalars.return_value.all.return_value = [SimpleNamespace(
        id="rule-1", name="Drift warning", metric="drift_share", operator=">",
        threshold=0.2, model_name="iris", severity=AlertSeverity.WARNING, owner_id="owner-iris",
    )]
    session.execute.return_value = result
    session.scalar.side_effect = ["owner-iris", "project-iris"]
    engine = MagicMock()
    engine.trigger_alert = AsyncMock(return_value=Alert(id="alert-1"))
    from unittest.mock import patch
    with patch("packages.alerting.rules.observe", AsyncMock(return_value={"iris": 0.4})):
        count, alerts = await evaluate_rules(session, engine)
    assert count == 1 and len(alerts) == 1
    assert engine.trigger_alert.call_args.kwargs["project_id"] == "project-iris"


@pytest.mark.asyncio
async def test_explicit_rule_routing_bypasses_account_defaults_without_losing_rule_identity():
    from packages.core.models.account_settings import AccountSettings
    session = AsyncMock()
    session.info = {"workspace_user_id": "owner"}
    session.get.return_value = AccountSettings(user_id="owner", notifications={"channels": {"slack": True}})
    notifier = MagicMock(spec=NotificationManager)
    notifier.broadcast_alert = AsyncMock(return_value=[True])
    engine = AlertEngine(session, notifier)
    engine.is_in_cooldown = AsyncMock(return_value=False)
    details = {"rule_id": "rule-a", "notification_channel_ids": ["channel-a"]}
    alert = await engine.trigger_alert("RULE_DRIFT_SHARE", "Drift", "Changed", model_name="iris", details=details)
    assert alert.details_json == details
    assert engine.is_in_cooldown.call_args.args[-1] == "rule-a"
    notifier.broadcast_alert.assert_awaited_once_with(alert)


def test_explicit_rule_delivery_is_not_enqueued_again_by_account_notifications():
    from packages.core.models.account_settings import AccountSettings
    from packages.core.services.account_notifications import capture_events
    session = MagicMock()
    alert = Alert(id="alert", owner_id="owner", event_type="RULE_DRIFT_SHARE", title="Drift", message="Changed",
                  details_json={"notification_channel_ids": []})
    session.get.return_value = AccountSettings(user_id="owner", notifications={"channels": {"slack": True}})
    session.info = {"account_event_sources": [alert]}
    capture_events(session)
    session.add.assert_not_called()
    alert.details_json = {"rule_id": "legacy-rule"}
    session.info = {"account_event_sources": [alert]}
    capture_events(session)
    session.add.assert_called_once()
