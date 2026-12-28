from typing import Any, Iterator

import httpx

from pipeline.ports import Source


class RestApiSource(Source):
    def __init__(self, url: str, page_size: int = 100) -> None:
        self._client = httpx.Client()
        self._url = url
        self._page_size = page_size

    def read(self) -> Iterator[dict[str, Any]]:
        page = 0
        while True:
            items = self._client.get(self._url, params={"page": page, "size": self._page_size}).json()
            if not items:
                return
            yield from items
            page += 1

    def schema(self) -> dict[str, str]:
        ...

    def close(self) -> None:
        self._client.close()


class KafkaSource(Source):
    def __init__(self, consumer) -> None:
        self._consumer = consumer

    def read(self) -> Iterator[dict[str, Any]]:
        for message in self._consumer:
            yield message.value

    def schema(self) -> dict[str, str]:
        registry = self._consumer.config["schema_registry"]
        return registry.latest(self._consumer.subscription()[0])

    def close(self) -> None:
        self._consumer.close()
