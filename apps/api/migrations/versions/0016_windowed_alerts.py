"""Windowed alert scopes and raw endpoint request measurements."""
import sqlalchemy as sa
from alembic import op
revision = "0016_windowed_alerts"
down_revision = "0015_notification_read_state"
branch_labels = depends_on = None

def upgrade():
    columns = {column['name'] for column in sa.inspect(op.get_bind()).get_columns('alert_rules')}
    for column in (sa.Column('deployment_id',sa.String(36),nullable=True), sa.Column('window_seconds',sa.Integer(),nullable=True), sa.Column('min_requests',sa.Integer(),nullable=False,server_default='20')):
        if column.name not in columns: op.add_column('alert_rules',column)
    if 'inference_request_metrics' not in sa.inspect(op.get_bind()).get_table_names():
        op.create_table('inference_request_metrics',sa.Column('id',sa.String(36),primary_key=True),sa.Column('deployment_id',sa.String(36),sa.ForeignKey('deployments.id',ondelete='CASCADE'),nullable=False),sa.Column('latency_ms',sa.Float(),nullable=False),sa.Column('failed',sa.Boolean(),nullable=False),sa.Column('timestamp',sa.DateTime(timezone=True),nullable=False))
        op.create_index('ix_request_metric_deployment_time','inference_request_metrics',['deployment_id','timestamp'])

def downgrade():
    op.drop_table('inference_request_metrics')
    for name in ('min_requests','window_seconds','deployment_id'): op.drop_column('alert_rules',name)
