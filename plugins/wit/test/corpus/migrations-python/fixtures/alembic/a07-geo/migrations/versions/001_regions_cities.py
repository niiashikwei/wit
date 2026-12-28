"""regions and cities

Revision ID: 001
Revises:
Create Date: 2022-08-19

"""
import sqlalchemy
from alembic import op

revision = "001"
down_revision = None


def upgrade():
    op.create_table(
        "regions",
        sqlalchemy.Column("country_code", sqlalchemy.CHAR(2), nullable=False),
        sqlalchemy.Column("code", sqlalchemy.String(8), nullable=False),
        sqlalchemy.Column("name", sqlalchemy.Unicode(200), nullable=False),
        sqlalchemy.PrimaryKeyConstraint("country_code", "code"),
    )
    op.create_table(
        "cities",
        sqlalchemy.Column("id", sqlalchemy.Integer, primary_key=True),
        sqlalchemy.Column("country_code", sqlalchemy.CHAR(2), nullable=False),
        sqlalchemy.Column("region_code", sqlalchemy.String(8), nullable=False),
        sqlalchemy.Column("name", sqlalchemy.Unicode(200), nullable=False),
        sqlalchemy.Column("population", sqlalchemy.BigInteger),
        sqlalchemy.ForeignKeyConstraint(
            ["country_code", "region_code"],
            ["regions.country_code", "regions.code"],
            name="fk_cities_region",
        ),
    )
    op.create_index("ix_cities_name_region", "cities", ["name", "region_code"])


def downgrade():
    op.drop_index("ix_cities_name_region", "cities")
    op.drop_table("cities")
    op.drop_table("regions")
