"""backfill users.tenant_id, then make it required

Revision ID: 6a7b8c9d0e1f
Revises: 5f1e2d3c4b5a
Create Date: 2024-05-20 09:10:44.902345

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "6a7b8c9d0e1f"
down_revision = "5f1e2d3c4b5a"
branch_labels = None
depends_on = None

users = sa.table("users", sa.column("id", sa.Integer), sa.column("tenant_id", sa.Integer))


def upgrade(engine_name: str) -> None:
    globals()["upgrade_%s" % engine_name]()


def downgrade(engine_name: str) -> None:
    globals()["downgrade_%s" % engine_name]()


def upgrade_main() -> None:
    conn = op.get_bind()
    conn.execute(users.update().where(users.c.tenant_id.is_(None)).values(tenant_id=1))
    op.alter_column("users", "tenant_id", existing_type=sa.Integer(), nullable=False)


def downgrade_main() -> None:
    op.alter_column("users", "tenant_id", existing_type=sa.Integer(), nullable=True)


def upgrade_audit() -> None:
    pass


def downgrade_audit() -> None:
    pass
