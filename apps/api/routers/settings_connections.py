"""Built-in service checks and actual per-account external connections."""

from importlib.metadata import PackageNotFoundError, version

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select

from apps.api.config import get_settings
from apps.api.dependencies import get_db
from packages.core.db.base import utc_now
from packages.core.models.account_settings import AccountConnection
from packages.core.models.audit import AuditAction
from packages.core.models.user import User
from packages.core.schemas.account_settings import ConnectionInput
from packages.core.security.audit import AuditService
from packages.core.security.credential_vault import seal, unseal
from packages.core.security.dependencies import get_current_user
from packages.core.services.account_connections import (
    KINDS,
    connection_view,
    probe_connection,
    validate_connection,
)

router = APIRouter(prefix="/api/v1/settings/connections", tags=["Account Integrations"])


@router.get("")
async def list_connections(db=Depends(get_db), user: User = Depends(get_current_user)):
    rows = (
        await db.scalars(select(AccountConnection).where(AccountConnection.user_id == user.id, AccountConnection.kind.in_(KINDS)))
    ).all()
    libraries = {}
    for name in ("dvc", "evidently"):
        try:
            libraries[name] = {"status": "installed", "version": version(name)}
        except PackageNotFoundError:
            libraries[name] = {"status": "missing", "version": None}
    return {
        "connections": [connection_view(row) for row in rows],
        "libraries": libraries,
        "database_type": db.get_bind().dialect.name,
        "smtp_available": bool(get_settings().contact_smtp_host),
    }


@router.put("/{kind}")
async def save_connection(
    kind: str,
    payload: ConnectionInput,
    request: Request,
    db=Depends(get_db),
    user: User = Depends(get_current_user),
):
    if kind not in KINDS:
        raise HTTPException(404, "Unknown account integration.")
    connection = await db.scalar(
        select(AccountConnection)
        .where(AccountConnection.user_id == user.id, AccountConnection.kind == kind)
        .with_for_update()
    )
    credentials = unseal(connection.encrypted_credentials) if connection else {}
    credentials.update({key: value for key, value in (payload.credentials or {}).items() if value})
    config, credentials = validate_connection(kind, payload.config, credentials)
    try:
        status, message = await probe_connection(kind, config, credentials)
    except Exception as exc:
        raise HTTPException(
            422, "Connection verification failed. Check the address, permissions and credentials."
        ) from exc
    if connection is None:
        connection = AccountConnection(user_id=user.id, kind=kind)
        db.add(connection)
    connection.config, connection.encrypted_credentials = config, seal(credentials)
    connection.status, connection.last_error = status, None
    connection.verified_at = utc_now() if status == "verified" else None
    await AuditService(db).log(
        action=AuditAction.USER_UPDATE,
        resource_type="account_connection",
        resource_id=user.id,
        resource_name=kind,
        user_id=user.id,
        user_email=user.email,
        details={"connection_saved": kind},
    )
    await db.flush()
    return {**connection_view(connection), "message": message}


@router.post("/{kind}/check")
async def check_connection(kind: str, db=Depends(get_db), user: User = Depends(get_current_user)):
    connection = await db.scalar(
        select(AccountConnection)
        .where(AccountConnection.user_id == user.id, AccountConnection.kind == kind)
        .with_for_update()
    )
    if connection is None:
        raise HTTPException(404, "Configure this connection first.")
    try:
        config, credentials = validate_connection(
            kind, connection.config, unseal(connection.encrypted_credentials)
        )
        connection.status, message = await probe_connection(kind, config, credentials)
        connection.last_error = None
        if connection.status == "verified":
            connection.verified_at = utc_now()
    except Exception:
        connection.status, connection.last_error = (
            "failed",
            "Connection check failed. Check credentials and server access.",
        )
        message = connection.last_error
    return {**connection_view(connection), "message": message}


@router.delete("/{kind}")
async def disconnect(
    kind: str, request: Request, db=Depends(get_db), user: User = Depends(get_current_user)
):
    from packages.core.services.account_settings import account_record

    connection = await db.scalar(
        select(AccountConnection)
        .where(AccountConnection.user_id == user.id, AccountConnection.kind == kind)
        .with_for_update()
    )
    if connection is None:
        raise HTTPException(404, "Connection not found.")
    await db.delete(connection)
    settings = await account_record(db, user.id, lock=True)
    if settings and kind in ("email", "slack", "webhook"):
        settings.notifications = {
            **settings.notifications,
            "channels": {**settings.notifications.get("channels", {}), kind: False},
        }
    await AuditService(db).log(
        action=AuditAction.USER_UPDATE,
        resource_type="account_connection",
        resource_id=user.id,
        resource_name=kind,
        user_id=user.id,
        user_email=user.email,
        details={"connection_removed": kind},
    )
    return {"disconnected": kind}
