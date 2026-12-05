"""Durable inference observations and closed monitoring windows."""
import sqlalchemy as sa
from alembic import op

revision = "0012_online_monitoring"
down_revision = "0011_endpoint_health_states"
branch_labels = None
depends_on = None


def timestamps():
    return [sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now())]


def upgrade():
    existing = set(sa.inspect(op.get_bind()).get_table_names())
    if "inference_observations" not in existing:
        op.create_table("inference_observations",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("deployment_id", sa.String(36), sa.ForeignKey("deployments.id", ondelete="CASCADE"), nullable=False),
            sa.Column("inputs", sa.JSON()), sa.Column("prediction", sa.JSON(), nullable=False),
            sa.Column("ground_truth", sa.JSON()), sa.Column("labelled_at", sa.DateTime(timezone=True)), *timestamps())
        op.create_index("ix_observations_deployment_time", "inference_observations", ["deployment_id", "created_at"])
        op.create_index("ix_inference_observations_id", "inference_observations", ["id"])
    if "online_monitors" not in existing:
        op.create_table("online_monitors",
            sa.Column("deployment_id", sa.String(36), sa.ForeignKey("deployments.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("revision", sa.String(36), nullable=False), sa.Column("settings", sa.JSON(), nullable=False),
            sa.Column("next_start", sa.DateTime(timezone=True), nullable=False),
            sa.Column("last_checked_at", sa.DateTime(timezone=True)), sa.Column("error", sa.String(500)), *timestamps())
    if "monitoring_windows" not in existing:
        op.create_table("monitoring_windows",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("deployment_id", sa.String(36), sa.ForeignKey("deployments.id", ondelete="CASCADE"), nullable=False),
            sa.Column("revision", sa.String(36), nullable=False), sa.Column("start", sa.DateTime(timezone=True), nullable=False),
            sa.Column("end", sa.DateTime(timezone=True), nullable=False), sa.Column("settings", sa.JSON(), nullable=False),
            sa.Column("state", sa.String(32), nullable=False), sa.Column("row_count", sa.Integer(), nullable=False),
            sa.Column("sample_count", sa.Integer(), nullable=False), sa.Column("label_count", sa.Integer(), nullable=False),
            sa.Column("drift_id", sa.String(36), sa.ForeignKey("drift_evaluations.id", ondelete="SET NULL")),
            sa.Column("performance_id", sa.String(36), sa.ForeignKey("model_performance_history.id", ondelete="SET NULL")),
            sa.Column("error", sa.String(500)), sa.Column("quality_error", sa.String(500)), *timestamps(),
            sa.UniqueConstraint("deployment_id", "revision", "start", name="uq_monitoring_window"))
        op.create_index("ix_windows_deployment_end", "monitoring_windows", ["deployment_id", "end"])
        op.create_index("ix_monitoring_windows_id", "monitoring_windows", ["id"])


def downgrade():
    for name in ("monitoring_windows", "online_monitors", "inference_observations"):
        op.drop_table(name)
