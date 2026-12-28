from typing import Generic, TypeVar

T = TypeVar("T")


class Entity:
    pass


class AggregateRoot(Entity):
    pass


class ValueObject:
    pass


class DomainEvent:
    pass


class Repository(Generic[T]):
    pass


class DomainService:
    pass


class Command:
    pass


class Query:
    pass


class CommandHandler:
    pass


class QueryHandler:
    pass
