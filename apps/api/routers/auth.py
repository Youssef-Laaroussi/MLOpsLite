"""Authentication and user management REST endpoints (Issues #25, #26).

Provides:
- /api/v1/auth/login — OAuth2 password flow login
- /api/v1/auth/refresh — Refresh access token
- /api/v1/auth/me — Current user profile
- /api/v1/auth/api-keys — API key management
- /api/v1/users — User CRUD (admin only)
"""

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import and_, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.api.config import get_settings
from apps.api.dependencies import get_db
from apps.api.errors import ConflictError, NotFoundError
from packages.core.models.audit import AuditAction, AuditLog
from packages.core.models.instance import InstanceState
from packages.core.models.user import ApiKey, User, UserRole
from packages.core.schemas.security import (
    ApiKeyCreate,
    ApiKeyListResponse,
    ApiKeyResponse,
    LoginRequest,
    PasswordChangeRequest,
    RefreshRequest,
    SelfProfileUpdate,
    TokenResponse,
    UserCreate,
    UserListResponse,
    UserMeResponse,
    UserRegisterRequest,
    UserResponse,
    UserUpdate,
)
from packages.core.security.account_sessions import (
    check_session,
    digest,
    issue_session,
    revoke_other_sessions,
    verify_second_factor,
)
from packages.core.security.auth import (
    decode_token,
    hash_password,
    verify_password,
)
from packages.core.security.dependencies import (
    get_current_user,
    require_role,
)
from packages.core.security.rbac import get_permissions

router = APIRouter(prefix="/api/v1", tags=["Authentication & Users"])


# ── Auth Endpoints ──────────────────────────────────────────────


