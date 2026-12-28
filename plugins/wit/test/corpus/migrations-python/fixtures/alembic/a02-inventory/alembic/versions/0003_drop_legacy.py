"""drop the legacy counts and the warehouse city

Revision ID: 0003
Revises: 0002
Create Date: 2024-06-01 17:45:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003"
down_revision: Union[str, None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_column("warehouses", "city", schema="inventory")
    op.drop_table("legacy_counts", schema="inventory")


def downgrade() -> None:
    op.create_table(
        "legacy_counts",
        sa.Column("item_id", sa.Integer, primary_key=True),
        sa.Column("counted", sa.Integer),
        schema="inventory",
    )
    op.add_column("warehouses", sa.Column("city", sa.String(80)), schema="inventory")
