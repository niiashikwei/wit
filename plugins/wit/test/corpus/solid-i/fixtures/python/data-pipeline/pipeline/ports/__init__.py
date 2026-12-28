from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Iterable, Iterator


class Source(ABC):
    @abstractmethod
    def read(self) -> Iterator[dict[str, Any]]: ...

    @abstractmethod
    def schema(self) -> dict[str, str]: ...

    @abstractmethod
    def close(self) -> None: ...


class Sink(ABC):
    @abstractmethod
    def write(self, rows: Iterable[dict[str, Any]]) -> int:
        """Write rows, returning how many were written."""

    @abstractmethod
    def flush(self) -> None:
        """Make written rows durable."""

    @abstractmethod
    def close(self) -> None:
        """Release the connection."""


class Transform(ABC):
    @abstractmethod
    def apply(self, row: dict[str, Any]) -> dict[str, Any] | None:
        raise NotImplementedError

    @abstractmethod
    def describe(self) -> str:
        raise NotImplementedError


class Checkpoint(ABC):
    @abstractmethod
    def save(self, offset: int) -> None: ...

    @abstractmethod
    def load(self) -> int | None: ...

    @abstractmethod
    def clear(self) -> None: ...
