import abc
from pathlib import Path
from typing import Iterator


class Storage:
    """A key-value blob store on the local disk."""

    def __init__(self, root: Path) -> None:
        self.root = root

    def read(self, key: str) -> bytes:
        return (self.root / key).read_bytes()

    def write(self, key: str, data: bytes) -> None:
        path = self.root / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def delete(self, key: str) -> None:
        (self.root / key).unlink(missing_ok=True)

    def keys(self) -> Iterator[str]:
        for p in self.root.rglob("*"):
            if p.is_file():
                yield str(p.relative_to(self.root))


class BaseBackend(abc.ABC):
    @abc.abstractmethod
    def connect(self) -> None:
        raise NotImplementedError

    @abc.abstractmethod
    def describe(self) -> str:
        pass

    def health(self) -> bool:
        try:
            self.connect()
            return True
        except OSError:
            return False
