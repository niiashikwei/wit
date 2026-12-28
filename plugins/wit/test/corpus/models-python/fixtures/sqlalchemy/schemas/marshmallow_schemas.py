from marshmallow import Schema, fields, validate
from marshmallow_sqlalchemy import SQLAlchemyAutoSchema, auto_field

from shop.models import Customer, Order


class AddressSchema(Schema):
    street = fields.Str(required=True)
    city = fields.Str(required=True)
    postcode = fields.Str(validate=validate.Length(max=10))


class CustomerSchema(SQLAlchemyAutoSchema):
    class Meta:
        model = Customer
        load_instance = True
        include_relationships = True

    email = auto_field(validate=validate.Email())


class OrderSchema(SQLAlchemyAutoSchema):
    class Meta:
        model = Order
        include_fk = True

    customer_id = auto_field()
    status = fields.Method("get_status")
    address = fields.Nested(AddressSchema)

    def get_status(self, obj):
        return obj.status.value


class TableSchema(Schema):
    __tablename__ = fields.Str()
    Column = fields.Str()
