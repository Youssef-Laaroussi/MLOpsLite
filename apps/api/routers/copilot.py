"""Workspace-scoped Copilot reads and explicitly confirmed operations."""

import asyncio
import time
from datetime import UTC, datetime, timedelta
from typing import Literal

from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from packages.core.models.account_settings import AccountConnection
from packages.core.models.audit import AuditAction, AuditLog
from packages.core.models.user import User
from packages.core.security.audit import AuditService
from packages.core.security.credential_vault import seal, unseal
from packages.core.security.dependencies import get_current_user
from packages.core.security.workspace_dependencies import get_workspace_db
from packages.core.services.copilot import (
    ask_provider,
    collect_evidence,
    conversational_intent,
    validate_destination,
)
from packages.core.services.copilot_actions import confirm_action, prepare_action
from packages.core.services.copilot_dashboard import (
    SECTIONS,
    DashboardRead,
    Section,
    read_dashboard_section,
)

router = APIRouter(prefix="/api/v1/copilot", tags=["MLOps Copilot"])


@router.get("/sections")
async def dashboard_sections(user: User = Depends(get_current_user)):
    return {"sections": SECTIONS, "access": "read_only", "live_probes": False}


@router.get("/sections/{section}")
async def dashboard_section(section: Section, query: str = Query("", max_length=120),
                            page: int = Query(1, ge=1, le=100), page_size: int = Query(8, ge=1, le=20),
                            days: int = Query(1, ge=1, le=30), project_id: str | None = Query(None, max_length=36),
                            db=Depends(get_workspace_db)):
    return await read_dashboard_section(db, DashboardRead(section=section, query=query, page=page, page_size=page_size, days=days), project_id)


class AnalysisInput(BaseModel):
    snapshot_token: str = Field(min_length=1, max_length=200000)
    question: str = Field(min_length=1, max_length=1200)
    language: Literal["en", "fr"] = "en"
    consent: bool = False
    conversation_token: str | None = Field(default=None, max_length=100000)
    model_config = {"extra": "forbid"}


async def provider_record(db, user, *, lock=False):
    query = select(AccountConnection).where(
        AccountConnection.user_id == user.id, AccountConnection.kind == "ai_provider",
    )
    return await db.scalar(query.with_for_update() if lock else query)


@router.get("/context")
async def context(days: int = Query(1, ge=1, le=30), project_id: str | None = Query(None, max_length=36),
                  db=Depends(get_workspace_db), user: User = Depends(get_current_user)):
    record = await provider_record(db, user)
    config = dict(record.config) if record else {"provider": "disabled", "base_url": "", "model": ""}
    evidence = await collect_evidence(db, days, project_id)
    token = seal({"kind": "copilot_snapshot", "user_id": user.id, "expires": time.time() + 600,
                  "provider": config, "snapshot": evidence})
    return {"snapshot": evidence, "snapshot_token": token,
            "provider": config, "expires_in_seconds": 600}


