"""Retain model version and dataset provenance for repeated evaluations."""
import sqlalchemy as sa
from alembic import op

revision = "0009_performance_provenance"
down_revision = "0008_deployment_health_history"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("model_performance_history") as batch:
        batch.add_column(sa.Column("model_version", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("dataset_version_id", sa.String(36), nullable=True))
        batch.add_column(sa.Column("evaluation_context", sa.JSON(), nullable=True))
        batch.create_foreign_key("fk_performance_dataset_version", "dataset_versions", ["dataset_version_id"], ["id"], ondelete="SET NULL")
    with op.batch_alter_table("prediction_feedback") as batch:
        batch.add_column(sa.Column("dataset_version_id", sa.String(36), nullable=True))
        batch.create_foreign_key("fk_feedback_dataset_version", "dataset_versions", ["dataset_version_id"], ["id"], ondelete="SET NULL")
    op.execute("UPDATE model_performance_history SET model_version = (SELECT model_version FROM deployments WHERE deployments.id = model_performance_history.deployment_id)")


def downgrade():
    # Preserve recorded provenance; rollback does not delete evaluation history.
    pass
