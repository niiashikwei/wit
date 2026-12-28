from typing import NewType
from uuid import UUID, uuid4


class ItemId(str):
    """A typed item identifier."""

    @classmethod
    def new(cls) -> "ItemId":
        return cls(str(uuid4()))

    def as_uuid(self) -> UUID:
        return UUID(self)
