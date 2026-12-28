from abc import ABC, abstractmethod
from typing import Iterable


class Plugin(ABC):
    name = "plugin"

    def setup(self) -> None:
        raise NotImplementedError

    def teardown(self) -> None:
        pass

    @abstractmethod
    def describe(self) -> str:
        """What the plugin does, for the help screen."""

    def run(self, rows: Iterable[dict]) -> list[dict]:
        self.setup()
        try:
            return [self.transform(r) for r in rows]
        finally:
            self.teardown()

    def transform(self, row: dict) -> dict:
        return row


class NoopPlugin(Plugin):
    def setup(self) -> None:
        pass

    def teardown(self) -> None:
        """Nothing to tear down."""

    def describe(self) -> str:
        raise NotImplementedError


class UppercasePlugin(Plugin):
    def describe(self) -> str:
        return "upper-cases every value"

    def transform(self, row: dict) -> dict:
        row = super().transform(row)
        return {k: str(v).upper() for k, v in row.items()}
