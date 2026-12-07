"""Persistent settings for the authenticated account, never a supplied user ID."""

import secrets
import time
from datetime import UTC, datetime
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select

from apps.api.dependencies import get_db
from packages.core.models.account_settings import (
    AccountConnection,
    ApiKeyUsage,
    NotificationDelivery,
)
from packages.core.models.audit import AuditAction, AuditLog
from packages.core.models.alert import Alert, AlertStatus
from packages.core.schemas.alert import AlertResponse
from packages.core.models.user import ApiKey, User
from packages.core.security.audit import AuditService
from packages.core.security.dependencies import get_current_user
from packages.core.security.rbac import get_permissions
from packages.core.services.account_settings import account_record, save_category, utc, view

router = APIRouter(prefix="/api/v1/settings", tags=["Account Settings"])
_updates_cache = None


class TestNotification(BaseModel):
    channel: Literal["email", "slack", "webhook"]


class ReadNotifications(BaseModel):
    through: datetime


@router.get("/notifications/inbox")
async def notification_inbox(db=Depends(get_db), user: User = Depends(get_current_user)):
    account = await account_record(db, user.id)
    cursor = account.alerts_read_at if account else None
    snapshot = datetime.now(UTC)
    conditions = [Alert.owner_id == user.id, Alert.status == AlertStatus.OPEN, Alert.created_at <= snapshot]
    unread = conditions + ([Alert.created_at > cursor] if cursor else [])
    count = await db.scalar(select(func.count(Alert.id)).where(*unread))
    rows = (await db.scalars(select(Alert).where(*conditions).order_by(Alert.created_at.desc()).limit(5))).all()
    return {"unread_count": count or 0, "read_through": snapshot,
            "alerts": [{**AlertResponse.model_validate(row).model_dump(mode="json"),
                        "read": bool(cursor and utc(row.created_at) <= utc(cursor))} for row in rows]}


@router.post("/notifications/read")
async def read_notifications(payload: ReadNotifications, db=Depends(get_db), user: User = Depends(get_current_user)):
    account = await account_record(db, user.id, lock=True, create=True)
    through = min(utc(payload.through), datetime.now(UTC))
    if account.alerts_read_at is None or utc(account.alerts_read_at) < through:
        account.alerts_read_at = through
    await db.flush()
    return {"read_through": account.alerts_read_at}


@router.get("/account")
async def get_account_settings(db=Depends(get_db), user: User = Depends(get_current_user)):
    result = view(await account_record(db, user.id))
    result["user_id"] = user.id
    result["last_login"] = await db.scalar(
        select(func.max(AuditLog.timestamp)).where(
            AuditLog.user_id == user.id,
            AuditLog.action == AuditAction.USER_LOGIN,
        )
    )
    return result


@router.patch("/account/{section}")
async def patch_account_settings(
    section: Literal["general", "profile", "preferences", "notifications"],
    payload: dict,
    request: Request,
    db=Depends(get_db),
    user: User = Depends(get_current_user),
):
    result = await save_category(db, user, section, payload)
    result["user_id"] = user.id
    await AuditService(db).log(
        action=AuditAction.USER_UPDATE,
        resource_type="account_settings",
        resource_id=user.id,
        resource_name=section,
        user_id=user.id,
        user_email=user.email,
        ip_address=request.client.host if request.client else None,
        details={"section": section, "fields": sorted(payload)},
    )
    return result


@router.get("/api-access")
async def api_access(db=Depends(get_db), user: User = Depends(get_current_user)):
    requests = await db.scalar(
        select(func.coalesce(func.sum(ApiKeyUsage.requests), 0))
        .join(ApiKey, ApiKey.id == ApiKeyUsage.key_id)
        .where(ApiKey.user_id == user.id)
    )
    return {
        "requests": requests,
        "limit": None,
        "limit_description": "No monthly quota configured",
        "permissions": sorted(get_permissions(user.role) - {"api_key:manage"}),
        "period": "all_time",
    }


