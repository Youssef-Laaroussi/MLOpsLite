"""Revocable JWT sessions, rotating refresh tokens and replay-resistant TOTP."""

import hashlib
import secrets
from datetime import timedelta
from uuid import uuid4

import pyotp
from fastapi import HTTPException
from sqlalchemy import select, update

from apps.api.config import get_settings
from packages.core.db.base import utc_now
from packages.core.models.account_settings import AccountSecurity, AccountSession
from packages.core.security.auth import create_access_token, create_refresh_token
from packages.core.security.credential_vault import unseal
from packages.core.services.account_settings import utc


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


async def security_record(db, user_id, *, create=False, lock=False):
    if lock:
        from packages.core.models.user import User

        await db.scalar(select(User).where(User.id == user_id).with_for_update())
    query = select(AccountSecurity).where(AccountSecurity.user_id == user_id)
    if lock:
        query = query.with_for_update()
    record = await db.scalar(query)
    if record is None and create:
        from packages.core.models.user import User

        await db.scalar(select(User).where(User.id == user_id).with_for_update())
        record = await db.scalar(query)
        if record is None:
            record = AccountSecurity(
                user_id=user_id, totp_enabled=False, recovery_hashes=[], failures=0
            )
            db.add(record)
            await db.flush()
    return record if isinstance(record, AccountSecurity) else None


async def issue_session(db, user, request, session=None):
    settings = get_settings()
    if session is None:
        session = AccountSession(
            id=str(uuid4()),
            user_id=user.id,
            user_agent=request.headers.get("user-agent", "")[:500],
            ip_address=request.client.host[:45] if request.client else None,
        )
        db.add(session)
    session.expires_at = utc_now() + timedelta(days=settings.jwt_refresh_token_expire_days)
    session.last_seen_at = utc_now()
    claims = {
        "sub": user.id,
        "sid": session.id,
        "email": user.email,
        "role": user.role.value,
        "nonce": secrets.token_hex(12),
    }
    refresh = create_refresh_token(
        claims,
        secret_key=settings.jwt_secret_key,
        expires_delta=timedelta(days=settings.jwt_refresh_token_expire_days),
    )
    session.refresh_hash = digest(refresh)
    await db.flush()
    return {
        "access_token": create_access_token(
            claims,
            secret_key=settings.jwt_secret_key,
            expires_delta=timedelta(minutes=settings.jwt_access_token_expire_minutes),
        ),
        "refresh_token": refresh,
        "token_type": "bearer",
        "expires_in": settings.jwt_access_token_expire_minutes * 60,
    }


async def check_session(db, claims, user_id):
    sid = claims.get("sid")
    if sid:
        session = await db.scalar(
            select(AccountSession).where(
                AccountSession.id == sid, AccountSession.user_id == user_id
            )
        )
        if (
            session is None
            or session.revoked_at is not None
            or utc(session.expires_at) <= utc_now()
        ):
            raise HTTPException(401, "Session revoked or expired. Sign in again.")
        if utc_now() - utc(session.last_seen_at) > timedelta(minutes=1):
            session.last_seen_at = utc_now()
        return session
    # Existing installations' tokens stay usable until an explicit revocation.
    record = await security_record(db, user_id)
    if (
        record
        and record.tokens_valid_after
        and float(claims.get("iat", 0)) < utc(record.tokens_valid_after).timestamp()
    ):
        raise HTTPException(401, "Session revoked. Sign in again.")
    return None


async def revoke_other_sessions(db, user_id, current_sid):
    now = utc_now()
    result = await db.execute(
        update(AccountSession)
        .where(
            AccountSession.user_id == user_id,
            AccountSession.id != current_sid,
            AccountSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    record = await security_record(db, user_id, create=True, lock=True)
    record.tokens_valid_after = now
    return result.rowcount


def matching_counter(secret, code, last_counter=None):
    totp = pyotp.TOTP(secret)
    current = int(utc_now().timestamp()) // totp.interval
    for counter in (current, current - 1, current + 1):
        if (last_counter is None or counter > last_counter) and totp.verify(
            code, for_time=counter * totp.interval
        ):
            return counter
    return None


async def verify_second_factor(db, user_id, code):
    record = await security_record(db, user_id, lock=True)
    if record is None or not record.totp_enabled:
        return
    if record.locked_until and utc(record.locked_until) > utc_now():
        raise HTTPException(429, "Too many verification attempts. Try again in five minutes.")
    if not code:
        raise HTTPException(
            401,
            {
                "code": "mfa_required",
                "message": "Enter your authenticator code or a recovery code.",
            },
        )
    secret = unseal(record.totp_secret)["secret"]
    counter = (
        matching_counter(secret, code, record.last_counter)
        if code.isdigit() and len(code) == 6
        else None
    )
    normalized = code.replace("-", "").strip().lower()
    recovery = digest(normalized)
    recovery_match = next(
        (value for value in record.recovery_hashes if secrets.compare_digest(value, recovery)), None
    )
    if counter is None and recovery_match is None:
        record.failures += 1
        if record.failures >= 5:
            record.locked_until = utc_now() + timedelta(minutes=5)
            record.failures = 0
        await db.commit()  # Verification failures must survive the HTTP error rollback.
        raise HTTPException(
            401,
            {
                "code": "mfa_invalid",
                "message": "Invalid or already used code. Wait for a new code or use a recovery code.",
            },
        )
    if counter is not None:
        record.last_counter = counter
    if recovery_match is not None:
        record.recovery_hashes = [
            value for value in record.recovery_hashes if value != recovery_match
        ]
    record.failures, record.locked_until = 0, None
