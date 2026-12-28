import sqlalchemy as sa
from sqlalchemy import Column, ForeignKey, Integer, MetaData, String, Table, Text

metadata = MetaData()

accounts = Table(
    "accounts",
    metadata,
    Column("id", Integer, primary_key=True),
    Column("name", String(100), nullable=False),
    Column("plan", String(20), server_default="free"),
)

invoices = Table(
    "invoices",
    metadata,
    Column("id", Integer, primary_key=True),
    Column("account_id", Integer, ForeignKey(accounts.c.id), nullable=False),
    Column("amount_cents", Integer, nullable=False),
    Column("currency", String(3)),
    sa.Index("ix_invoices_account", "account_id"),
)

audit_events = sa.Table(
    "audit_events",
    metadata,
    sa.Column("id", sa.BigInteger, primary_key=True),
    sa.Column("account_id", sa.Integer, sa.ForeignKey("accounts.id", ondelete="CASCADE")),
    sa.Column("invoice_id", sa.Integer, sa.ForeignKey("invoices.id")),
    sa.Column("kind", sa.String(40)),
    sa.Column("detail", Text),
    schema=None,
)

settings_table = Table("settings", metadata, Column("key", String(64), primary_key=True), Column("value", Text))

reflected = Table("legacy_users", metadata, autoload_with=None)


def build_temp_table(meta):
    return Table("tmp_import", meta, Column("line", Text))


user_columns = [Column("id", Integer), Column("email", String)]
select_stmt = sa.select(accounts.c.id, accounts.c.name).where(accounts.c.plan == "pro")
