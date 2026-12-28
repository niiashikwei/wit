import sqlalchemy as sa
from alembic.command import downgrade, upgrade
from alembic.config import Config


def test_upgrade_and_downgrade(tmp_path):
    cfg = Config("alembic.ini")
    upgrade(cfg, "head")
    downgrade(cfg, "base")


class FakeOp:
    def create_table(self, *a, **k):
        return a


def test_fake_op():
    op = FakeOp()
    op.create_table("fake", sa.Column("id", sa.Integer()))
