"""Persist explicit dataset freshness expectations without changing dataset contents."""

from alembic import op

from packages.core.models.dataset import DatasetFreshnessPolicy

revision = "0004_dataset_freshness"
down_revision = "0003_storage_layout"
branch_labels = None
depends_on = None


def upgrade() -> None:
    DatasetFreshnessPolicy.__table__.create(op.get_bind(), checkfirst=True)


def downgrade() -> None:
    DatasetFreshnessPolicy.__table__.drop(op.get_bind(), checkfirst=True)
