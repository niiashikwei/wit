from allocation.adapters import repository


class FakeRepository(repository.AbstractRepository):
    def __init__(self, products):
        super().__init__()
        self._products = set(products)

    def _get(self, sku):
        return next((p for p in self._products if p.sku == sku), None)
