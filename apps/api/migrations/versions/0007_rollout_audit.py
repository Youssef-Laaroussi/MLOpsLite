"""Audit explicit stable/canary traffic allocation changes."""
from alembic import op
import sqlalchemy as sa
from packages.core.models.audit import AuditAction

revision = "0007_rollout_audit"
down_revision = "0006_model_validation"
branch_labels = None
depends_on = None

def upgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute("ALTER TYPE audit_action ADD VALUE IF NOT EXISTS 'DEPLOYMENT_ROLLOUT_UPDATE'")
    else:
        old = sa.Enum(*[v.value for v in AuditAction if v.value != "DEPLOYMENT_ROLLOUT_UPDATE"], name="audit_action", create_constraint=True)
        new = sa.Enum(*[v.value for v in AuditAction], name="audit_action", create_constraint=True)
        with op.batch_alter_table("audit_logs") as batch:
            batch.alter_column("action", existing_type=old, type_=new, existing_nullable=False)

def downgrade() -> None:
    pass
