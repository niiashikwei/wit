from typing import Iterable, Protocol, runtime_checkable

import abc


@runtime_checkable
class Notifier(Protocol):
    def send(self, to: str, text: str) -> None: ...

    def send_many(self, to: Iterable[str], text: str) -> int: ...

    def health(self) -> bool: ...


class TemplateEngine(Protocol):
    def render(self, name: str, context: dict) -> str: ...

    def exists(self, name: str) -> bool: ...

    def reload(self) -> None: ...


class RateLimiter(metaclass=abc.ABCMeta):
    @abc.abstractmethod
    def allow(self, key: str) -> bool:
        pass

    @abc.abstractmethod
    def reset(self, key: str) -> None:
        pass

    @abc.abstractmethod
    def remaining(self, key: str) -> int:
        pass


class DeliveryLog(abc.ABC):
    @abc.abstractmethod
    def record(self, message_id: str, status: str) -> None:
        """Store a delivery status."""

    @abc.abstractmethod
    def status(self, message_id: str) -> str | None:
        """The last status recorded."""

    @abc.abstractmethod
    def purge(self, older_than_days: int) -> int:
        """Delete old statuses, returning how many."""
