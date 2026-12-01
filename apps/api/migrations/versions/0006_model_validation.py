"""Persist model runtime validation reports."""
from alembic import op
from packages.core.models.model_registry import ModelValidationReport

revision = "0006_model_validation"
down_revision = "0005_model_activity"
branch_labels = None
depends_on = None

def upgrade() -> None:
    ModelValidationReport.__table__.create(op.get_bind(), checkfirst=True)

def downgrade() -> None:
    ModelValidationReport.__table__.drop(op.get_bind(), checkfirst=True)
