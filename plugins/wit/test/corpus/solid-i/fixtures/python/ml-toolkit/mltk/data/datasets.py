import csv
import random
from typing import Any

from mltk.base.protocols import Dataset


class InMemoryDataset(Dataset):
    def __init__(self, rows: list[tuple[Any, Any]]) -> None:
        self._rows = rows

    def __len__(self) -> int:
        return len(self._rows)

    def __getitem__(self, index: int) -> tuple[Any, Any]:
        return self._rows[index]

    def split(self, ratio: float) -> tuple["InMemoryDataset", "InMemoryDataset"]:
        cut = int(len(self._rows) * ratio)
        return InMemoryDataset(self._rows[:cut]), InMemoryDataset(self._rows[cut:])

    def shuffle(self, seed: int) -> None:
        random.Random(seed).shuffle(self._rows)


class StreamingCsvDataset(Dataset):
    def __init__(self, path: str, target: str) -> None:
        self._path = path
        self._target = target
        with open(path) as fh:
            self._n = sum(1 for _ in fh) - 1

    def __len__(self) -> int:
        return self._n

    def __getitem__(self, index: int) -> tuple[Any, Any]:
        with open(self._path) as fh:
            for i, row in enumerate(csv.DictReader(fh)):
                if i == index:
                    y = row.pop(self._target)
                    return row, y
        raise IndexError(index)

    def split(self, ratio: float):
        raise NotImplementedError("split a streaming dataset by file instead")

    def shuffle(self, seed: int) -> None:
        raise NotImplementedError("streaming datasets are read in order")
