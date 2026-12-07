"""Persist each account's alert inbox reading position."""
import sqlalchemy as sa
from alembic import op

revision = "0015_notification_read_state"
down_revision = "0014_alert_rule_destinations"
branch_labels = depends_on = None


def upgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("account_settings")}
    if "alerts_read_at" not in columns:
        op.add_column("account_settings", sa.Column("alerts_read_at", sa.DateTime(timezone=True), nullable=True))


def downgrade():
    op.drop_column("account_settings", "alerts_read_at")
