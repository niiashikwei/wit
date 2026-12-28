import csv
import io


class Exporter:
    def __init__(self) -> None:
        self.buffer = io.StringIO()

    def export(self, rows: list[dict]) -> None:
        if not rows:
            return
        writer = csv.DictWriter(self.buffer, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)

    def flush(self) -> str:
        text = self.buffer.getvalue()
        self.buffer = io.StringIO()
        return text


class StreamingExporter(Exporter):
    def flush(self) -> str:
        """Streams write as they go, so there is nothing to flush."""


class DryRunExporter(Exporter):
    def export(self, rows: list[dict]) -> None: ...


class JsonExporter(Exporter):
    def export(self, rows: list[dict]) -> None:
        import json

        self.buffer.write(json.dumps(rows))
