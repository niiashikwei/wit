from pydantic import BaseModel


class OrderEntity(BaseModel):
    id: int
    total: float
