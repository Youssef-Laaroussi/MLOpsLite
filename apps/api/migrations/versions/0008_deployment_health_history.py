"""Persist manual deployment health synchronization in the immutable journal."""
from alembic import op
import sqlalchemy as sa

from packages.core.models.audit import AuditAction

revision = "0008_deployment_health_history"
down_revision = "0007_rollout_audit"
branch_labels = None
depends_on = None


def upgrade() -> None:
    value = "DEPLOYMENT_HEALTH_SYNC"
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'DEPLOYMENT_HEALTH_SYNC'")
    else:
        old = sa.Enum(*[item.value for item in AuditAction if item.value != value],
                      name="audit_action", create_constraint=True)
        new = sa.Enum(*[item.value for item in AuditAction], name="audit_action", create_constraint=True)
        with op.batch_alter_table("audit_logs") as batch:
            batch.alter_column("action", existing_type=old, type_=new, existing_nullable=False)


def downgrade() -> None:
    # Keep enum values needed by immutable historical entries.
    pass
