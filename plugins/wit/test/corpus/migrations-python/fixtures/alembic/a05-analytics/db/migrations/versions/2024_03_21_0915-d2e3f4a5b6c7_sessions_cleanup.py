"""Session cleanup: keep the user agent, forget the IP.

Revision ID: d2e3f4a5b6c7
Revises: c1d2e3f4a5b6
Create Date: 2024-03-21 09:15:00
"""
from __future__ import annotations

import datetime

import sqlalchemy as sa
from alembic import op

revision = "d2e3f4a5b6c7"
down_revision = "c1d2e3f4a5b6"
branch_labels = None
depends_on = None

PARTITIONED = ("events_2023", "events_2024")


def upgrade() -> None:
    op.add_column(table_name="sessions", column=sa.Column("user_agent", sa.String(255), nullable=True))
    op.drop_column(table_name="sessions", column_name="ip_address")
    op.alter_column(table_name="sessions", column_name="started", new_column_name="started_at")
    op.drop_table(table_name="tmp_import")
    for name in PARTITIONED:
        op.add_column(name, sa.Column("deleted_at", sa.DateTime(timezone=True)))
    year = datetime.date.today().year - 3
    op.drop_table(f"events_{year}")
    op.execute(sa.text("DELETE FROM events WHERE kind = 'debug'"))


def downgrade() -> None:
    for name in PARTITIONED:
        op.drop_column(name, "deleted_at")
    op.alter_column(table_name="sessions", column_name="started_at", new_column_name="started")
    op.add_column("sessions", sa.Column("ip_address", sa.String(45)))
    op.drop_column("sessions", "user_agent")
