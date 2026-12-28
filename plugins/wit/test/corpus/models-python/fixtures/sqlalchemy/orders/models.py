"""Order models.

    class Draft(Base):
        __tablename__ = "drafts"
        id = Column(Integer, primary_key=True)
"""
import sqlalchemy as sa
from sqlalchemy import orm
from sqlalchemy.ext.associationproxy import association_proxy
from sqlalchemy.ext.hybrid import hybrid_property

Base = orm.declarative_base()

# class Archived(Base):
#     __tablename__ = "archived_orders"
#     id = sa.Column(sa.Integer, primary_key=True)


class Warehouse(Base):
    __tablename__ = "warehouses"
    id = sa.Column(sa.Integer, primary_key=True)
    code = sa.Column("wh_code", sa.String(8), unique=True)
    city = sa.Column(sa.String(80))


class Shipment(Base):
    __tablename__ = 'shipments'
    __table_args__ = (sa.UniqueConstraint("tracking_number"),)

    id = sa.Column(sa.Integer, primary_key=True)
    warehouse_id = sa.Column(sa.Integer, sa.ForeignKey("warehouses.id"), nullable=False)
    tracking_number = sa.Column(sa.String(40))
    weight_grams = sa.Column(sa.Integer)
    shipped_at = sa.Column(sa.DateTime)
    weight_kg = orm.column_property(weight_grams / 1000.0)
    tracking = orm.synonym("tracking_number")

    warehouse = orm.relationship(Warehouse, backref="shipments")
    items = orm.relationship("ShipmentItem", cascade="all, delete-orphan")
    sku_list = association_proxy("items", "sku")

    @hybrid_property
    def is_heavy(self):
        return self.weight_grams > 20000


class ShipmentItem(Base):
    __tablename__ = "shipment_items"
    id = sa.Column(sa.Integer, primary_key=True); shipment_id = sa.Column(sa.ForeignKey("shipments.id"))
    sku = sa.Column(sa.String(32), nullable=False)
    quantity = sa.Column(sa.Integer, default=1)
    note = "not a column"
    _cache = None


class Carrier(Base):
    __tablename__ = "carriers"
    id: orm.Mapped[int] = orm.mapped_column(primary_key=True)
    name: orm.Mapped[str] = orm.mapped_column(sa.String(60))
    phone: orm.Mapped[str | None]
    rates: orm.Mapped[list["Rate"]] = orm.relationship()


class Rate(Base):
    __tablename__ = "rates"
    id: orm.Mapped[int] = orm.mapped_column(primary_key=True)
    carrier_id: orm.Mapped[int] = orm.mapped_column(sa.ForeignKey(Carrier.id))
    zone: orm.Mapped[str] = orm.mapped_column(sa.String(10))
    price_cents: orm.Mapped[int]
