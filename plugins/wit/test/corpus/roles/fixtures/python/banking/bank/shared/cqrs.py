from typing import Generic, TypeVar

C = TypeVar("C")
E = TypeVar("E")


class CommandHandler(Generic[C]):
    def __call__(self, command: C) -> None: ...


class EventHandler(Generic[E]):
    def __call__(self, event: E) -> None: ...
