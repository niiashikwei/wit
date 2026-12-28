from dataclasses import dataclass, field
from datetime import datetime
from typing import Optional

from ninja import ModelSchema, Schema
from pydantic import BaseModel, Field

from shop.models import Product


class ProductIn(Schema):
    title: str
    price: float
    category_id: int


class ProductOut(ModelSchema):
    class Meta:
        model = Product
        fields = ["id", "title", "price"]


class CartItem(BaseModel):
    product_id: int
    quantity: int = Field(default=1, ge=1)
    note: Optional[str] = None


@dataclass
class CheckoutResult:
    order_id: int
    total: float
    created: datetime = field(default_factory=datetime.now)


class Error(Schema):
    message: str
    code: int = 400
