"""sessions point at users; email grows

Revision ID: 20240305_01
Revises: 20240212_01
Create Date: 2024-03-05 08:31:17.002611

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "20240305_01"
down_revision: str | None = "20240212_01"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint("uq_users_email", "users", type_="unique")
    op.alter_column("users", "email", existing_type=sa.String(length=255), type_=sa.String(length=320), existing_nullable=False)
    op.create_unique_constraint(op.f("uq_users_email"), "users", ["email"])
    op.drop_index("ix_sessions_token", table_name="sessions")
    op.create_foreign_key(None, "sessions", "users", ["user_id"], ["id"], ondelete="CASCADE")
    op.create_check_constraint("ck_sessions_expiry", "sessions", "expires_at > created_at")
    op.add_column("sessions", sa.Column("revoked", sa.Boolean(), server_default=sa.false(), nullable=False))


def downgrade() -> None:
    op.drop_column("sessions", "revoked")
    op.drop_constraint("ck_sessions_expiry", "sessions", type_="check")
    op.drop_constraint("fk_sessions_user_id_users", "sessions", type_="foreignkey")
    op.create_index("ix_sessions_token", "sessions", ["token"], unique=True)
    op.alter_column("users", "email", existing_type=sa.String(length=320), type_=sa.String(length=255), existing_nullable=False)
