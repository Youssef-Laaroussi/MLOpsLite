"""Optional notification destinations per alert rule; preserve legacy routing."""

import sqlalchemy as sa
from alembic import op

revision = "0014_alert_rule_destinations"
down_revision = ("0013_functional_settings", "0003_dataset_dvc_snapshots")
branch_labels = None
depends_on = None


def upgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("alert_rules")}
    if "notification_channel_ids" not in columns:
        op.add_column("alert_rules", sa.Column("notification_channel_ids", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("alert_rules", "notification_channel_ids")
