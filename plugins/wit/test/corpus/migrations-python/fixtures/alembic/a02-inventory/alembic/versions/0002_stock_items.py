"""items become stock_items; qty becomes quantity

Revision ID: 0002
Revises: 0001
Create Date: 2024-01-15 12:30:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.rename_table("items", "stock_items", schema="inventory")
    op.alter_column("stock_items", "qty", new_column_name="quantity", schema="inventory")
    op.alter_column(
        "warehouses",
        "city",
        existing_type=sa.String(80),
        nullable=False,
        server_default="unknown",
        schema="inventory",
    )


def downgrade() -> None:
    op.alter_column("warehouses", "city", existing_type=sa.String(80), nullable=True, schema="inventory")
    op.alter_column("stock_items", "quantity", new_column_name="qty", schema="inventory")
    op.rename_table("stock_items", "items", schema="inventory")
