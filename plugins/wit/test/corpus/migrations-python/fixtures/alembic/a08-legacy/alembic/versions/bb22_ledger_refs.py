"""ledger references and cleanup

Revision ID: bb22
Revises: aa11
Create Date: 2020-01-20 09:00:00

"""
from alembic import op, context
import sqlalchemy as sa

revision = 'bb22'
down_revision = 'aa11'


def upgrade():
	if context.get_context().dialect.name == 'postgresql':
		op.add_column('ledger', sa.Column('memo', sa.Text()))
	else:
		op.add_column('ledger', sa.Column('memo', sa.String(1000)))
	try:
		op.drop_column('accounts', 'opened')
	except Exception:
		pass
	op.alter_column('ledger', 'posted', new_column_name='posted_at')
	op.alter_column('ledger', 'amount', type_=sa.Numeric(14, 2))
	op.create_table('ledger_tags', sa.Column('ledger_id', sa.Integer, sa.ForeignKey('ledger.id', ondelete='CASCADE')), sa.Column('tag', sa.String(30)))


def downgrade():
	op.drop_table('ledger_tags')
	op.alter_column('ledger', 'amount', type_=sa.Numeric(12, 2))
	op.alter_column('ledger', 'posted_at', new_column_name='posted')
	op.add_column('accounts', sa.Column('opened', sa.DateTime))
	op.drop_column('ledger', 'memo')
