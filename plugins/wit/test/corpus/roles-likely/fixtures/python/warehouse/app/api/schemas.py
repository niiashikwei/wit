from pydantic import BaseModel, Field


class ItemCreate(BaseModel):
    sku: str = Field(min_length=1)
    name: str


class ItemOut(BaseModel):
    id: str
    sku: str
    name: str
    on_hand: int
