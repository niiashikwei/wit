from protean.core.aggregate import BaseAggregate
from protean.core.entity import BaseEntity
from protean.core.value_object import BaseValueObject
from protean.fields import HasMany, Integer, String, ValueObject


class Address(BaseValueObject):
    street = String()
    city = String()


class LineItem(BaseEntity):
    sku = String()
    quantity = Integer()


class Order(BaseAggregate):
    items = HasMany(LineItem)
    shipping = ValueObject(Address)
