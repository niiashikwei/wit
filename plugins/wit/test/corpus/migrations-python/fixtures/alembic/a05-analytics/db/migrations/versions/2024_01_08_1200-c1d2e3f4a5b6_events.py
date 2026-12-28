"""Events and sessions.

Revision ID: c1d2e3f4a5b6
Revises:
Create Date: 2024-01-08 12:00:00
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "c1d2e3f4a5b6"
down_revision = None
branch_labels = None
depends_on = None

EVENTS = "events"
SESSIONS = "sessions"


def upgrade() -> None:
    op.create_table(
        EVENTS,
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("payload", postgresql.JSONB(), nullable=True),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(index_name="ix_events_kind_time", table_name=EVENTS, columns=["kind", "occurred_at"])
    op.create_index("ix_events_lower_kind", EVENTS, [sa.text("lower(kind)")])
    op.create_table(
        SESSIONS,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("ip_address", postgresql.INET()),
        sa.Column("started", sa.DateTime(timezone=True)),
    )
    op.create_table("tmp_import", sa.Column("line", sa.Text()))


def downgrade() -> None:
    op.drop_table("tmp_import")
    op.drop_table(SESSIONS)
    op.drop_index("ix_events_lower_kind", table_name=EVENTS)
    op.drop_index("ix_events_kind_time", table_name=EVENTS)
    op.drop_table(EVENTS)
