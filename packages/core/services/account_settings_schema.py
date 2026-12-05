"""Additive compatibility for installations that initialize tables on startup."""

from sqlalchemy import inspect


def upgrade_account_settings_schema(connection):
    inspector = inspect(connection)
    timestamp = (
        "TIMESTAMP WITH TIME ZONE" if connection.dialect.name == "postgresql" else "TIMESTAMP"
    )
    if inspector.has_table("account_settings") and "notifications_enabled_at" not in {
        column["name"] for column in inspector.get_columns("account_settings")
    }:
        connection.exec_driver_sql(
            f"ALTER TABLE account_settings ADD COLUMN notifications_enabled_at {timestamp}"
        )
    elif inspector.has_table("account_settings") and connection.dialect.name == "postgresql":
        column = next(
            column
            for column in inspector.get_columns("account_settings")
            if column["name"] == "notifications_enabled_at"
        )
        if not column["type"].timezone:
            connection.exec_driver_sql(
                "ALTER TABLE account_settings ALTER COLUMN notifications_enabled_at TYPE TIMESTAMP WITH TIME ZONE USING notifications_enabled_at AT TIME ZONE 'UTC'"
            )
    if inspector.has_table("notification_events"):
        if "source_key" not in {
            column["name"] for column in inspector.get_columns("notification_events")
        }:
            connection.exec_driver_sql(
                "ALTER TABLE notification_events ADD COLUMN source_key VARCHAR(200)"
            )
        connection.exec_driver_sql(
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_event_source ON notification_events (user_id, source_key)"
        )
