from abc import ABC


class Entity:
    """An object with an identity."""


class AggregateRoot(Entity):
    """The consistency boundary."""


class ValueObject:
    """Equal by value."""


class DomainService(ABC):
    """A stateless domain operation."""
