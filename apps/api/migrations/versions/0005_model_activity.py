"""Record model metric syncs and explicit validation actions."""
from alembic import op
import sqlalchemy as sa

from packages.core.models.audit import AuditAction

revision = "0005_model_activity"
down_revision = "0004_dataset_freshness"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    added = {"MODEL_METRICS_SYNC", "MODEL_VALIDATE"}
    if bind.dialect.name == "postgresql":
        for value in sorted(added):
            op.execute(f"ALTER TYPE audit_action ADD VALUE IF NOT EXISTS '{value}'")
    else:
        old = sa.Enum(*[item.value for item in AuditAction if item.value not in added], name="audit_action", create_constraint=True)
        new = sa.Enum(*[item.value for item in AuditAction], name="audit_action", create_constraint=True)
        with op.batch_alter_table("audit_logs") as batch:
            batch.alter_column("action", existing_type=old, type_=new, existing_nullable=False)


def downgrade() -> None:
    # Preserve immutable history and enum values used by existing events.
    pass
