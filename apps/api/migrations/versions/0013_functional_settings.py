"""Persistent account settings, revocable sessions, encrypted integrations and notification delivery."""

import sqlalchemy as sa
from alembic import op

revision = "0013_functional_settings"
down_revision = "0012_online_monitoring"
branch_labels = None
depends_on = None


def upgrade():
    existing = set(sa.inspect(op.get_bind()).get_table_names())
    if "account_connections" not in existing:
        op.create_table(
            "account_connections",
            sa.Column("user_id", sa.String(length=36), nullable=False),
            sa.Column("kind", sa.String(length=32), nullable=False),
            sa.Column("config", sa.JSON(), nullable=False),
            sa.Column("encrypted_credentials", sa.Text(), nullable=True),
            sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("status", sa.String(length=32), nullable=False),
            sa.Column("last_error", sa.String(length=500), nullable=True),
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("user_id", "kind", name="uq_account_connection_kind"),
        )
        op.create_index(
            op.f("ix_account_connections_id"), "account_connections", ["id"], unique=False
        )
    if "account_security" not in existing:
        op.create_table(
            "account_security",
            sa.Column("user_id", sa.String(length=36), nullable=False),
            sa.Column("totp_secret", sa.Text(), nullable=True),
            sa.Column("totp_enabled", sa.Boolean(), nullable=False),
            sa.Column("pending_secret", sa.Text(), nullable=True),
            sa.Column("pending_expires_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_counter", sa.Integer(), nullable=True),
            sa.Column("recovery_hashes", sa.JSON(), nullable=False),
            sa.Column("failures", sa.Integer(), nullable=False),
            sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
            sa.Column("tokens_valid_after", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("user_id"),
        )
    if "account_sessions" not in existing:
        op.create_table(
            "account_sessions",
            sa.Column("user_id", sa.String(length=36), nullable=False),
            sa.Column("user_agent", sa.String(length=500), nullable=False),
            sa.Column("ip_address", sa.String(length=45), nullable=True),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("refresh_hash", sa.String(length=64), nullable=True),
            sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index(op.f("ix_account_sessions_id"), "account_sessions", ["id"], unique=False)
        op.create_index(
            op.f("ix_account_sessions_user_id"), "account_sessions", ["user_id"], unique=False
        )
    if "account_settings" not in existing:
        op.create_table(
            "account_settings",
            sa.Column("user_id", sa.String(length=36), nullable=False),
            sa.Column("profile", sa.JSON(), nullable=False),
            sa.Column("general", sa.JSON(), nullable=False),
            sa.Column("preferences", sa.JSON(), nullable=False),
            sa.Column("notifications", sa.JSON(), nullable=False),
            sa.Column("notification_cursor", sa.DateTime(timezone=True), nullable=False),
            sa.Column("notification_cursor_id", sa.String(length=36), nullable=False),
            sa.Column("next_digest_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("notifications_enabled_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("user_id"),
        )
    if "api_key_usage" not in existing:
        op.create_table(
            "api_key_usage",
            sa.Column("key_id", sa.String(length=36), nullable=False),
            sa.Column("requests", sa.Integer(), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.ForeignKeyConstraint(["key_id"], ["api_keys.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("key_id"),
        )
    if "notification_deliveries" not in existing:
        op.create_table(
            "notification_deliveries",
            sa.Column("user_id", sa.String(length=36), nullable=False),
            sa.Column("channel", sa.String(length=32), nullable=False),
            sa.Column("dedup_key", sa.String(length=64), nullable=False),
            sa.Column("payload", sa.JSON(), nullable=False),
            sa.Column("status", sa.String(length=32), nullable=False),
            sa.Column("attempts", sa.Integer(), nullable=False),
            sa.Column("next_attempt_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("last_error", sa.String(length=500), nullable=True),
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                server_default=sa.func.now(),
                nullable=False,
            ),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("dedup_key"),
        )
        op.create_index(
            "ix_notification_deliveries_due",
            "notification_deliveries",
            ["status", "next_attempt_at"],
            unique=False,
        )
        op.create_index(
            op.f("ix_notification_deliveries_id"), "notification_deliveries", ["id"], unique=False
        )
    if "notification_events" not in existing:
        op.create_table(
            "notification_events",
            sa.Column("user_id", sa.String(length=36), nullable=False),
            sa.Column("category", sa.String(length=32), nullable=False),
            sa.Column("title", sa.String(length=300), nullable=False),
            sa.Column("message", sa.Text(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("source_key", sa.String(length=200), nullable=True),
            sa.Column("id", sa.String(length=36), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index(
            op.f("ix_notification_events_id"), "notification_events", ["id"], unique=False
        )
        op.create_index(
            "ix_notification_events_user_time",
            "notification_events",
            ["user_id", "created_at"],
            unique=False,
        )
        op.create_index(
            "uq_notification_event_source",
            "notification_events",
            ["user_id", "source_key"],
            unique=True,
        )

    inspector = sa.inspect(op.get_bind())
    if "notifications_enabled_at" not in {
        column["name"] for column in inspector.get_columns("account_settings")
    }:
        op.add_column(
            "account_settings",
            sa.Column("notifications_enabled_at", sa.DateTime(timezone=True), nullable=True),
        )
    if "source_key" not in {
        column["name"] for column in inspector.get_columns("notification_events")
    }:
        op.add_column("notification_events", sa.Column("source_key", sa.String(200), nullable=True))
        op.create_index(
            "uq_notification_event_source",
            "notification_events",
            ["user_id", "source_key"],
            unique=True,
        )


def downgrade():
    for name in (
        "notification_deliveries",
        "notification_events",
        "api_key_usage",
        "account_connections",
        "account_sessions",
        "account_security",
        "account_settings",
    ):
        op.drop_table(name)
