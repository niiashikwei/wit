"""initial inventory schema

Revision ID: 0001
Revises:
Create Date: 2023-11-02 08:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE SCHEMA IF NOT EXISTS inventory")
    op.create_table(
        "warehouses",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("city", sa.String(80)),
        schema="inventory",
    )
    op.create_table(
        "items",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("sku", sa.String(32), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("warehouse_id", sa.Integer, sa.ForeignKey("inventory.warehouses.id"), nullable=False),
        sa.Column("qty", sa.Integer, nullable=False, server_default="0"),
        schema="inventory",
    )
    op.create_index("ix_items_sku", "items", ["sku"], unique=True, schema="inventory")
    op.create_table(
        "legacy_counts",
        sa.Column("item_id", sa.Integer, primary_key=True),
        sa.Column("counted", sa.Integer),
        schema="inventory",
    )


def downgrade() -> None:
    op.drop_table("legacy_counts", schema="inventory")
    op.drop_index("ix_items_sku", table_name="items", schema="inventory")
    op.drop_table("items", schema="inventory")
    op.drop_table("warehouses", schema="inventory")
