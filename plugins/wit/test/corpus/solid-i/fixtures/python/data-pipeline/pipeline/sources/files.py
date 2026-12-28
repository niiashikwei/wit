import csv
import json
from typing import Any, Iterator

from pipeline.ports import Source


class CsvSource(Source):
    def __init__(self, path: str) -> None:
        self._path = path
        self._fh = open(path, newline="")

    def read(self) -> Iterator[dict[str, Any]]:
        yield from csv.DictReader(self._fh)

    def schema(self) -> dict[str, str]:
        header = next(csv.reader(open(self._path, newline="")), [])
        return {name: "string" for name in header}

    def close(self) -> None:
        self._fh.close()


class JsonLinesSource(Source):
    def __init__(self, path: str) -> None:
        self._path = path

    def read(self) -> Iterator[dict[str, Any]]:
        with open(self._path) as fh:
            for line in fh:
                if line.strip():
                    yield json.loads(line)

    def schema(self) -> dict[str, str]:
        raise NotImplementedError("JSON lines carry no schema")

    def close(self) -> None:
        pass


class ParquetSource(Source):
    def __init__(self, path: str) -> None:
        import pyarrow.parquet as pq

        self._file = pq.ParquetFile(path)

    def read(self) -> Iterator[dict[str, Any]]:
        for batch in self._file.iter_batches():
            yield from batch.to_pylist()

    def schema(self) -> dict[str, str]:
        return {f.name: str(f.type) for f in self._file.schema_arrow}

    def close(self) -> None:
        self._file.close()
