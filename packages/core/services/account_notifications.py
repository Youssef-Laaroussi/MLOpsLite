"""Account event capture and durable, filtered real-time/digest delivery."""

import asyncio
import hashlib
import logging
from datetime import timedelta
from types import SimpleNamespace

from sqlalchemy import and_, delete, event, func, or_, select
from sqlalchemy.orm import Session

from packages.core.db.base import utc_now
from packages.core.models.account_settings import (
    AccountConnection,
    AccountSettings,
    NotificationDelivery,
    NotificationEvent,
)
from packages.core.models.alert import Alert
from packages.core.models.audit import AuditLog
from packages.core.models.user import User
from packages.core.models.workspace import WorkspaceExperiment
from packages.core.security.credential_vault import seal
from packages.core.services.account_connections import deliver
from packages.core.services.account_settings import next_digest, utc, view

logger = logging.getLogger(__name__)


@event.listens_for(Session, "before_flush")
def remember_events(session, *_):
    if not session.info.get("account_notifications_enabled"):
        return
    session.info["account_event_sources"] = [
        row for row in session.new if isinstance(row, (AuditLog, Alert))
    ]


@event.listens_for(Session, "after_flush_postexec")
def capture_events(session, *_):
    for row in session.info.pop("account_event_sources", []):
        owner = row.owner_id if isinstance(row, Alert) else row.user_id
        if not owner:
            continue
        account = session.get(AccountSettings, owner)
        if account is None or not account.notifications:
            continue
        if isinstance(row, Alert):
            # Rules with explicit destinations already use the alert dispatcher.
            # Do not send the same event again through account-wide delivery.
            if "notification_channel_ids" in (row.details_json or {}):
                continue
            category = "monitoring" if "DRIFT" in row.event_type else "alerts"
            title, message, source = row.title, row.message, f"alert:{row.id}"
        else:
            category = {
                "project": "projects",
                "model": "models",
                "deployment": "deployments",
                "experiment": "experiments",
                "run": "experiments",
            }.get(row.resource_type)
            if not category:
                continue
            title = row.action.value.replace("_", " ").title()
            message, source = row.resource_name or row.resource_type, f"audit:{row.id}"
        session.add(
            NotificationEvent(
                user_id=owner, category=category, title=title, message=message, source_key=source
            )
        )


async def collect_terminal_runs(db, account):
    preferences = view(account)["notifications"]
    if not preferences["events"]["experiments"] or not account.notifications_enabled_at:
        return
    experiments = (
        await db.scalars(
            select(WorkspaceExperiment.experiment_id).where(
                WorkspaceExperiment.owner_id == account.user_id
            )
        )
    ).all()
    if not experiments:
        return
    from packages.tracking.mlflow_client import MLiteMLflowManager

    def read():
        return list(
            MLiteMLflowManager().client.search_runs(
                experiment_ids=list(experiments),
                max_results=1000,
                order_by=["attributes.start_time DESC"],
            )
        )

    runs = await asyncio.to_thread(read)
    for run in runs:
        if (
            run.info.status not in ("FINISHED", "FAILED", "KILLED")
            or not run.info.end_time
            or run.info.end_time < utc(account.notifications_enabled_at).timestamp() * 1000
        ):
            continue
        source = f"mlflow:{run.info.run_id}:{run.info.status}"
        if await db.scalar(
            select(NotificationEvent.id).where(
                NotificationEvent.user_id == account.user_id, NotificationEvent.source_key == source
            )
        ):
            continue
        db.add(
            NotificationEvent(
                user_id=account.user_id,
                category="experiments",
                source_key=source,
                title=f"Experiment run {run.info.status.lower()}",
                message=f"Run {run.info.run_id} in experiment {run.info.experiment_id}.",
            )
        )


