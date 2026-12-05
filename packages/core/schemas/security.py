"""Pydantic v2 schemas for authentication, users, API keys, and audit logs."""

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, SecretStr, model_validator

from packages.core.models.audit import AuditAction
from packages.core.models.user import UserRole

# ── Authentication ──────────────────────────────────────────────


class LoginRequest(BaseModel):
    """OAuth2 password flow login payload."""

    username: str = Field(..., min_length=1, max_length=100)
    password: str = Field(..., min_length=1, max_length=200)
    otp_code: str | None = Field(None, min_length=6, max_length=40)


class TokenResponse(BaseModel):
    """JWT token pair response."""

    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int = Field(description="Access token lifetime in seconds")


class RefreshRequest(BaseModel):
    """Refresh token request."""

    refresh_token: str


# ── User Management ────────────────────────────────────────────


class UserRegisterRequest(BaseModel):
    """Payload for public user self-registration.

    SECURITY: Does not expose role field. All self-registered users
    are strictly assigned USER role to prevent privilege escalation.
    """

    email: str = Field(..., min_length=5, max_length=255)
    username: str = Field(..., min_length=3, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    password: str = Field(..., min_length=8, max_length=200)
    full_name: str | None = Field(None, max_length=200)


class UserCreate(BaseModel):
    """Payload to create a new user account (Admin only)."""

    email: str = Field(..., min_length=5, max_length=255)
    username: str = Field(..., min_length=3, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    password: str = Field(..., min_length=8, max_length=200)
    full_name: str | None = Field(None, max_length=200)
    role: UserRole = UserRole.USER


class UserUpdate(BaseModel):
    """Payload to update user details."""

    full_name: str | None = None
    role: UserRole | None = None
    is_active: bool | None = None


class SelfProfileUpdate(BaseModel):
    """Editable profile fields; account roles remain administrator-managed."""

    full_name: str = Field(min_length=1, max_length=200)
    profile: dict[str, Any] | None = None
    preferences: dict[str, Any] | None = None
    model_config = {"extra": "forbid", "str_strip_whitespace": True}


class PasswordChangeRequest(BaseModel):
    """Require the existing password before accepting a matching replacement."""

    current_password: SecretStr = Field(min_length=1, max_length=200)
    new_password: SecretStr = Field(min_length=8, max_length=72)
    confirm_password: SecretStr = Field(min_length=8, max_length=72)
    otp_code: str | None = Field(None, min_length=6, max_length=40)
    model_config = {"extra": "forbid"}

    @model_validator(mode="after")
    def validate_replacement(self):
        password = self.new_password.get_secret_value()
        if password != self.confirm_password.get_secret_value():
            raise ValueError("New passwords do not match.")
        if len(password.encode("utf-8")) > 72:
            raise ValueError("New password must fit within 72 UTF-8 bytes.")
        return self


class UserResponse(BaseModel):
    """User account response (never includes password)."""

    id: str
    email: str
    username: str
    full_name: str | None
    role: UserRole
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class UserListResponse(BaseModel):
    """List of users."""

    users: list[UserResponse]
    total: int


class UserMeResponse(BaseModel):
    """Current user profile with permissions."""

    id: str
    email: str
    username: str
    full_name: str | None
    role: UserRole
    permissions: list[str]
    avatar_url: str | None = None
    profile: dict[str, Any] = Field(default_factory=dict)

    is_active: bool = True
    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = {"from_attributes": True}


# ── API Keys ────────────────────────────────────────────────────


class ApiKeyCreate(BaseModel):
    """Payload to create a new API key."""

    name: str = Field(..., min_length=1, max_length=100)
    expires_at: datetime | None = None
    scopes: dict[str, Any] | None = None
    model_config = {"extra": "forbid", "str_strip_whitespace": True}

    @model_validator(mode="after")
    def valid_scopes(self):
        if self.scopes is not None:
            if set(self.scopes) != {"permissions"} or not isinstance(self.scopes["permissions"], list) or not self.scopes["permissions"]:
                raise ValueError("Scopes must contain a non-empty permissions list.")
            if any(not isinstance(item, str) for item in self.scopes["permissions"]):
                raise ValueError("Permission names must be strings.")
            self.scopes = {"permissions": sorted(set(self.scopes["permissions"]))}
        return self


class ApiKeyResponse(BaseModel):
    """API key response (full key only shown once at creation)."""

    id: str
    name: str
    key_prefix: str
    key: str | None = Field(None, description="Full key — only returned at creation time")
    scopes: dict[str, Any] | None
    expires_at: datetime | None
    is_revoked: bool
    last_used_at: datetime | None
    created_at: datetime

    model_config = {"from_attributes": True}


class ApiKeyListResponse(BaseModel):
    """List of API keys (without full key values)."""

    api_keys: list[ApiKeyResponse]
    total: int


# ── Audit Logs ──────────────────────────────────────────────────


class AuditLogResponse(BaseModel):
    """Response for a single audit log entry."""

    id: str
    user_id: str | None
    user_email: str | None
    ip_address: str | None
    action: AuditAction
    resource_type: str
    resource_id: str | None
    resource_name: str | None
    changes_json: dict[str, Any] | None
    timestamp: datetime

    model_config = {"from_attributes": True}


class AuditLogListResponse(BaseModel):
    """Paginated audit log list."""

    logs: list[AuditLogResponse]
    total: int
