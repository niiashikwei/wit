"""carts

Revision ID: b7c8d9e0f1a2
Revises: af01be23cd45
Create Date: 2023-11-01 10:00:03.617552

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = 'b7c8d9e0f1a2'
down_revision = 'af01be23cd45'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('cart_items',
    sa.Column('cart_id', sa.String(length=36), nullable=False),
    sa.Column('product_id', sa.Integer(), nullable=False),
    sa.Column('quantity', sa.Integer(), nullable=False),
    sa.ForeignKeyConstraint(['product_id'], ['products.id'], name='fk_cart_items_product', ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('cart_id', 'product_id')
    )
    with op.batch_alter_table('cart_items', recreate='always') as items:
        items.create_index('ix_cart_items_cart', ['cart_id'])


def downgrade():
    with op.batch_alter_table('cart_items') as items:
        items.drop_index('ix_cart_items_cart')
    op.drop_table('cart_items')
