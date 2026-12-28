import io
import typing
from collections.abc import Iterable, Iterator


class Stream(typing.Protocol):
    def read(self, n: int = -1) -> bytes: ...

    def write(self, data: bytes) -> int: ...

    def seek(self, offset: int) -> int: ...

    def close(self) -> None: ...


class SocketStream(Stream):
    def __init__(self, sock) -> None:
        self._sock = sock

    def read(self, n: int = -1) -> bytes:
        return self._sock.recv(65536 if n < 0 else n)

    def write(self, data: bytes) -> int:
        return self._sock.send(data)

    def seek(self, offset: int) -> int:
        raise NotImplementedError("sockets are not seekable")

    def close(self) -> None:
        self._sock.close()


class BufferStream(Stream):
    def __init__(self) -> None:
        self._buf = io.BytesIO()

    def read(self, n: int = -1) -> bytes:
        return self._buf.read(n)

    def write(self, data: bytes) -> int:
        return self._buf.write(data)

    def seek(self, offset: int) -> int:
        return self._buf.seek(offset)

    def close(self) -> None:
        self._buf.close()


class Chunks(Iterable):
    def __init__(self, data: bytes, size: int) -> None:
        self._data = data
        self._size = size

    def __iter__(self) -> Iterator[bytes]:
        for i in range(0, len(self._data), self._size):
            yield self._data[i : i + self._size]


class Paginator(Iterator):
    """Walks an API's pages; it can't be rewound."""

    def __init__(self, fetch) -> None:
        self._fetch = fetch
        self._page = 0

    def __next__(self):
        items = self._fetch(self._page)
        if not items:
            raise StopIteration
        self._page += 1
        return items

    def __iter__(self):
        raise NotImplementedError("a Paginator is consumed once; don't iterate it twice")
