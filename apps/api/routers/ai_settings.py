"""Per-account AI provider configuration. Saving never contacts a provider."""

from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from apps.api.dependencies import get_db
from packages.core.models.account_settings import AccountConnection
from packages.core.models.audit import AuditAction
from packages.core.models.user import User
from packages.core.security.audit import AuditService
from packages.core.security.credential_vault import seal, unseal
from packages.core.security.dependencies import get_current_user
from packages.core.services.ai_providers import effective_config

router = APIRouter(prefix="/api/v1/settings/ai", tags=["AI Settings"])


class AIProviderInput(BaseModel):
    provider: Literal["disabled", "ollama", "deepseek", "openai", "external"] = "disabled"
    base_url: str = Field(default="", max_length=2000)
    model: str = Field(default="", max_length=200)
    api_key: str | None = Field(default=None, max_length=4096, repr=False)
    model_config = {"extra": "forbid"}


def provider_view(connection):
    config = effective_config(connection.config) if connection else effective_config({})
    return {
        **config,
        "api_key_saved": bool(connection and connection.encrypted_credentials),
        "status": connection.status if connection and connection.config.get("provider") != "disabled" else "disabled",
        "analysis_available": True,
    }


@router.get("")
async def get_ai_settings(db=Depends(get_db), user: User = Depends(get_current_user)):
    connection = await db.scalar(select(AccountConnection).where(
        AccountConnection.user_id == user.id, AccountConnection.kind == "ai_provider",
    ))
    return provider_view(connection)


@router.put("")
async def save_ai_settings(payload: AIProviderInput, db=Depends(get_db), user: User = Depends(get_current_user)):
    connection = await db.scalar(select(AccountConnection).where(
        AccountConnection.user_id == user.id, AccountConnection.kind == "ai_provider",
    ).with_for_update())
    config = effective_config({"provider": payload.provider, "base_url": payload.base_url, "model": payload.model})
    credentials = {}
    if payload.provider != "disabled":
        endpoint, model = config["base_url"], config["model"]
        try:
            parsed = urlsplit(endpoint)
            valid = parsed.hostname and parsed.scheme in ("http", "https") and not (
                parsed.username or parsed.password or parsed.query or parsed.fragment
            ) and (parsed.port is None or 1 <= parsed.port <= 65535)
        except ValueError:
            valid = False
        if not valid or (config["provider"] != "ollama" and parsed.scheme != "https"):
            raise HTTPException(422, "Use a valid base URL without credentials, query or fragment. External APIs require HTTPS.")
        if not model:
            raise HTTPException(422, "Enter the model name installed locally or available from your provider.")
        config.update(base_url=endpoint, model=model)
        # Do not reuse a secret for a different provider or destination.
        if connection and all(effective_config(connection.config).get(key) == config[key] for key in ("provider", "base_url")):
            credentials = unseal(connection.encrypted_credentials)
        if payload.api_key and payload.api_key.strip():
            credentials = {"api_key": payload.api_key.strip()}
        if payload.provider == "ollama":
            credentials = {}
        elif not credentials.get("api_key"):
            raise HTTPException(422, "Provide your API key for this external provider.")
    if connection is None:
        connection = AccountConnection(user_id=user.id, kind="ai_provider")
        db.add(connection)
    if payload.provider == "disabled":
        config = {"provider": "disabled", "base_url": "", "model": ""}
    connection.config = config
    connection.encrypted_credentials = seal(credentials) if credentials else None
    connection.status = "configured_not_verified" if payload.provider != "disabled" else "disabled"
    connection.verified_at, connection.last_error = None, None
    await AuditService(db).log(action=AuditAction.USER_UPDATE, resource_type="ai_provider",
        resource_id=user.id, resource_name="AI provider settings", user_id=user.id,
        user_email=user.email, details={"provider": payload.provider})
    await db.flush()
    return provider_view(connection)
