from protean.core.repository import BaseRepository

from .aggregates import Order


class OrderRepository(BaseRepository):
    class Meta:
        part_of = Order

    def open_orders(self):
        return self._dao.query.filter(status="OPEN").all()
