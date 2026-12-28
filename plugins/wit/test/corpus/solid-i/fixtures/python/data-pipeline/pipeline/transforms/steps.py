import re
from abc import abstractmethod
from typing import Any

from pipeline.ports import Transform


class RenameColumns(Transform):
    def __init__(self, mapping: dict[str, str]) -> None:
        self._mapping = mapping

    def apply(self, row: dict[str, Any]) -> dict[str, Any] | None:
        return {self._mapping.get(k, k): v for k, v in row.items()}

    def describe(self) -> str:
        return f"rename {self._mapping}"


class RegexFilter(Transform):
    def __init__(self, column: str, pattern: str) -> None:
        self._column = column
        self._re = re.compile(pattern)

    def apply(self, row: dict[str, Any]) -> dict[str, Any] | None:
        return row if self._re.search(str(row.get(self._column, ""))) else None

    def describe(self) -> str:
        raise NotImplementedError


class FieldTransform(Transform):
    """Applies one function to one field; subclasses say which."""

    field: str = ""

    @abstractmethod
    def convert(self, value: Any) -> Any: ...

    def apply(self, row: dict[str, Any]) -> dict[str, Any] | None:
        if self.field in row:
            row = {**row, self.field: self.convert(row[self.field])}
        return row

    def describe(self) -> str:
        raise NotImplementedError


class UpperCaseName(FieldTransform):
    field = "name"

    def convert(self, value: Any) -> Any:
        return str(value).upper()

    def describe(self) -> str:
        return "upper-case the name"


class Deduplicate(Transform):
    def __init__(self, key: str) -> None:
        self._key = key
        self._seen: set[Any] = set()

    def apply(self, row: dict[str, Any]) -> dict[str, Any] | None:
        if row.get(self._key) in self._seen:
            return None
        self._seen.add(row.get(self._key))
        return row

    def describe(self) -> str:
        if not self._key:
            raise NotImplementedError("deduplicating whole rows")
        return f"dedupe on {self._key}"
