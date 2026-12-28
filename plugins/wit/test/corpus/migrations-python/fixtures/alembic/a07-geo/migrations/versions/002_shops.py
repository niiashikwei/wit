"""retail shops reference public cities

Revision ID: 002
Revises: 001
Create Date: 2022-09-02

"""
import sqlalchemy
from alembic import op

revision = "002"
down_revision = "001"


def upgrade():
    op.create_table(
        "shops",
        sqlalchemy.Column("id", sqlalchemy.Integer, primary_key=True),
        sqlalchemy.Column("city_id", sqlalchemy.Integer, nullable=False),
        sqlalchemy.Column("opened", sqlalchemy.Date),
        schema="retail",
    )
    op.create_foreign_key(
        constraint_name="fk_shops_city",
        source_table="shops",
        referent_table="cities",
        local_cols=["city_id"],
        remote_cols=["id"],
        source_schema="retail",
        referent_schema="public",
    )
    op.drop_table("old_regions")
    op.create_index(
        "ix_shops_city_opened",
        "shops",
        ["city_id", sqlalchemy.text("opened DESC")],
        schema="retail",
    )


def downgrade():
    op.drop_index("ix_shops_city_opened", table_name="shops", schema="retail")
    op.create_table("old_regions", sqlalchemy.Column("code", sqlalchemy.String(8)))
    op.drop_constraint("fk_shops_city", "shops", schema="retail")
    op.drop_table("shops", schema="retail")
