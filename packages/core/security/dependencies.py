"""FastAPI security dependencies for authentication and authorization.

Provides injectable dependencies for route protection:
- get_current_user: Extracts user from Bearer JWT or X-API-Key header
- require_role: Dependency factory enforcing minimum role level
- require_permission: Dependency factory enforcing specific permission
"""

import hashlib
import logging
from datetime import UTC, datetime

from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.api.dependencies import get_db
from packages.core.models.user import ApiKey, User, UserRole
from packages.core.security.auth import decode_token
from packages.core.security.rbac import has_minimum_role, has_permission

logger = logging.getLogger(__name__)

# Optional bearer scheme — allows routes to be documented but not require auth
_bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    x_api_key: str | None = Header(None, alias="X-API-Key"),
) -> User:
    """Extract and validate the current user from JWT bearer token or API key.

    Checks in order:
    1. Bearer JWT token in Authorization header
    2. X-API-Key header

    Raises HTTPException 401 if no valid credentials found.
    """
    from apps.api.config import get_settings

    settings = get_settings()
    secret_key = getattr(settings, "jwt_secret_key", "mlite-dev-secret-key-change-in-production")

    user: User | None = None
    jwt_payload = None
    authenticated_key = None

    # 1. Try Bearer JWT
    if credentials and credentials.credentials:
        payload = decode_token(credentials.credentials, secret_key=secret_key)
        if payload and payload.get("type") == "access":
            user_id = payload.get("sub")
            if user_id:
                result = await db.execute(select(User).where(User.id == user_id))
                user = result.scalar_one_or_none()
                jwt_payload = payload if user is not None else None

    # 2. Try X-API-Key
    if user is None and x_api_key:
        key_hash = hashlib.sha256(x_api_key.encode()).hexdigest()
        key_result = await db.execute(
            select(ApiKey).where(
                ApiKey.key_hash == key_hash,
                ApiKey.is_revoked == False,  # noqa: E712
            )
        )
        api_key = key_result.scalar_one_or_none()
        if api_key:
            # Check expiration
            expires_at = api_key.expires_at
            # SQLite returns naive datetimes even for timezone=True columns.
            if expires_at is not None and expires_at.tzinfo is None:
                expires_at = expires_at.replace(tzinfo=UTC)
            if expires_at is not None and expires_at <= datetime.now(UTC):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="API key has expired",
                )
            # Update last_used_at
            api_key.last_used_at = datetime.now(UTC)
            await db.flush()

            # Load user
            user_result = await db.execute(select(User).where(User.id == api_key.user_id))
            user = user_result.scalar_one_or_none()
            authenticated_key = api_key if user is not None else None

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing authentication credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is deactivated",
        )

    if jwt_payload is not None:
        from packages.core.security.account_sessions import check_session
        session = await check_session(db, jwt_payload, user.id)
        request.state.session_id = session.id if session else None
    if authenticated_key is not None:
        from packages.core.models.account_settings import ApiKeyUsage
        from packages.core.security.api_scopes import enforce_key_scope
        request.state.api_key_id = authenticated_key.id
        request.state.api_key_permissions = authenticated_key.scopes.get("permissions") if authenticated_key.scopes is not None else None
        dialect = db.get_bind().dialect.name
        if dialect in ("postgresql", "sqlite"):
            if dialect == "postgresql":
                from sqlalchemy.dialects.postgresql import insert
            else:
                from sqlalchemy.dialects.sqlite import insert
            statement = insert(ApiKeyUsage).values(key_id=authenticated_key.id, requests=1)
            await db.execute(statement.on_conflict_do_update(index_elements=[ApiKeyUsage.key_id],
                set_={"requests": ApiKeyUsage.requests + 1, "updated_at": datetime.now(UTC)}))
        await db.commit()  # Meter valid-key requests, including denied operations.
        enforce_key_scope(request, authenticated_key.scopes)

    # Attach user to request state for audit logging
    request.state.current_user = user
    return user


def require_role(minimum_role: UserRole):
    """Dependency factory: enforce minimum role level.

    Usage:
        @router.post("/...", dependencies=[Depends(require_role(UserRole.MAINTAINER))])
    """

    async def _check_role(
        current_user: User = Depends(get_current_user),
    ) -> User:
        if not has_minimum_role(current_user.role, minimum_role):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Insufficient permissions. Required role: {minimum_role.value}, "
                    f"your role: {current_user.role.value}"
                ),
            )
        return current_user

    return _check_role


def require_permission(permission: str):
    """Dependency factory: enforce specific permission.

    Usage:
        @router.post("/...", dependencies=[Depends(require_permission("model:promote"))])
    """

    async def _check_permission(
        request: Request,
        current_user: User = Depends(get_current_user),
    ) -> User:
        allowed = getattr(request.state, "api_key_permissions", None)
        if not has_permission(current_user.role, permission) or (allowed is not None and permission not in allowed):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Missing permission: '{permission}'. "
                    f"Your role '{current_user.role.value}' does not have this capability."
                ),
            )
        return current_user

    return _check_permission


async def get_optional_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    x_api_key: str | None = Header(None, alias="X-API-Key"),
) -> User | None:
    """Like get_current_user but returns None instead of raising 401.

    Useful for endpoints that work differently for authenticated vs anonymous users.
    """
    try:
        return await get_current_user(request, db, credentials, x_api_key)
    except HTTPException:
        return None
