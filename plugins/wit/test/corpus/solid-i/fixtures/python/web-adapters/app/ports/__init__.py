from abc import ABC, abstractmethod
from datetime import datetime
from typing import Generic, Optional, Protocol, TypeVar

T = TypeVar("T")


class Repository(ABC, Generic[T]):
    @abstractmethod
    async def get(self, id: int) -> Optional[T]: ...

    @abstractmethod
    async def list(self, offset: int = 0, limit: int = 50) -> list[T]: ...

    @abstractmethod
    async def add(self, item: T) -> T: ...

    @abstractmethod
    async def update(self, item: T) -> T: ...

    @abstractmethod
    async def delete(self, id: int) -> None: ...


class UnitOfWork(ABC):
    @abstractmethod
    async def __aenter__(self) -> "UnitOfWork": ...

    @abstractmethod
    async def __aexit__(self, *exc) -> None: ...

    @abstractmethod
    async def commit(self) -> None: ...

    @abstractmethod
    async def rollback(self) -> None: ...


class EventPublisher(Protocol):
    async def publish(self, topic: str, event: dict) -> None: ...

    async def publish_batch(self, topic: str, events: list[dict]) -> None: ...


class Clock(Protocol):
    def now(self) -> datetime: ...

    def today(self) -> str: ...

    def sleep(self, seconds: float) -> None: ...


class PasswordHasher(ABC):
    @abstractmethod
    def hash(self, password: str) -> str: ...

    @abstractmethod
    def verify(self, password: str, hashed: str) -> bool: ...

    @abstractmethod
    def needs_rehash(self, hashed: str) -> bool: ...


class FeatureFlags(ABC):
    @abstractmethod
    def enabled(self, flag: str, user_id: int | None = None) -> bool: ...

    @abstractmethod
    def variant(self, flag: str, user_id: int) -> str: ...

    @abstractmethod
    def all_flags(self) -> dict[str, bool]: ...