async def enqueue_account(factory, user_id, now=None):
    now = now or utc_now()
    async with factory.begin() as db:
        account = await db.scalar(
            select(AccountSettings)
            .where(AccountSettings.user_id == user_id)
            .with_for_update(skip_locked=True)
        )
        if account is None:
            return
        values = view(account)
        preferences = values["notifications"]
        channels = [name for name, enabled in preferences["channels"].items() if enabled]
        if not channels:
            return
        try:
            async with db.begin_nested():
                await collect_terminal_runs(db, account)
                await db.flush()
        except Exception:
            logger.warning("Could not poll experiment completion for account %s", user_id)
        frequency = preferences["frequency"]
        if frequency != "realtime" and account.next_digest_at and utc(account.next_digest_at) > now:
            return
        bounds = (
            NotificationEvent.user_id == user_id,
            NotificationEvent.created_at <= now,
            or_(
                NotificationEvent.created_at > account.notification_cursor,
                and_(
                    NotificationEvent.created_at == account.notification_cursor,
                    NotificationEvent.id > account.notification_cursor_id,
                ),
            ),
        )
        categories = [name for name, enabled in preferences["events"].items() if enabled]
        if frequency == "realtime":
            all_rows = (
                await db.scalars(
                    select(NotificationEvent)
                    .where(*bounds)
                    .order_by(NotificationEvent.created_at, NotificationEvent.id)
                    .limit(500)
                )
            ).all()
            rows = [row for row in all_rows if row.category in categories]
            total = len(rows)
            if all_rows:
                account.notification_cursor, account.notification_cursor_id = (
                    all_rows[-1].created_at,
                    all_rows[-1].id,
                )
        else:
            total = await db.scalar(
                select(func.count())
                .select_from(NotificationEvent)
                .where(*bounds, NotificationEvent.category.in_(categories))
            )
            rows = (
                await db.scalars(
                    select(NotificationEvent)
                    .where(*bounds, NotificationEvent.category.in_(categories))
                    .order_by(NotificationEvent.created_at.desc())
                    .limit(50)
                )
            ).all()
            rows.reverse()
            account.notification_cursor, account.notification_cursor_id = now, ""
            account.next_digest_at = next_digest(frequency, values["preferences"]["timezone"], now)
        if not rows:
            return
        payload = {
            "frequency": frequency,
            "total_events": total,
            "truncated": total > len(rows),
            "events": [
                {
                    "category": row.category,
                    "title": row.title,
                    "message": row.message,
                    "timestamp": utc(row.created_at).isoformat(),
                }
                for row in rows
            ],
        }
        for channel in channels:
            key = hashlib.sha256(
                f"{user_id}:{channel}:{rows[-1].id}:{frequency}".encode()
            ).hexdigest()
            db.add(
                NotificationDelivery(
                    user_id=user_id, channel=channel, dedup_key=key, payload=payload
                )
            )


async def send_delivery(factory, identifier, now=None):
    now = now or utc_now()
    async with factory.begin() as db:
        row = await db.scalar(
            select(NotificationDelivery)
            .where(
                NotificationDelivery.id == identifier,
                NotificationDelivery.status == "pending",
                NotificationDelivery.next_attempt_at <= now,
            )
            .with_for_update(skip_locked=True)
        )
        if row is None:
            return
        account = await db.get(AccountSettings, row.user_id)
        preferences = view(account)["notifications"]
        if not row.payload.get("test") and not preferences["channels"].get(row.channel):
            row.status = "cancelled"
            return
        payload = {**row.payload}
        if not payload.get("test"):
            payload["events"] = [
                item for item in payload["events"] if preferences["events"].get(item["category"])
            ]
            if not payload["events"]:
                row.status = "cancelled"
                return
        connection = await db.scalar(
            select(AccountConnection).where(
                AccountConnection.user_id == row.user_id, AccountConnection.kind == row.channel
            )
        )
        if connection is None and row.channel == "email":
            from apps.api.config import get_settings

            settings = get_settings()
            if settings.contact_smtp_host:
                connection = SimpleNamespace(
                    kind="email",
                    config={
                        "smtp_host": settings.contact_smtp_host,
                        "smtp_port": settings.contact_smtp_port,
                        "smtp_user": settings.contact_smtp_user,
                        "from_email": settings.contact_from_email,
                        "tls": "starttls" if settings.contact_smtp_starttls else "ssl",
                    },
                    encrypted_credentials=seal({"password": settings.contact_smtp_password}),
                    installation_managed=True,
                )
        row.attempts += 1
        try:
            user = await db.get(User, row.user_id)
            if connection is None or user is None or not user.is_active:
                raise ValueError("No active connection or account")
            await deliver(connection, user, payload, row.id)
            row.status, row.last_error = "sent", None
            if isinstance(connection, AccountConnection):
                connection.status, connection.verified_at, connection.last_error = (
                    "verified",
                    now,
                    None,
                )
        except Exception as exc:
            if isinstance(connection, AccountConnection):
                connection.status, connection.last_error = (
                    "failed",
                    f"Delivery failed ({type(exc).__name__}).",
                )
            row.last_error = f"Delivery failed ({type(exc).__name__}). Check connection settings."
            row.status = "failed" if row.attempts >= 3 else "pending"
            row.next_attempt_at = now + timedelta(seconds=30 * 2 ** (row.attempts - 1))
            logger.warning("Delivery %s failed: %s", row.id, type(exc).__name__)


async def notification_worker(factory=None):
    from packages.core.db.session import async_session_factory

    factory = factory or async_session_factory
    while True:
        try:
            async with factory() as db:
                accounts = (await db.scalars(select(AccountSettings.user_id))).all()
            for identifier in accounts:
                try:
                    await enqueue_account(factory, identifier)
                except Exception:
                    logger.warning("Notification enqueue failed for account %s", identifier)
            async with factory() as db:
                jobs = (
                    await db.scalars(
                        select(NotificationDelivery.id)
                        .where(
                            NotificationDelivery.status == "pending",
                            NotificationDelivery.next_attempt_at <= utc_now(),
                        )
                        .order_by(NotificationDelivery.next_attempt_at)
                        .limit(50)
                    )
                ).all()
            for identifier in jobs:
                await send_delivery(factory, identifier)
            async with factory.begin() as db:
                await db.execute(
                    delete(NotificationEvent).where(
                        NotificationEvent.created_at < utc_now() - timedelta(days=30)
                    )
                )
        except Exception:
            logger.exception("Account notification worker failed")
        await asyncio.sleep(15)
