from __future__ import annotations

import dataclasses
from dataclasses import dataclass
from typing import NamedTuple, TypedDict

import attr


@dataclass(frozen=True)
class UserRecord:
    id: int
    email: str
    display_name: str | None = None


@dataclasses.dataclass
class OrderRecord:
    order_id: int
    total_cents: int
    lines: list[str] = dataclasses.field(default_factory=list)


class Point(NamedTuple):
    x: float
    y: float


class Payload(TypedDict):
    event: str
    user_id: int


@attr.s(auto_attribs=True)
class AttrsRow:
    key: str
    value: str


class Column:
    """A spreadsheet column, not a database one."""

    def __init__(self, name):
        self.name = name


class Sheet:
    title = Column("Title")
    owner = Column("Owner")