@router.get("/notifications/deliveries")
async def list_deliveries(db=Depends(get_db), user: User = Depends(get_current_user)):
    rows = (
        await db.scalars(
            select(NotificationDelivery)
            .where(NotificationDelivery.user_id == user.id)
            .order_by(NotificationDelivery.created_at.desc())
            .limit(20)
        )
    ).all()
    return [
        {
            "id": row.id,
            "channel": row.channel,
            "status": row.status,
            "attempts": row.attempts,
            "last_error": row.last_error,
            "created_at": row.created_at,
            "updated_at": row.updated_at,
        }
        for row in rows
    ]


@router.post("/notifications/test")
async def queue_test_notification(
    payload: TestNotification, db=Depends(get_db), user: User = Depends(get_current_user)
):
    from datetime import timedelta

    from apps.api.config import get_settings

    connection = await db.scalar(
        select(AccountConnection.id).where(
            AccountConnection.user_id == user.id, AccountConnection.kind == payload.channel
        )
    )
    if not connection and not (payload.channel == "email" and get_settings().contact_smtp_host):
        raise HTTPException(422, "Configure this notification channel first.")
    recent = await db.scalar(
        select(func.count())
        .select_from(NotificationDelivery)
        .where(
            NotificationDelivery.user_id == user.id,
            NotificationDelivery.created_at >= datetime.now(UTC) - timedelta(minutes=5),
            NotificationDelivery.payload["test"].as_boolean().is_(True),
        )
    )
    if recent >= 5:
        raise HTTPException(429, "Please wait before sending another test notification.")
    row = NotificationDelivery(
        user_id=user.id,
        channel=payload.channel,
        dedup_key=secrets.token_hex(32),
        payload={
            "test": True,
            "events": [
                {
                    "category": "alerts",
                    "title": "MLOpsLite test notification",
                    "message": "Your account notification connection is working.",
                }
            ],
        },
    )
    db.add(row)
    await db.flush()
    return {
        "id": row.id,
        "status": "pending",
        "message": "Test queued. Delivery status will update in the background.",
    }


@router.post("/notifications/deliveries/{delivery_id}/retry")
async def retry_delivery(
    delivery_id: str, db=Depends(get_db), user: User = Depends(get_current_user)
):
    row = await db.scalar(
        select(NotificationDelivery)
        .where(NotificationDelivery.id == delivery_id, NotificationDelivery.user_id == user.id)
        .with_for_update()
    )
    if row is None:
        raise HTTPException(404, "Delivery not found.")
    if row.status != "failed":
        raise HTTPException(409, "Only failed deliveries can be retried.")
    row.status, row.attempts, row.next_attempt_at, row.last_error = (
        "pending",
        0,
        datetime.now(UTC),
        None,
    )
    return {"status": "pending"}


@router.get("/updates")
async def check_updates(user: User = Depends(get_current_user)):
    global _updates_cache
    if _updates_cache and time.monotonic() - _updates_cache[0] < 600:
        return _updates_cache[1]
    try:
        async with httpx.AsyncClient(timeout=5) as client:
            response = await client.get(
                "https://api.github.com/repos/Youssef-Laaroussi/MLOpsLite/releases/latest",
                headers={"Accept": "application/vnd.github+json"},
            )
        if response.status_code == 404:
            result = {
                "latest_version": None,
                "url": "https://github.com/Youssef-Laaroussi/MLOpsLite/releases",
                "message": "No published release is available.",
                "checked_at": datetime.now(UTC),
            }
        else:
            response.raise_for_status()
            data = response.json()
            result = {
                "latest_version": data["tag_name"],
                "url": data["html_url"],
                "checked_at": datetime.now(UTC),
            }
        _updates_cache = (time.monotonic(), result)
        return result
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        raise HTTPException(502, "Could not check the release registry. Try again later.") from exc
