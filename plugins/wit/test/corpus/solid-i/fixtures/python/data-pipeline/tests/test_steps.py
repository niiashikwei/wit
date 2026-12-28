from typing import Any, Iterable

from pipeline.ports import Sink


class ListSink(Sink):
    def __init__(self) -> None:
        self.rows: list[dict[str, Any]] = []

    def write(self, rows: Iterable[dict[str, Any]]) -> int:
        self.rows.extend(rows)
        return len(self.rows)

    def flush(self) -> None:
        raise NotImplementedError

    def close(self) -> None:
        pass


def test_list_sink_collects():
    sink = ListSink()
    assert sink.write([{"a": 1}]) == 1
