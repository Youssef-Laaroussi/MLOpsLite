"""Real HTTP/SQLite account journeys; external transports are isolated, never sent."""

import base64
import importlib
import io
from datetime import timedelta
from unittest.mock import AsyncMock

import httpx
import pyotp
import pytest
import pytest_asyncio
from PIL import Image
from sqlalchemy import func, inspect, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from apps.api.dependencies import get_db
from apps.api.main import create_app
from packages.core.db.base import Base, utc_now
from packages.core.models.account_settings import (
    AccountConnection,
    AccountSecurity,
    AccountSettings,
    NotificationDelivery,
    NotificationEvent,
)
from packages.core.models.audit import AuditAction, AuditLog
from packages.core.models.deployment import Deployment, DeploymentStatus
from packages.core.models.user import User, UserRole
from packages.core.security.auth import hash_password
from packages.core.security.credential_vault import unseal
from packages.core.services.account_notifications import enqueue_account, send_delivery
from packages.core.services.account_settings import next_digest, utc

PASSWORD = "Settings-test-2026!"


@pytest_asyncio.fixture
async def settings_api(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'settings.db'}")
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    factory = async_sessionmaker(
        engine, expire_on_commit=False, info={"account_notifications_enabled": True}
    )
    hashed = hash_password(PASSWORD)
    async with factory.begin() as db:
        db.add_all(
            [
                User(
                    id=owner,
                    username=owner,
                    email=f"{owner}@example.test",
                    hashed_password=hashed,
                    role=UserRole.USER,
                )
                for owner in ("alice", "bob")
            ]
        )
        await db.flush()
        db.add(
            Deployment(
                id="alice-deployment",
                owner_id="alice",
                model_name="example",
                model_version=1,
                port=8100,
                endpoint_url="http://serving",
                container_id="container",
                status=DeploymentStatus.RUNNING,
            )
        )

    async def database():
        async with factory() as db:
            try:
                yield db
                await db.commit()
            except Exception:
                await db.rollback()
                raise

    app = create_app()
    app.dependency_overrides[get_db] = database
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:

        async def login(owner="alice", **extra):
            response = await client.post(
                "/api/v1/auth/login", json={"username": owner, "password": PASSWORD, **extra}
            )
            assert response.status_code == 200, response.text
            return response.json()

        alice, bob = await login(), await login("bob")
        client.headers["Authorization"] = "Bearer " + alice["access_token"]
        yield client, factory, login, alice, bob
    await engine.dispose()


