from protean import Domain
from protean.fields import Float, HasMany, String

domain = Domain(__file__, "Catalog")


@domain.aggregate
class Product:
    name = String(max_length=100, required=True)
    variants = HasMany("Variant")


@domain.entity(part_of=Product)
class Variant:
    sku = String(max_length=20)


@domain.value_object
class Price:
    amount = Float()
    currency = String(max_length=3)


@domain.repository(part_of=Product)
class ProductRepository:
    def by_name(self, name):
        return self._dao.query.filter(name=name).all()


@domain.domain_service(part_of=[Product])
class Pricing:
    def discount(self, product, percent):
        return percent


@domain.application_service(part_of=Product)
class CatalogService:
    def add_product(self, name):
        return name


@domain.event(part_of=Product)
class ProductAdded:
    name = String()


@domain.command(part_of=Product)
class AddProduct:
    name = String()
