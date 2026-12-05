"""Real session management and authenticator enrollment for every account."""

import base64
import secrets
from datetime import timedelta

import pyotp
import qrcode
from fastapi import APIRouter, Depends, HTTPException, Request
from qrcode.image.svg import SvgPathFillImage
from sqlalchemy import select

from apps.api.dependencies import get_db
from packages.core.db.base import utc_now
from packages.core.models.account_settings import AccountSession
from packages.core.models.audit import AuditAction
from packages.core.models.user import User
from packages.core.schemas.account_settings import ConfirmTotp, Reauthenticate
from packages.core.security.account_sessions import (
    digest,
    issue_session,
    matching_counter,
    revoke_other_sessions,
    security_record,
    verify_second_factor,
)
from packages.core.security.audit import AuditService
from packages.core.security.auth import verify_password
from packages.core.security.credential_vault import seal, unseal
from packages.core.security.dependencies import get_current_user
from packages.core.services.account_settings import utc

router = APIRouter(prefix="/api/v1/auth/security", tags=["Account Security"])


def browser_session(request):
    if getattr(request.state, "api_key_id", None):
        raise HTTPException(403, "Use your browser session for account security.")


async def reauthenticate(db, user, payload):
    if not verify_password(payload.password, user.hashed_password):
        raise HTTPException(400, "Current password is incorrect.")
    await verify_second_factor(db, user.id, payload.otp_code)


async def security_audit(db, user, request, action):
    await AuditService(db).log(
        action=AuditAction.USER_UPDATE,
        resource_type="user",
        resource_id=user.id,
        resource_name=user.username,
        user_id=user.id,
        user_email=user.email,
        ip_address=request.client.host if request.client else None,
        details={action: True},
    )


@router.get("")
async def security_status(
    request: Request, db=Depends(get_db), user: User = Depends(get_current_user)
):
    browser_session(request)
    record = await security_record(db, user.id)
    sessions = (
        await db.scalars(
            select(AccountSession)
            .where(
                AccountSession.user_id == user.id,
                AccountSession.revoked_at.is_(None),
                AccountSession.expires_at > utc_now(),
            )
            .order_by(AccountSession.last_seen_at.desc())
        )
    ).all()
    current = getattr(request.state, "session_id", None)
    return {
        "two_factor_enabled": bool(record and record.totp_enabled),
        "current_session_id": current,
        "recovery_codes_remaining": len(record.recovery_hashes) if record else 0,
        "sessions": [
            {
                "id": row.id,
                "user_agent": row.user_agent,
                "ip_address": row.ip_address,
                "created_at": utc(row.created_at),
                "last_seen_at": utc(row.last_seen_at),
                "current": row.id == current,
            }
            for row in sessions
        ],
    }


@router.post("/session")
async def upgrade_session(
    request: Request, db=Depends(get_db), user: User = Depends(get_current_user)
):
    browser_session(request)
    if getattr(request.state, "session_id", None):
        return {"tokens": None}
    return {"tokens": await issue_session(db, user, request)}


@router.post("/sessions/revoke-others")
async def sign_out_others(
    request: Request,
    payload: Reauthenticate,
    db=Depends(get_db),
    user: User = Depends(get_current_user),
):
    browser_session(request)
    if not getattr(request.state, "session_id", None):
        raise HTTPException(409, "Refresh your security page to upgrade this session first.")
    await reauthenticate(db, user, payload)
    count = await revoke_other_sessions(db, user.id, request.state.session_id)
    await security_audit(db, user, request, "other_sessions_revoked")
    return {"revoked": count}


@router.delete("/sessions/{session_id}")
async def revoke_session(
    session_id: str, request: Request, db=Depends(get_db), user: User = Depends(get_current_user)
):
    browser_session(request)
    session = await db.scalar(
        select(AccountSession)
        .where(AccountSession.id == session_id, AccountSession.user_id == user.id)
        .with_for_update()
    )
    if session is None:
        raise HTTPException(404, "Session not found.")
    session.revoked_at = utc_now()
    await security_audit(db, user, request, "session_revoked")
    return {"revoked": session_id}


@router.post("/2fa/enroll")
async def enroll_totp(
    payload: Reauthenticate,
    request: Request,
    db=Depends(get_db),
    user: User = Depends(get_current_user),
):
    browser_session(request)
    if not getattr(request.state, "session_id", None):
        raise HTTPException(409, "Refresh your security page to upgrade this session first.")
    await reauthenticate(db, user, payload)
    record = await security_record(db, user.id, create=True, lock=True)
    if record.totp_enabled:
        raise HTTPException(409, "Two-factor authentication is already enabled.")
    secret = pyotp.random_base32()
    record.pending_secret, record.pending_expires_at = (
        seal({"secret": secret}),
        utc_now() + timedelta(minutes=10),
    )
    uri = pyotp.TOTP(secret).provisioning_uri(name=user.email, issuer_name="MLOpsLite")
    image = qrcode.make(uri, image_factory=SvgPathFillImage)
    svg = image.to_string()
    return {
        "secret": secret,
        "provisioning_uri": uri,
        "qr_image": "data:image/svg+xml;base64," + base64.b64encode(svg).decode(),
        "expires_at": record.pending_expires_at,
    }


@router.post("/2fa/confirm")
async def confirm_totp(
    payload: ConfirmTotp,
    request: Request,
    db=Depends(get_db),
    user: User = Depends(get_current_user),
):
    browser_session(request)
    if not getattr(request.state, "session_id", None):
        raise HTTPException(409, "Refresh your security page to upgrade this session first.")
    record = await security_record(db, user.id, create=True, lock=True)
    if (
        record.totp_enabled
        or not record.pending_secret
        or not record.pending_expires_at
        or utc(record.pending_expires_at) <= utc_now()
    ):
        raise HTTPException(
            409, "Authenticator setup expired or already completed. Start setup again."
        )
    if record.locked_until and utc(record.locked_until) > utc_now():
        raise HTTPException(429, "Too many verification attempts. Try again in five minutes.")
    counter = matching_counter(unseal(record.pending_secret)["secret"], payload.otp_code)
    if counter is None:
        record.failures += 1
        if record.failures >= 5:
            record.locked_until, record.failures = utc_now() + timedelta(minutes=5), 0
        await db.commit()
        raise HTTPException(400, "Authenticator code is incorrect.")
    codes = [secrets.token_hex(10) for _ in range(10)]
    record.totp_secret, record.pending_secret = record.pending_secret, None
    record.totp_enabled, record.last_counter = True, counter
    record.recovery_hashes, record.failures, record.locked_until = (
        [digest(code) for code in codes],
        0,
        None,
    )
    await revoke_other_sessions(db, user.id, request.state.session_id)
    await security_audit(db, user, request, "two_factor_enabled")
    return {"enabled": True, "recovery_codes": codes}


@router.post("/2fa/disable")
async def disable_totp(
    payload: Reauthenticate,
    request: Request,
    db=Depends(get_db),
    user: User = Depends(get_current_user),
):
    browser_session(request)
    await reauthenticate(db, user, payload)
    record = await security_record(db, user.id, create=True, lock=True)
    record.totp_enabled, record.totp_secret, record.pending_secret, record.recovery_hashes = (
        False,
        None,
        None,
        [],
    )
    await security_audit(db, user, request, "two_factor_disabled")
    return {"enabled": False}