@router.post("/auth/login", response_model=TokenResponse)
async def login(
    payload: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Authenticate with username/email and password, receive JWT tokens."""
    from packages.core.security.audit import AuditService

    # Find user by username or email
    result = await db.execute(
        select(User).where((User.username == payload.username) | (User.email == payload.username))
    )
    user = result.scalar_one_or_none()

    if user is None or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is deactivated",
        )

    await verify_second_factor(db, user.id, payload.otp_code)
    auth_data = await issue_session(db, user, request)

    # Audit log
    audit = AuditService(session=db)
    await audit.log(
        action=AuditAction.USER_LOGIN,
        resource_type="user",
        resource_id=user.id,
        resource_name=user.username,
        user_id=user.id,
        user_email=user.email,
        ip_address=request.client.host if request.client else None,
    )

    return auth_data


@router.post("/auth/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register(
    payload: UserRegisterRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Register a new user account and receive JWT tokens for immediate login.

    SECURITY ENFORCEMENT:
    - Self-registration is strictly assigned standard USER role.
    - Elevated administrative roles (ADMIN, MAINTAINER) cannot be self-assigned;
      they must be granted explicitly by an administrator.
    """
    from packages.core.security.audit import AuditService
    from packages.core.services.instance_service import get_instance_state

    if not get_settings().allow_registration:
        raise HTTPException(403, "Self-registration is disabled. Contact this installation's administrator.")
    instance = await get_instance_state(db)
    if instance.completed_at is None:
        # Classic signup also works on an empty installation. Atomically close
        # bootstrap in the same transaction, without promoting the registrant.
        await db.execute(update(InstanceState).where(
            InstanceState.id == 1, InstanceState.completed_at.is_(None),
        ).values(completed_at=datetime.now(UTC), setup_token_hash=None))

    # Check for existing email or username
    existing = await db.execute(
        select(User).where((User.email == payload.email) | (User.username == payload.username))
    )
    if existing.scalar_one_or_none():
        raise ConflictError("User with this email or username already exists")

    # Public registration never grants instance administration.
    assigned_role = UserRole.USER

    user = User(
        email=payload.email,
        username=payload.username,
        hashed_password=hash_password(payload.password),
        full_name=payload.full_name,
        role=assigned_role,
        is_active=True,
    )
    db.add(user)
    await db.flush()
    await db.refresh(user)

    auth_data = await issue_session(db, user, request)

    # Audit log
    audit = AuditService(session=db)
    await audit.log(
        action=AuditAction.USER_CREATE,
        resource_type="user",
        resource_id=user.id,
        resource_name=user.username,
        user_id=user.id,
        user_email=user.email,
        ip_address=request.client.host if request.client else None,
        details={"self_registered": True, "role": user.role.value},
    )

    return auth_data


@router.post("/auth/refresh", response_model=TokenResponse)
async def refresh_token(
    payload: RefreshRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Exchange a valid refresh token for a new access token pair."""
    settings = get_settings()
    decoded = decode_token(payload.refresh_token, secret_key=settings.jwt_secret_key)
    if decoded is None or decoded.get("type") != "refresh":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token",
        )

    user_id = decoded.get("sub")
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()

    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found or deactivated",
        )

    session = await check_session(db, decoded, user.id)
    if session is not None:
        import secrets

        from packages.core.models.account_settings import AccountSession
        session = await db.scalar(select(AccountSession).where(AccountSession.id == session.id).with_for_update().execution_options(populate_existing=True))
        if session.revoked_at or not session.refresh_hash or not secrets.compare_digest(session.refresh_hash, digest(payload.refresh_token)):
            raise HTTPException(401, "Refresh token has already been rotated or revoked.")
    return await issue_session(db, user, request, session)


@router.post("/auth/logout")
async def logout(request: Request, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user)):
    from packages.core.models.account_settings import AccountSession
    from packages.core.security.account_sessions import security_record
    sid = getattr(request.state, "session_id", None)
    if sid:
        session = await db.scalar(select(AccountSession).where(AccountSession.id == sid, AccountSession.user_id == current_user.id))
        session.revoked_at = datetime.now(UTC)
    else:
        record = await security_record(db, current_user.id, create=True, lock=True)
        record.tokens_valid_after = datetime.now(UTC)
    return {"signed_out": True}


@router.get("/auth/me", response_model=UserMeResponse)
async def get_me(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    request: Request = None,
) -> Any:
    """Get the current authenticated user's profile and permissions."""
    perms = get_permissions(current_user.role)
    allowed = getattr(request.state, "api_key_permissions", None) if request else None
    if allowed is not None:
        perms = perms.intersection(allowed)
    from packages.core.models.account_settings import AccountSettings
    account = await db.get(AccountSettings, current_user.id)
    profile = account.profile if isinstance(account, AccountSettings) else {}
    return {
        "id": current_user.id,
        "email": current_user.email,
        "username": current_user.username,
        "full_name": current_user.full_name,
        "role": current_user.role,
        "permissions": sorted(perms),
        "profile": profile, "avatar_url": profile.get("avatar") or None,
        "is_active": current_user.is_active,
        "created_at": current_user.created_at,
        "updated_at": current_user.updated_at,
    }


@router.patch("/auth/me", response_model=UserMeResponse)
async def update_my_profile(
    payload: SelfProfileUpdate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Any:
    """Allow every authenticated user to edit their own display name."""
    from packages.core.security.audit import AuditService

    previous_name = current_user.full_name
    from packages.core.services.account_settings import save_category
    if payload.profile is not None:
        await save_category(db, current_user, "profile", payload.profile)
    if payload.preferences is not None:
        await save_category(db, current_user, "preferences", payload.preferences)
    current_user.full_name = payload.full_name
    await db.flush()
    await db.refresh(current_user)
    if previous_name != payload.full_name or payload.profile is not None or payload.preferences is not None:
        await AuditService(session=db).log(
            action=AuditAction.USER_UPDATE, resource_type="user", resource_id=current_user.id,
            resource_name=current_user.username, user_id=current_user.id,
            user_email=current_user.email,
            ip_address=request.client.host if request.client else None,
            changes={"full_name": {"from": previous_name, "to": payload.full_name},
                     "profile_fields": sorted(payload.profile or {}), "preference_fields": sorted(payload.preferences or {})},
        )
    return await get_me(current_user, db, request)


@router.post("/auth/password")
async def change_my_password(
    payload: PasswordChangeRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Change only the authenticated user's password after reauthentication."""
    from packages.core.security.audit import AuditService

    if not verify_password(payload.current_password.get_secret_value(), current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")
    await verify_second_factor(db, current_user.id, payload.otp_code)
    replacement = payload.new_password.get_secret_value()
    if verify_password(replacement, current_user.hashed_password):
        raise HTTPException(status_code=400, detail="Choose a password different from your current password.")
    current_user.hashed_password = hash_password(replacement)
    from packages.core.models.account_settings import AccountSession
    current_session = await db.get(AccountSession, getattr(request.state, "session_id", ""))
    tokens = await issue_session(db, current_user, request, current_session)
    sid = decode_token(tokens["access_token"], secret_key=get_settings().jwt_secret_key)["sid"]
    await revoke_other_sessions(db, current_user.id, sid)
    await db.flush()
    await AuditService(session=db).log(
        action=AuditAction.USER_UPDATE, resource_type="user", resource_id=current_user.id,
        resource_name=current_user.username, user_id=current_user.id, user_email=current_user.email,
        ip_address=request.client.host if request.client else None,
        changes={"password_changed": True},
    )
    return {"message": "Password updated.", "other_sessions_revoked": True, "tokens": tokens}


@router.get("/auth/security/activity")
async def get_my_security_activity(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> dict[str, Any]:
    """Expose only this user's security events without credentials or audit diffs."""
    result = await db.execute(
        select(AuditLog).where(or_(
            and_(
                AuditLog.resource_type == "user",
                AuditLog.resource_id == current_user.id,
                AuditLog.action == AuditAction.USER_UPDATE,
            ),
            and_(
                AuditLog.user_id == current_user.id,
                AuditLog.action.in_([
                    AuditAction.USER_LOGIN, AuditAction.API_KEY_CREATE, AuditAction.API_KEY_REVOKE,
                ]),
            ),
        )).order_by(AuditLog.timestamp.desc()).limit(3)
    )
    events = []
    labels = {
        AuditAction.USER_LOGIN: ("New sign-in", "sign-in"),
        AuditAction.USER_UPDATE: ("Account updated", "account"),
        AuditAction.API_KEY_CREATE: ("API key created", "api-key"),
        AuditAction.API_KEY_REVOKE: ("API key revoked", "api-key"),
    }
    for event in result.scalars().all():
        label, category = labels[event.action]
        if event.action == AuditAction.USER_UPDATE and (event.changes_json or {}).get("password_changed"):
            label, category = "Password changed", "password"
        events.append({
            "id": event.id, "label": label, "category": category,
            "timestamp": event.timestamp, "ip_address": event.ip_address,
        })
    return {"events": events}


# ── API Key Management ──────────────────────────────────────────


@router.post("/auth/api-keys", response_model=ApiKeyResponse, status_code=status.HTTP_201_CREATED)
async def create_api_key(
    payload: ApiKeyCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Any:
    """Generate a new API key for the authenticated user."""
    from packages.core.security.audit import AuditService

    full_key, key_prefix, key_hash = ApiKey.generate_key()
    if payload.scopes is not None and not set(payload.scopes["permissions"]).issubset(get_permissions(current_user.role)):
        raise HTTPException(403, "An API key cannot grant permissions your account does not have.")
    if payload.scopes is not None and "api_key:manage" in payload.scopes["permissions"]:
        raise HTTPException(422, "API keys cannot manage other API keys. Use your browser session.")
    if payload.expires_at is not None:
        from packages.core.services.account_settings import utc
        if utc(payload.expires_at) <= datetime.now(UTC):
            raise HTTPException(422, "Expiration must be in the future.")

    api_key = ApiKey(
        user_id=current_user.id,
        name=payload.name,
        key_prefix=key_prefix,
        key_hash=key_hash,
        scopes=payload.scopes,
        expires_at=payload.expires_at,
    )
    db.add(api_key)
    await db.flush()
    await db.refresh(api_key)

    # Audit log
    audit = AuditService(session=db)
    await audit.log(
        action=AuditAction.API_KEY_CREATE,
        resource_type="api_key",
        resource_id=api_key.id,
        resource_name=payload.name,
        user_id=current_user.id,
        user_email=current_user.email,
        ip_address=request.client.host if request.client else None,
    )

    return {
        "id": api_key.id,
        "name": api_key.name,
        "key_prefix": api_key.key_prefix,
        "key": full_key,  # Only returned once at creation!
        "scopes": api_key.scopes,
        "expires_at": api_key.expires_at,
        "is_revoked": api_key.is_revoked,
        "last_used_at": api_key.last_used_at,
        "created_at": api_key.created_at,
    }


@router.get("/auth/api-keys", response_model=ApiKeyListResponse)
async def list_api_keys(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Any:
    """List all API keys for the authenticated user."""
    result = await db.execute(
        select(ApiKey).where(ApiKey.user_id == current_user.id).order_by(ApiKey.created_at.desc())
    )
    keys = list(result.scalars().all())
    # Never return full key in list view
    return {"api_keys": keys, "total": len(keys)}


@router.delete("/auth/api-keys/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_api_key(
    key_id: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    """Revoke an API key immediately."""
    from packages.core.security.audit import AuditService

    result = await db.execute(
        select(ApiKey).where(ApiKey.id == key_id, ApiKey.user_id == current_user.id)
    )
    api_key = result.scalar_one_or_none()
    if api_key is None:
        raise NotFoundError("ApiKey", key_id)

    api_key.is_revoked = True
    await db.flush()

    audit = AuditService(session=db)
    await audit.log(
        action=AuditAction.API_KEY_REVOKE,
        resource_type="api_key",
        resource_id=key_id,
        resource_name=api_key.name,
        user_id=current_user.id,
        user_email=current_user.email,
        ip_address=request.client.host if request.client else None,
    )


# ── User Management (Admin only) ───────────────────────────────


@router.post(
    "/users",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def create_user(
    payload: UserCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(get_current_user),
) -> Any:
    """Create a new user account (admin only)."""
    from packages.core.security.audit import AuditService

    # Check for existing user
    existing = await db.execute(
        select(User).where((User.email == payload.email) | (User.username == payload.username))
    )
    if existing.scalar_one_or_none():
        raise ConflictError("User with this email or username already exists")

    user = User(
        email=payload.email,
        username=payload.username,
        hashed_password=hash_password(payload.password),
        full_name=payload.full_name,
        role=payload.role,
    )
    db.add(user)
    await db.flush()
    await db.refresh(user)

    audit = AuditService(session=db)
    await audit.log(
        action=AuditAction.USER_CREATE,
        resource_type="user",
        resource_id=user.id,
        resource_name=user.username,
        user_id=admin.id,
        user_email=admin.email,
        ip_address=request.client.host if request.client else None,
        changes={"role": payload.role.value, "email": payload.email},
    )

    return user


@router.get(
    "/users",
    response_model=UserListResponse,
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def list_users(
    db: AsyncSession = Depends(get_db),
) -> Any:
    """List all user accounts (admin only)."""
    result = await db.execute(select(User).order_by(User.created_at.desc()))
    users = list(result.scalars().all())
    return {"users": users, "total": len(users)}


@router.patch(
    "/users/{user_id}",
    response_model=UserResponse,
    dependencies=[Depends(require_role(UserRole.ADMIN))],
)
async def update_user(
    user_id: str,
    payload: UserUpdate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(get_current_user),
) -> Any:
    """Update user details (admin only)."""
    from packages.core.security.audit import AuditService

    # Serialize all role/activation changes before reading the target or counting admins.
    if payload.role is not None or payload.is_active is not None:
        from sqlalchemy import update

        from packages.core.models.instance import InstanceState

        await db.execute(update(InstanceState).where(InstanceState.id == 1).values(id=1))

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if user is None:
        raise NotFoundError("User", user_id)

    removing_admin = (payload.role is not None and payload.role != UserRole.ADMIN) or payload.is_active is False
    if user.role == UserRole.ADMIN and user.is_active and removing_admin:
        another_admin = await db.scalar(select(User.id).where(
            User.id != user.id, User.role == UserRole.ADMIN, User.is_active.is_(True),
        ).limit(1))
        if another_admin is None:
            raise HTTPException(409, "The installation must retain at least one active administrator.")

    changes: dict[str, Any] = {}
    if payload.full_name is not None:
        changes["full_name"] = {"from": user.full_name, "to": payload.full_name}
        user.full_name = payload.full_name
    if payload.role is not None:
        changes["role"] = {"from": user.role.value, "to": payload.role.value}
        user.role = payload.role
    if payload.is_active is not None:
        changes["is_active"] = {"from": user.is_active, "to": payload.is_active}
        user.is_active = payload.is_active

    await db.flush()
    await db.refresh(user)

    if changes:
        audit = AuditService(session=db)
        await audit.log(
            action=AuditAction.USER_UPDATE,
            resource_type="user",
            resource_id=user_id,
            resource_name=user.username,
            user_id=admin.id,
            user_email=admin.email,
            ip_address=request.client.host if request.client else None,
            changes=changes,
        )

    return user