@pytest.mark.asyncio
async def test_settings_persist_validate_and_isolate(settings_api):
    client, factory, _, _, bob = settings_api
    assert (await client.get("/api/v1/settings/account")).json()["saved"] is False
    response = await client.patch(
        "/api/v1/settings/account/general",
        json={
            "workspaceName": "Research",
            "dataFormat": "csv",
            "timezone": "Europe/Paris",
            "saveDrafts": False,
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["preferences"]["timezone"] == "Europe/Paris"
    assert (await client.get("/api/v1/settings/account")).json()["general"][
        "workspaceName"
    ] == "Research"
    for patch in (
        {"timezone": "Mars/Unknown"},
        {"compute": "gpu"},
        {"project": "someone-elses-project"},
        {"modelVersioning": False},
        {"role": "ADMIN"},
    ):
        assert (
            await client.patch("/api/v1/settings/account/preferences", json=patch)
        ).status_code == 422
    client.headers["Authorization"] = "Bearer " + bob["access_token"]
    result = (await client.get("/api/v1/settings/account")).json()
    assert result["general"]["workspaceName"] == "MLOpsLite Workspace" and result["user_id"] == "bob"
    async with factory() as db:
        assert (await db.get(AccountSettings, "alice")).general["workspaceName"] == "Research"


@pytest.mark.asyncio
async def test_profile_photo_real_image_and_server_preferences(settings_api):
    client, factory, *_ = settings_api
    picture = io.BytesIO()
    Image.new("RGB", (4, 4), "green").save(picture, format="PNG")
    avatar = "data:image/png;base64," + base64.b64encode(picture.getvalue()).decode()
    response = await client.patch(
        "/api/v1/auth/me",
        json={
            "full_name": "ML Engineer",
            "profile": {"jobTitle": "Engineer", "avatar": avatar},
            "preferences": {"appearance": "dark", "dateFormat": "iso"},
        },
    )
    assert response.status_code == 200, response.text
    assert (await client.get("/api/v1/auth/me")).json()["avatar_url"] == avatar
    result = (await client.get("/api/v1/settings/account")).json()
    assert result["profile"]["jobTitle"] == "Engineer" and result["profile"]["appearance"] == "dark"
    assert (
        await client.patch(
            "/api/v1/settings/account/profile", json={"avatar": "data:image/png;base64,dGVzdA=="}
        )
    ).status_code == 422
    async with factory() as db:
        logs = (
            await db.scalars(
                select(AuditLog).where(
                    AuditLog.resource_type == "user", AuditLog.action == AuditAction.USER_UPDATE
                )
            )
        ).all()
        assert logs and avatar not in str(logs[-1].changes_json)


@pytest.mark.asyncio
async def test_refresh_rotation_and_cross_session_revocation(settings_api):
    client, _, login, first, bob = settings_api
    second = await login()
    refreshed = await client.post(
        "/api/v1/auth/refresh", json={"refresh_token": second["refresh_token"]}
    )
    assert refreshed.status_code == 200, refreshed.text
    assert (
        await client.post("/api/v1/auth/refresh", json={"refresh_token": second["refresh_token"]})
    ).status_code == 401
    response = await client.post(
        "/api/v1/auth/security/sessions/revoke-others", json={"password": PASSWORD}
    )
    assert response.status_code == 200, response.text
    remote = {"Authorization": "Bearer " + refreshed.json()["access_token"]}
    assert (await client.get("/api/v1/auth/me", headers=remote)).status_code == 401
    assert (
        await client.get(
            "/api/v1/auth/me", headers={"Authorization": "Bearer " + bob["access_token"]}
        )
    ).status_code == 200
    assert (await client.post("/api/v1/auth/logout")).status_code == 200
    assert (await client.get("/api/v1/auth/me")).status_code == 401


@pytest.mark.asyncio
async def test_totp_enrollment_replay_recovery_and_throttle(settings_api):
    client, factory, login, _, _ = settings_api
    response = await client.post("/api/v1/auth/security/2fa/enroll", json={"password": PASSWORD})
    assert response.status_code == 200, response.text
    secret = response.json()["secret"]
    assert response.json()["qr_image"].startswith("data:image/svg+xml;base64,")
    enrollment_code = pyotp.TOTP(secret).now()
    response = await client.post(
        "/api/v1/auth/security/2fa/confirm", json={"otp_code": enrollment_code}
    )
    assert response.status_code == 200, response.text
    recovery = response.json()["recovery_codes"]
    assert len(recovery) == 10
    async with factory() as db:
        record = await db.get(AccountSecurity, "alice")
        assert secret not in record.totp_secret and unseal(record.totp_secret)["secret"] == secret
        assert recovery[0] not in record.recovery_hashes

    async def attempt(code=None):
        return await client.post(
            "/api/v1/auth/login",
            json={
                "username": "alice",
                "password": PASSWORD,
                **({"otp_code": code} if code else {}),
            },
        )

    assert (await attempt()).json()["detail"]["code"] == "mfa_required"
    assert (
        await attempt(enrollment_code)
    ).status_code == 401  # Enrollment already consumed this counter.
    assert (await attempt(recovery[0])).status_code == 200
    assert (await attempt(recovery[0])).status_code == 401
    for _ in range(5):
        result = await attempt("wrong-code")
    assert result.status_code == 429
    assert (await client.get("/api/v1/auth/security")).json()["recovery_codes_remaining"] == 9


@pytest.mark.asyncio
async def test_password_change_keeps_current_session_and_revokes_others(settings_api):
    client, _, login, _, _ = settings_api
    second = await login()
    response = await client.post(
        "/api/v1/auth/password",
        json={
            "current_password": PASSWORD,
            "new_password": "Replacement-2026!",
            "confirm_password": "Replacement-2026!",
        },
    )
    assert response.status_code == 200, response.text
    client.headers["Authorization"] = "Bearer " + response.json()["tokens"]["access_token"]
    assert (await client.get("/api/v1/auth/me")).status_code == 200
    assert (
        await client.get(
            "/api/v1/auth/me", headers={"Authorization": "Bearer " + second["access_token"]}
        )
    ).status_code == 401


@pytest.mark.asyncio
async def test_api_key_scopes_metering_and_account_boundaries(settings_api):
    client, _, _, _, bob = settings_api
    response = await client.post(
        "/api/v1/auth/api-keys",
        json={"name": "Read models", "scopes": {"permissions": ["model:view"]}},
    )
    assert response.status_code == 201, response.text
    result = response.json()
    secret = result.get("key") or result.get("full_key")
    headers = {"Authorization": "", "X-API-Key": secret}
    assert (await client.get("/api/v1/models/", headers=headers)).status_code == 200
    assert (await client.get("/api/v1/deployments/", headers=headers)).status_code == 403
    assert (
        await client.post(
            "/api/v1/deployments/alice-deployment/predict", headers=headers, json={"inputs": [[1]]}
        )
    ).status_code == 403
    assert (
        await client.patch(
            "/api/v1/settings/account/general", headers=headers, json={"workspaceName": "Blocked"}
        )
    ).status_code == 403
    assert (await client.get("/api/v1/settings/api-access")).json()["requests"] == 4
    assert (
        await client.get(
            "/api/v1/settings/api-access",
            headers={"Authorization": "Bearer " + bob["access_token"]},
        )
    ).json()["requests"] == 0
    assert (
        await client.post(
            "/api/v1/auth/api-keys",
            json={"name": "Privilege escalation", "scopes": {"permissions": ["user:manage"]}},
        )
    ).status_code == 403
    assert (await client.delete("/api/v1/auth/api-keys/" + result["id"])).status_code == 204
    assert (await client.get("/api/v1/models/", headers=headers)).status_code == 401


@pytest.mark.asyncio
async def test_connections_encrypted_isolated_and_delivery_state(settings_api, monkeypatch):
    client, factory, _, _, bob = settings_api
    monkeypatch.setenv("MLITE_INTEGRATION_ALLOWED_HOSTS", "receiver.test:443")
    assert (
        await client.patch(
            "/api/v1/settings/account/notifications", json={"channels": {"webhook": True}}
        )
    ).status_code == 422
    response = await client.put(
        "/api/v1/settings/connections/webhook",
        json={
            "config": {},
            "credentials": {"url": "https://receiver.test/events", "secret": "private-secret"},
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "configured" and "private-secret" not in response.text
    async with factory() as db:
        row = await db.scalar(select(AccountConnection))
        assert (
            "private-secret" not in row.encrypted_credentials
            and unseal(row.encrypted_credentials)["secret"] == "private-secret"
        )
    assert (
        await client.get(
            "/api/v1/settings/connections",
            headers={"Authorization": "Bearer " + bob["access_token"]},
        )
    ).json()["connections"] == []
    assert (await client.post("/api/v1/settings/connections/webhook/check")).json()[
        "status"
    ] == "configured"
    assert (
        await client.patch(
            "/api/v1/settings/account/notifications", json={"channels": {"webhook": True}}
        )
    ).status_code == 200
    queued = (
        await client.post("/api/v1/settings/notifications/test", json={"channel": "webhook"})
    ).json()
    transport = AsyncMock(side_effect=TimeoutError("secret must never leak"))
    monkeypatch.setattr("packages.core.services.account_notifications.deliver", transport)
    await send_delivery(factory, queued["id"], utc_now() + timedelta(seconds=1))
    async with factory() as db:
        job = await db.get(NotificationDelivery, queued["id"])
        assert (
            job.status == "pending"
            and job.attempts == 1
            and "secret must never leak" not in job.last_error
        )
    transport.side_effect = None
    await send_delivery(factory, queued["id"], utc_now() + timedelta(minutes=2))
    async with factory() as db:
        assert (await db.get(NotificationDelivery, queued["id"])).status == "sent"
        assert (await db.scalar(select(AccountConnection))).status == "verified"
    assert (await client.delete("/api/v1/settings/connections/webhook")).status_code == 200
    assert (await client.get("/api/v1/settings/account")).json()["notifications"]["channels"][
        "webhook"
    ] is False


@pytest.mark.asyncio
async def test_notification_categories_dedup_digest_and_disabled_delivery(
    settings_api, monkeypatch
):
    client, factory, *_ = settings_api
    monkeypatch.setenv("MLITE_INTEGRATION_ALLOWED_HOSTS", "receiver.test:443")
    await client.put(
        "/api/v1/settings/connections/webhook",
        json={"config": {}, "credentials": {"url": "https://receiver.test/events"}},
    )
    await client.patch(
        "/api/v1/settings/account/notifications",
        json={
            "channels": {"webhook": True},
            "events": {"projects": False},
            "frequency": "realtime",
        },
    )
    async with factory.begin() as db:
        db.add(
            AuditLog(
                user_id="alice",
                action=AuditAction.DEPLOYMENT_CREATE,
                resource_type="deployment",
                resource_name="model",
                resource_id="dep",
            )
        )
        db.add(
            AuditLog(
                user_id="alice",
                action=AuditAction.PROJECT_CREATE,
                resource_type="project",
                resource_name="ignored",
                resource_id="project",
            )
        )
        db.add(
            NotificationEvent(
                user_id="bob", category="deployments", title="Other account", message="private"
            )
        )
    await enqueue_account(factory, "alice")
    await enqueue_account(factory, "alice")
    async with factory() as db:
        jobs = (await db.scalars(select(NotificationDelivery))).all()
        assert (
            len(jobs) == 1
            and len(jobs[0].payload["events"]) == 1
            and jobs[0].payload["events"][0]["category"] == "deployments"
        )
        identifier = jobs[0].id
    await client.patch(
        "/api/v1/settings/account/notifications", json={"channels": {"webhook": False}}
    )
    transport = AsyncMock()
    monkeypatch.setattr("packages.core.services.account_notifications.deliver", transport)
    await send_delivery(factory, identifier)
    transport.assert_not_awaited()
    async with factory() as db:
        assert (await db.get(NotificationDelivery, identifier)).status == "cancelled"
    await client.patch(
        "/api/v1/settings/account/notifications",
        json={"channels": {"webhook": True}, "frequency": "daily"},
    )
    async with factory.begin() as db:
        account = await db.get(AccountSettings, "alice")
        due = utc(account.next_digest_at)
        db.add(
            NotificationEvent(
                user_id="alice",
                category="alerts",
                title="Actual alert",
                message="Please review",
                created_at=utc_now() + timedelta(seconds=1),
            )
        )
    await enqueue_account(factory, "alice", due - timedelta(seconds=1))
    async with factory() as db:
        assert await db.scalar(select(func.count()).select_from(NotificationDelivery)) == 1
    await enqueue_account(factory, "alice", due)
    async with factory() as db:
        jobs = (
            await db.scalars(select(NotificationDelivery).order_by(NotificationDelivery.created_at))
        ).all()
        assert len(jobs) == 2 and jobs[-1].payload["frequency"] == "daily"


@pytest.mark.asyncio
async def test_deployment_logs_owner_boundary(settings_api, monkeypatch):
    client, _, _, _, bob = settings_api
    from unittest.mock import MagicMock

    docker = MagicMock()
    docker.client.containers.get.return_value.logs.return_value = b"2026-12-05 INFO ready\n"
    monkeypatch.setattr("packages.deployment.service.DockerManager", lambda: docker)
    response = await client.get("/api/v1/deployments/alice-deployment/logs?timestamps=false")
    assert response.status_code == 200, response.text
    docker.client.containers.get.return_value.logs.assert_called_once_with(
        tail=200, timestamps=False
    )
    assert (
        await client.get(
            "/api/v1/deployments/alice-deployment/logs",
            headers={"Authorization": "Bearer " + bob["access_token"]},
        )
    ).status_code == 404


@pytest.mark.asyncio
async def test_settings_migration_is_portable_and_idempotent(tmp_path):
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    module = importlib.import_module("apps.api.migrations.versions.0013_functional_settings")
    inbox_migration = importlib.import_module("apps.api.migrations.versions.0015_notification_read_state")
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'migration.db'}")
    names = {
        "account_settings",
        "account_security",
        "account_sessions",
        "account_connections",
        "api_key_usage",
        "notification_events",
        "notification_deliveries",
    }
    async with engine.begin() as connection:

        def upgrade(conn):
            Base.metadata.create_all(
                conn,
                tables=[table for name, table in Base.metadata.tables.items() if name not in names],
            )
            with Operations.context(MigrationContext.configure(conn)):
                module.upgrade()
                module.upgrade()
                inbox_migration.upgrade()
                inbox_migration.upgrade()
            assert names <= set(inspect(conn).get_table_names())
            for name in names:
                assert set(Base.metadata.tables[name].columns.keys()) == {
                    column["name"] for column in inspect(conn).get_columns(name)
                }

        await connection.run_sync(upgrade)
    await engine.dispose()


def test_digest_schedule_and_credential_log_redaction():
    import logging
    from datetime import UTC, datetime

    from fastapi import HTTPException

    from packages.core.services.account_connections import (
        IntegrationURLRedactor,
        validate_connection,
    )

    morning = datetime(2026, 12, 7, 7, tzinfo=UTC)  # Monday, before the Paris 09:00 digest.
    assert next_digest("daily", "Europe/Paris", morning) == datetime(2026, 12, 7, 8, tzinfo=UTC)
    assert next_digest("weekly", "Europe/Paris", morning) == datetime(2026, 12, 7, 8, tzinfo=UTC)
    assert next_digest("weekly", "Europe/Paris", morning + timedelta(hours=2)) == datetime(
        2026, 12, 14, 8, tzinfo=UTC
    )
    record = logging.LogRecord(
        "httpx",
        logging.INFO,
        "",
        0,
        "HTTP Request: POST %s",
        ("https://hooks.slack.com/services/private/credential?token=secret",),
        None,
    )
    IntegrationURLRedactor().filter(record)
    assert "credential" not in record.getMessage() and "token=secret" not in record.getMessage()
    with pytest.raises(HTTPException):
        validate_connection("webhook", {}, {"url": "http://169.254.169.254/latest/meta-data"})
