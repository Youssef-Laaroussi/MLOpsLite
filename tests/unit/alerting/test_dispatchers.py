"""Unit tests for Webhook, Slack, Discord, and Email notification dispatchers (Issue #22)."""

from datetime import UTC, datetime
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from packages.alerting.dispatchers.discord import DiscordDispatcher
from packages.alerting.dispatchers.manager import NotificationManager
from packages.alerting.dispatchers.slack import SlackDispatcher
from packages.alerting.dispatchers.webhook import WebhookDispatcher
from packages.core.models.alert import Alert, AlertSeverity, AlertStatus


@pytest.fixture
def sample_alert():
    return Alert(
        id="alert-test-123",
        event_type="DATA_DRIFT",
        severity=AlertSeverity.HIGH,
        title="High Data Drift Detected",
        message="33% of features exhibited significant distribution shift",
        model_name="fraud-detector",
        deployment_id="dep-456",
        status=AlertStatus.OPEN,
        created_at=datetime.now(UTC),
    )


class TestDispatchers:
    """Test individual dispatcher formatters and payload signatures."""

    @pytest.mark.asyncio
    async def test_webhook_dispatcher_with_hmac_signature(self, sample_alert):
        secret = "super_secret_key"
        dispatcher = WebhookDispatcher(endpoint_url="http://example.com/webhook", secret_key=secret)

        with patch("httpx.AsyncClient.post") as mock_post:
            mock_resp = MagicMock()
            mock_resp.status_code = 200
            mock_post.return_value = mock_resp

            success = await dispatcher.dispatch(sample_alert)
            assert success is True

            call_kwargs = mock_post.call_args[1]
            headers = call_kwargs["headers"]
            assert "X-MLite-Signature" in headers
            assert headers["X-MLite-Signature"].startswith("sha256=")

    @pytest.mark.asyncio
    async def test_slack_dispatcher_payload_formatting(self, sample_alert):
        dispatcher = SlackDispatcher(webhook_url="https://hooks.slack.com/services/T/B/X")

        with patch("httpx.AsyncClient.post") as mock_post:
            mock_resp = MagicMock()
            mock_resp.status_code = 200
            mock_post.return_value = mock_resp

            success = await dispatcher.dispatch(sample_alert)
            assert success is True

            call_kwargs = mock_post.call_args[1]
            payload = call_kwargs["json"]
            assert "attachments" in payload
            attachment = payload["attachments"][0]
            assert "HIGH" in attachment["title"]
            assert attachment["color"] == "#ea580c"  # Orange/red border for HIGH

    @pytest.mark.asyncio
    async def test_discord_dispatcher_embed_payload(self, sample_alert):
        dispatcher = DiscordDispatcher(webhook_url="https://discord.com/api/webhooks/1/2")

        with patch("httpx.AsyncClient.post") as mock_post:
            mock_resp = MagicMock()
            mock_resp.status_code = 204
            mock_post.return_value = mock_resp

            success = await dispatcher.dispatch(sample_alert)
            assert success is True

            call_kwargs = mock_post.call_args[1]
            embeds = call_kwargs["json"]["embeds"]
            assert len(embeds) == 1
            assert "HIGH" in embeds[0]["title"]

    @pytest.mark.asyncio
    async def test_notification_manager_retries_transient_failure(self, sample_alert):
        mock_disp = AsyncMock()
        mock_disp.workspace_owner_id = sample_alert.owner_id
        # First attempt fails, second attempt succeeds
        mock_disp.dispatch.side_effect = [False, True]

        manager = NotificationManager(dispatchers=[mock_disp], max_retries=3, initial_backoff=0.01)
        results = await manager.broadcast_alert(sample_alert)

        assert results == [True]
        assert mock_disp.dispatch.call_count == 2

    @pytest.mark.asyncio
    async def test_private_alert_is_never_sent_to_another_account(self, sample_alert):
        sample_alert.owner_id = "account-a"
        own, other = AsyncMock(), AsyncMock()
        own.workspace_owner_id = "account-a"
        other.workspace_owner_id = "account-b"
        own.dispatch.return_value = True
        results = await NotificationManager(dispatchers=[own, other]).broadcast_alert(sample_alert)
        assert results == [True]
        own.dispatch.assert_called_once()
        other.dispatch.assert_not_called()

    @pytest.mark.asyncio
    async def test_rule_destinations_do_not_broadcast_to_unselected_channels(self, sample_alert):
        sample_alert.owner_id = "account-a"
        sample_alert.details_json = {"notification_channel_ids": ["chosen"]}
        chosen, unselected, foreign = AsyncMock(), AsyncMock(), AsyncMock()
        for dispatcher, owner, identifier in ((chosen, "account-a", "chosen"),
                                               (unselected, "account-a", "other"),
                                               (foreign, "account-b", "chosen")):
            dispatcher.workspace_owner_id, dispatcher.channel_id = owner, identifier
            dispatcher.dispatch.return_value = True
        result = await NotificationManager([chosen, unselected, foreign]).broadcast_alert(sample_alert)
        assert result == [True]
        chosen.dispatch.assert_awaited_once()
        unselected.dispatch.assert_not_called()
        foreign.dispatch.assert_not_called()
        sample_alert.details_json = {"notification_channel_ids": []}
        chosen.dispatch.reset_mock()
        assert await NotificationManager([chosen]).broadcast_alert(sample_alert) == []
        chosen.dispatch.assert_not_called()
