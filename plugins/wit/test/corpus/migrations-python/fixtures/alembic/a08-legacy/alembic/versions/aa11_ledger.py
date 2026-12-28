# -*- coding: utf-8 -*-
"""ledger, written by hand in 2019

Revision ID: aa11
Revises:
Create Date: 2019-04-02 10:11:12

"""
from alembic import op
from sqlalchemy import Column, ForeignKey, Integer, Numeric, String, DateTime

revision = 'aa11'
down_revision = None


def create_audit_table():
    # kept for reference, never called
    op.create_table('ledger_audit', Column('id', Integer, primary_key=True))


class Helper(object):
    def upgrade(self):
        op.drop_table('ledger')


def upgrade():
    op.create_table('accounts', Column('id', Integer, primary_key=True), Column('code', String(20), nullable=False)); op.create_index('ix_accounts_code', 'accounts', ['code'], unique=True)
    op.create_table('ledger',
        Column('id', Integer, primary_key=True),
        Column('account_id', Integer, ForeignKey('accounts.id'), nullable=False),
        Column('amount', Numeric(12, 2), nullable=False),
        Column('posted', DateTime),
    )
    op.add_column('accounts', \
        Column('opened', DateTime))


def downgrade():
    op.drop_column('accounts', 'opened')
    op.drop_table('ledger')
    op.drop_table('accounts')
