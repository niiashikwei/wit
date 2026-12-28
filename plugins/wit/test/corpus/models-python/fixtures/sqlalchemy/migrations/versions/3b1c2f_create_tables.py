"""create tables

Revision ID: 3b1c2f
Revises:
Create Date: 2024-02-01 10:00:00
"""
import sqlalchemy as sa
from alembic import op

revision = "3b1c2f"
down_revision = None


def upgrade():
    op.create_table(
        "subscriptions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id")),
        sa.Column("plan", sa.String(20)),
    )
    op.add_column("users", sa.Column("timezone", sa.String(40)))


def downgrade():
    op.drop_column("users", "timezone")
    op.drop_table("subscriptions")
