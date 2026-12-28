from __future__ import annotations

from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any, Iterable, Protocol, Sequence


class Model(ABC):
    @abstractmethod
    def fit(self, X: Sequence[Sequence[float]], y: Sequence[float]) -> "Model": ...

    @abstractmethod
    def predict(self, X: Sequence[Sequence[float]]) -> list[float]: ...

    @abstractmethod
    def save(self, path: Path) -> None: ...

    @abstractmethod
    def load(self, path: Path) -> "Model": ...

    @abstractmethod
    def explain(self, x: Sequence[float]) -> dict[str, float]: ...


class Tokenizer(Protocol):
    def encode(self, text: str) -> list[int]: ...

    def decode(self, ids: Sequence[int]) -> str: ...

    def vocab_size(self) -> int: ...

    def train(self, corpus: Iterable[str]) -> None: ...


class Tracker(ABC):
    @abstractmethod
    def log_param(self, key: str, value: Any) -> None:
        raise NotImplementedError

    @abstractmethod
    def log_metric(self, key: str, value: float, step: int | None = None) -> None:
        raise NotImplementedError

    @abstractmethod
    def log_artifact(self, path: Path) -> None:
        raise NotImplementedError

    @abstractmethod
    def end(self) -> None:
        raise NotImplementedError


class Dataset(ABC):
    @abstractmethod
    def __len__(self) -> int: ...

    @abstractmethod
    def __getitem__(self, index: int) -> tuple[Any, Any]: ...

    @abstractmethod
    def split(self, ratio: float) -> tuple["Dataset", "Dataset"]: ...

    @abstractmethod
    def shuffle(self, seed: int) -> None: ...
