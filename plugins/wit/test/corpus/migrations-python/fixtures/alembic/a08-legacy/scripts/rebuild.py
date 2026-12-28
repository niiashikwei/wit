"""Rebuild a scratch database by hand (not an Alembic revision)."""
import sqlalchemy as sa

op = None


def upgrade():
    op.create_table("scratch", sa.Column("id", sa.Integer))
    op.drop_table("ledger")


if __name__ == "__main__":
    upgrade()