@router.post("/analyze")
async def analyze(payload: AnalysisInput, db=Depends(get_workspace_db), user: User = Depends(get_current_user)):
    if not payload.consent:
        raise HTTPException(422, "Review the snapshot and authorize sending it and your question to the configured provider.")
    if not payload.question.strip():
        raise HTTPException(422, "Enter a question.")
    try:
        envelope = unseal(payload.snapshot_token)
        valid = (envelope.get("kind") == "copilot_snapshot" and envelope.get("user_id") == user.id
                 and envelope.get("expires", 0) > time.time())
    except (InvalidToken, ValueError, TypeError):
        valid = False
    if not valid:
        raise HTTPException(409, "The reviewed snapshot expired or is invalid. Refresh the evidence before analyzing.")
    record = await provider_record(db, user, lock=True)
    if not record or record.config.get("provider") not in ("ollama", "deepseek", "openai", "external"):
        raise HTTPException(409, "Configure a local model or external API in Copilot settings first.")
    if record.config != envelope["provider"]:
        raise HTTPException(409, "Provider settings changed. Refresh and review the evidence again.")
    validate_destination(record.config)
    recent = await db.scalar(select(func.count()).select_from(AuditLog).where(
        AuditLog.user_id == user.id, AuditLog.resource_type == "copilot_request",
        AuditLog.timestamp >= datetime.now(UTC) - timedelta(minutes=1),
    ))
    if recent >= 4:
        raise HTTPException(429, "Copilot request limit reached. Wait a minute before sending another question.")
    snapshot = envelope["snapshot"]
    history = []
    if payload.conversation_token:
        try:
            conversation = unseal(payload.conversation_token)
            if (conversation.get("kind") != "copilot_conversation" or conversation.get("user_id") != user.id
                or conversation.get("expires", 0) < time.time() or conversation.get("provider") != record.config
                or conversation.get("project_id") != snapshot.get("project_id")):
                raise ValueError("Conversation context changed")
            history = conversation["turns"][-3:]
        except (InvalidToken, ValueError, TypeError, KeyError) as exc:
            raise HTTPException(409, "Conversation expired or provider/project changed. Start a new conversation.") from exc
    await AuditService(db).log(action=AuditAction.USER_UPDATE, resource_type="copilot_request",
        resource_id=user.id, resource_name="Copilot request attempt", user_id=user.id, user_email=user.email,
        details={"provider": record.config["provider"], "model": record.config["model"],
                 "dashboard_reads_enabled": not bool(conversational_intent(payload.question))})
    # Count attempts even if inference fails; release the DB connection before waiting on a model.
    config, credentials = dict(record.config), unseal(record.encrypted_credentials)
    await db.commit()
    # Each tool read gets its own authenticated session; concurrent tool calls never share a DB transaction.
    # Neither workspace identity nor selected project can be supplied or overridden by the model.
    from packages.core.db.session import async_session_factory
    from packages.core.security.workspace import SCOPE_KEY

    workspace_id, selected_project = user.id, snapshot.get("project_id")

    async def dashboard_reader(request):
        async with async_session_factory() as read_db:
            read_db.info[SCOPE_KEY] = workspace_id
            return await read_dashboard_section(read_db, request, selected_project)

    proposals = []
    proposal_lock = asyncio.Lock()

    async def action_preparer(action):
        async with proposal_lock:
            parameters = action.model_dump(mode="json")
            existing = next((proposal for proposal in proposals if proposal["parameters"] == parameters), None)
            if existing is not None:
                return {key: value for key, value in existing.items() if key != "token"}
            if len(proposals) >= 3:
                raise HTTPException(422, "Prepare at most three operations per message.")
            async with async_session_factory() as action_db:
                action_db.info[SCOPE_KEY] = workspace_id
                proposal = await prepare_action(action_db, user, action, selected_project)
                proposals.append(proposal)
                # Opaque confirmation tokens stay in our backend/frontend, never in model context.
                return {key: value for key, value in proposal.items() if key != "token"}

    if not conversational_intent(payload.question):
        overview = await dashboard_reader(DashboardRead(section="overview", days=snapshot["days"]))
        snapshot = {**snapshot, "captured_at": overview["captured_at"], "since": overview["since"],
                    "sources": overview["sources"], "scope": overview["scope"]}
    result, consulted_sources = await ask_provider(config, credentials, snapshot, payload.question.strip(), payload.language, history,
                                                   dashboard_reader=dashboard_reader, action_preparer=action_preparer)
    turns = [*history, {"question": payload.question.strip(),
                       "answer": (result.reply or "\n".join(item.text for item in result.findings))[:4000],
                       "kind": result.kind,
                       "draft": result.draft.content[:8000] if result.draft else None}][-3:]
    conversation_token = seal({"kind": "copilot_conversation", "user_id": user.id, "provider": config,
                               "project_id": snapshot.get("project_id"), "expires": time.time() + 86400, "turns": turns})
    record = await provider_record(db, user, lock=True)
    if record and record.config == config:
        record.status, record.verified_at, record.last_error = "verified", datetime.now(UTC), None
    await db.flush()
    response_snapshot = {**snapshot, "sources": [] if result.kind in ("conversation", "clarification") else consulted_sources,
                         "scope": "Sources actually supplied during this request. Dashboard reads are paginated and captured at their recorded observation times; this is not an atomic snapshot. Current inventory is not time-filtered. Historical lookbacks can differ per tool read. No raw data, credentials, logs or live probes."}
    return {"analysis": result.model_dump(), "actions": proposals, "snapshot": response_snapshot, "conversation_token": conversation_token,
            "provider": config["provider"], "model": config["model"],
            "generated_at": datetime.now(UTC).isoformat()}


class ConfirmActionInput(BaseModel):
    token: str = Field(min_length=1, max_length=20000)
    confirmed: Literal[True]
    model_config = {"extra": "forbid"}


@router.post("/actions/confirm")
async def confirm_operation(payload: ConfirmActionInput, db=Depends(get_workspace_db), user: User = Depends(get_current_user)):
    return await confirm_action(db, user, payload.token)
