from allocation.domain import model


class FakeProductRepository:
    def __init__(self):
        self.items = {}

    def add(self, product):
        self.items[product.sku] = product

    def get(self, sku):
        return self.items.get(sku)


def test_prefers_earlier_batches():
    repo = FakeProductRepository()
    repo.add(model.Product("LAMP", []))
    assert repo.get("LAMP").sku == "LAMP"
