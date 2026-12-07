"""Opt new dashboard rules into automatic checks without changing legacy rules."""
import sqlalchemy as sa
from alembic import op
revision = '0018_automatic_alert_rules'
down_revision = '0017_webhook_options'
branch_labels = depends_on = None

def upgrade():
    columns = {column['name'] for column in sa.inspect(op.get_bind()).get_columns('alert_rules')}
    if 'automatic' not in columns:
        op.add_column('alert_rules',sa.Column('automatic',sa.Boolean(),nullable=False,server_default=sa.false()))
        op.execute(sa.text('UPDATE alert_rules SET automatic = true WHERE window_seconds IS NOT NULL'))

def downgrade():
    op.drop_column('alert_rules','automatic')
