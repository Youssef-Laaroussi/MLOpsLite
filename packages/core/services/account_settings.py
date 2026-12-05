"""Validated account settings, shared by profile, preferences and delivery."""

from datetime import UTC, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select

from packages.core.db.base import utc_now
from packages.core.models.account_settings import AccountConnection, AccountSettings
from packages.core.models.project import Project, ProjectMembership, ProjectRole
from packages.core.schemas.account_settings import General, Notifications, Preferences, Profile

SCHEMAS = {
    "profile": Profile,
    "general": General,
    "preferences": Preferences,
    "notifications": Notifications,
}
REGION = {"language", "timezone", "dateFormat", "numberFormat", "appearance"}


def utc(value):
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def merge(previous, patch):
    result = dict(previous)
    for key, value in patch.items():
        result[key] = (
            {**result.get(key, {}), **value}
            if isinstance(value, dict) and isinstance(result.get(key), dict)
            else value
        )
    return result


async def account_record(db, user_id, *, lock=False, create=False):
    query = select(AccountSettings).where(AccountSettings.user_id == user_id)
    if lock:
        query = query.with_for_update()
    record = await db.scalar(query)
    if record is None and create:
        # Serialize first-time creation on the owning user, not on a missing row.
        from packages.core.models.user import User

        await db.scalar(select(User).where(User.id == user_id).with_for_update())
        record = await db.scalar(query)
        if record is None:
            record = AccountSettings(
                user_id=user_id, profile={}, general={}, preferences={}, notifications={}
            )
            db.add(record)
            await db.flush()
    return record


def view(record):
    values = {
        name: schema.model_validate(getattr(record, name, None) or {}).model_dump()
        for name, schema in SCHEMAS.items()
    }
    if values["general"]["workspaceName"] == "MLite Workspace":
        values["general"]["workspaceName"] = "MLOpsLite Workspace"
    region = {name: values["preferences"][name] for name in REGION}
    values["general"].update(
        {name: value for name, value in region.items() if name != "appearance"}
    )
    values["profile"].update(
        {name: region[name] for name in ("language", "timezone", "appearance")}
    )
    return {**values, "saved": record is not None}


def next_digest(frequency, timezone, now=None):
    local = (now or utc_now()).astimezone(ZoneInfo(timezone))
    tomorrow = local.replace(hour=9, minute=0, second=0, microsecond=0)
    if frequency == "weekly":
        tomorrow += timedelta(days=(7 - tomorrow.weekday()) % 7)
    if tomorrow <= local:
        tomorrow += timedelta(days=7 if frequency == "weekly" else 1)
    return tomorrow.astimezone(UTC) if frequency != "realtime" else None


async def save_category(db, user, category, patch):
    if category not in SCHEMAS:
        raise HTTPException(404, "Unknown settings section.")
    record = await account_record(db, user.id, lock=True, create=True)
    values = view(record)
    region = (
        {key: value for key, value in patch.items() if key in REGION}
        if category in ("general", "profile")
        else {}
    )
    own = {key: value for key, value in patch.items() if key not in region}
    try:
        if region:
            record.preferences = Preferences.model_validate(
                merge(values["preferences"], region)
            ).model_dump()
        previous = SCHEMAS[category].model_validate(getattr(record, category) or {}).model_dump()
        candidate = SCHEMAS[category].model_validate(merge(previous, own)).model_dump()
    except ValidationError as exc:
        raise HTTPException(
            422, "; ".join(error["msg"] for error in exc.errors(include_input=False))
        ) from exc
    preferences = (
        candidate if category == "preferences" else record.preferences or values["preferences"]
    )
    if (
        category == "preferences"
        and "project" in patch
        and preferences.get("project")
        and await db.scalar(
            select(Project.id)
            .join(ProjectMembership, ProjectMembership.project_id == Project.id)
            .where(
                Project.id == preferences["project"],
                ProjectMembership.user_id == user.id,
                ProjectMembership.project_role == ProjectRole.OWNER,
            )
        )
        is None
    ):
        raise HTTPException(422, "Choose a project owned by your account.")
    if category == "notifications":
        from apps.api.config import get_settings

        for channel, enabled in candidate["channels"].items():
            if not enabled:
                continue
            connection = await db.scalar(
                select(AccountConnection.id).where(
                    AccountConnection.user_id == user.id,
                    AccountConnection.kind == channel,
                )
            )
            if connection is None and not (channel == "email" and get_settings().contact_smtp_host):
                raise HTTPException(
                    422, f"Configure the {channel} connection before enabling delivery."
                )
        record.notification_cursor, record.notification_cursor_id = utc_now(), ""
        if any(candidate["channels"].values()) and not any(
            values["notifications"]["channels"].values()
        ):
            record.notifications_enabled_at = utc_now()
        record.next_digest_at = next_digest(candidate["frequency"], preferences["timezone"])
    setattr(record, category, candidate)
    if (category == "preferences" and "timezone" in patch) or "timezone" in region:
        record.next_digest_at = next_digest(
            values["notifications"]["frequency"], preferences["timezone"]
        )
    await db.flush()
    return view(record)
