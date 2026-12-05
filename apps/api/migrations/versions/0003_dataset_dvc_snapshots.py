"""Add reproducible DVC snapshots without altering existing dataset versions."""

from alembic import op

from packages.core.models.dataset import DatasetDvcSnapshot

revision = "0003_dataset_dvc_snapshots"
down_revision = "0002_workspace_isolation"
branch_labels = None
depends_on = None


def upgrade():
    DatasetDvcSnapshot.__table__.create(op.get_bind(), checkfirst=True)


def downgrade():
    DatasetDvcSnapshot.__table__.drop(op.get_bind(), checkfirst=True)
