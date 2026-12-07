"""Encrypted headers and optional webhook payload configuration."""
import sqlalchemy as sa
from alembic import op
revision = '0017_webhook_options'
down_revision = '0016_windowed_alerts'
branch_labels = depends_on = None

def upgrade():
    columns = {column['name'] for column in sa.inspect(op.get_bind()).get_columns('notification_channels')}
    for column in (sa.Column('encrypted_headers',sa.Text(),nullable=True),sa.Column('payload_fields',sa.JSON(),nullable=True),sa.Column('custom_fields',sa.JSON(),nullable=True)):
        if column.name not in columns: op.add_column('notification_channels',column)

def downgrade():
    for name in ('custom_fields','payload_fields','encrypted_headers'): op.drop_column('notification_channels',name)
