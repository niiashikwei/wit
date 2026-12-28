from abc import ABC, abstractmethod
from typing import Generic, Optional, TypeVar

T = TypeVar("T")


class Entity(Generic[T]):
    id: T


class AggregateRoot(Entity[T]):
    version: int = 0


class ValueObject:
    pass


class Repository(ABC, Generic[T]):
    @abstractmethod
    def get(self, id) -> Optional[T]: ...


class DomainService:
    pass


class ApplicationService:
    pass
