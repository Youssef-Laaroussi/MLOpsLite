"""Persist workspace service-probe timings for rolling percentiles."""
import sqlalchemy as sa
from alembic import op

revision = "0010_service_health_samples"
down_revision = "0009_performance_provenance"
branch_labels = None
depends_on = None


def upgrade():
    # Development startup may already have created the current ORM metadata.
    if sa.inspect(op.get_bind()).has_table("service_health_samples"):
        return
    op.create_table(
        "service_health_samples",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("owner_id", sa.String(36), sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=True),
        sa.Column("service", sa.String(32), nullable=False),
        sa.Column("latency_ms", sa.Float(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_service_health_samples_owner_id", "service_health_samples", ["owner_id"])
    op.create_index("ix_service_health_samples_created_at", "service_health_samples", ["created_at"])


def downgrade():
    op.drop_table("service_health_samples")
