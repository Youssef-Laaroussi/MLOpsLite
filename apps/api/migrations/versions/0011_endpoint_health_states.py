"""Persist endpoint readiness decisions independently of dashboard requests."""
import sqlalchemy as sa
from alembic import op

revision = "0011_endpoint_health_states"
down_revision = "0010_service_health_samples"
branch_labels = None
depends_on = None


def upgrade():
    if sa.inspect(op.get_bind()).has_table("endpoint_health_states"):
        return
    op.create_table(
        "endpoint_health_states",
        sa.Column("deployment_id", sa.String(36), sa.ForeignKey("deployments.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("container_id", sa.String(128)),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("probe_state", sa.String(16), nullable=False),
        sa.Column("failures", sa.Integer(), nullable=False),
        sa.Column("successes", sa.Integer(), nullable=False),
        sa.Column("checked_at", sa.DateTime(timezone=True)),
        sa.Column("changed_at", sa.DateTime(timezone=True)),
        sa.Column("reason", sa.String(500)),
        sa.Column("history", sa.JSON(), nullable=False),
    )


def downgrade():
    op.drop_table("endpoint_health_states")
