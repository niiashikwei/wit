"""ascii city names

Revision ID: 003
Revises: 002
Create Date: 2023-01-11

"""
import sqlalchemy
from alembic import op

revision = "003"
down_revision = "002"


def upgrade():
    op.add_column("cities", sqlalchemy.Column("ascii_name", sqlalchemy.String(200)))
    op.alter_column("cities", "population", existing_type=sqlalchemy.BigInteger, nullable=True)
    op.rename_table("regions", "subdivisions")
    op.add_column("subdivisions", sqlalchemy.Column("größe_km2", sqlalchemy.Float))


def downgrade():
    op.drop_column("subdivisions", "größe_km2")
    op.rename_table("subdivisions", "regions")
    op.alter_column("cities", "population", existing_type=sqlalchemy.BigInteger, nullable=False)
    op.drop_column("cities", "ascii_name")
