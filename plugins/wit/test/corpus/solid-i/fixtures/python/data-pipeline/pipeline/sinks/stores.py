from typing import Any, Iterable

import psycopg

from pipeline.ports import Checkpoint, Sink


class PostgresSink(Sink):
    def __init__(self, dsn: str, table: str) -> None:
        self._conn = psycopg.connect(dsn)
        self._table = table

    def write(self, rows: Iterable[dict[str, Any]]) -> int:
        n = 0
        with self._conn.cursor() as cur:
            for row in rows:
                cols = ", ".join(row)
                marks = ", ".join(["%s"] * len(row))
                cur.execute(f"insert into {self._table} ({cols}) values ({marks})", list(row.values()))
                n += 1
        return n

    def flush(self) -> None:
        self._conn.commit()

    def close(self) -> None:
        self._conn.close()


class StdoutSink(Sink):
    def write(self, rows: Iterable[dict[str, Any]]) -> int:
        n = 0
        for row in rows:
            print(row)
            n += 1
        return n

    def flush(self) -> None:
        """stdout is line-buffered; nothing to do."""

    def close(self) -> None:
        """Nothing to release."""


class S3Sink(Sink):
    def __init__(self, client, bucket: str, key: str) -> None:
        self._client = client
        self._bucket = bucket
        self._key = key
        self._buffer: list[str] = []

    def write(self, rows: Iterable[dict[str, Any]]) -> int:
        before = len(self._buffer)
        self._buffer.extend(str(r) for r in rows)
        return len(self._buffer) - before

    def flush(self) -> None:
        self._client.put_object(Bucket=self._bucket, Key=self._key, Body="\n".join(self._buffer).encode())

    def close(self) -> None:
        self.flush()
        self._buffer.clear()


class DiscardSink(Sink):
    def write(self, rows: Iterable[dict[str, Any]]) -> int:
        return 0

    def flush(self) -> None:
        pass

    def close(self) -> None:
        pass


class FileCheckpoint(Checkpoint):
    def __init__(self, path: str) -> None:
        self._path = path

    def save(self, offset: int) -> None:
        with open(self._path, "w") as fh:
            fh.write(str(offset))

    def load(self) -> int | None:
        try:
            with open(self._path) as fh:
                return int(fh.read())
        except FileNotFoundError:
            return None

    def clear(self) -> None:
        raise NotImplementedError()


class RedisCheckpoint(Checkpoint):
    def __init__(self, redis, key: str) -> None:
        self._redis = redis
        self._key = key

    def save(self, offset: int) -> None:
        self._redis.set(self._key, offset)

    def load(self) -> int | None:
        value = self._redis.get(self._key)
        return None if value is None else int(value)

    def clear(self) -> None:
        self._redis.delete(self._key)
