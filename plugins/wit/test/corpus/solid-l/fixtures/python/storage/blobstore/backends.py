from .base import BaseBackend, Storage


class ReadOnlyStorage(Storage):
    """Serves a published bundle; it must never change."""

    def write(self, key: str, data: bytes) -> None:
        raise NotImplementedError(f"{key}: the bundle is read-only")

    def delete(self, key: str) -> None:
        pass

    def close(self) -> None:
        pass


class S3Storage(Storage):
    def write(self, key: str, data: bytes) -> None:
        self._upload(key, data)
        super().write(key, data)

    def _upload(self, key: str, data: bytes) -> None:
        ...


class PartialStorage(Storage):
    def delete(self, key: str) -> None:
        if key.startswith("_"):
            raise NotImplementedError("system keys are kept")
        super().delete(key)


class LocalBackend(BaseBackend):
    def connect(self) -> None:
        raise NotImplementedError("a local backend needs no connection")

    def describe(self) -> str:
        pass


class FrozenDict(dict):
    def __setitem__(self, key, value):
        raise NotImplementedError("FrozenDict is immutable")

    def __delitem__(self, key):
        raise NotImplementedError("FrozenDict is immutable")

    def __hash__(self):
        return hash(tuple(sorted(self.items())))
