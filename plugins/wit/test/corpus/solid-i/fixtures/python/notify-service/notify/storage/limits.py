import time
from collections import defaultdict

from django.core.files.storage import Storage

from notify.interfaces import DeliveryLog, RateLimiter


class TokenBucketLimiter(RateLimiter):
    def __init__(self, rate: float, burst: int) -> None:
        self._rate = rate
        self._burst = burst
        self._buckets: dict[str, tuple[float, float]] = {}

    def allow(self, key: str) -> bool:
        tokens, last = self._buckets.get(key, (self._burst, time.monotonic()))
        now = time.monotonic()
        tokens = min(self._burst, tokens + (now - last) * self._rate)
        if tokens < 1:
            self._buckets[key] = (tokens, now)
            return False
        self._buckets[key] = (tokens - 1, now)
        return True

    def reset(self, key: str) -> None:
        self._buckets.pop(key, None)

    def remaining(self, key: str) -> int:
        return int(self._buckets.get(key, (self._burst, 0))[0])


class FixedWindowLimiter(RateLimiter):
    def __init__(self, limit: int) -> None:
        self._limit = limit
        self._counts: dict[str, int] = defaultdict(int)

    def allow(self, key: str) -> bool:
        self._counts[key] += 1
        return self._counts[key] <= self._limit

    def reset(self, key: str) -> None:
        raise NotImplementedError("windows reset on their own")

    def remaining(self, key: str) -> int:
        return max(0, self._limit - self._counts[key])


class UnlimitedLimiter(RateLimiter):
    def allow(self, key: str) -> bool:
        return True

    def reset(self, key: str) -> None:
        pass

    def remaining(self, key: str) -> int:
        return 2**31


class SqlDeliveryLog(DeliveryLog):
    def __init__(self, conn) -> None:
        self._conn = conn

    def record(self, message_id: str, status: str) -> None:
        self._conn.execute("insert into deliveries (id, status, at) values (?, ?, ?)", (message_id, status, time.time()))

    def status(self, message_id: str) -> str | None:
        row = self._conn.execute("select status from deliveries where id = ? order by at desc limit 1", (message_id,)).fetchone()
        return row[0] if row else None

    def purge(self, older_than_days: int) -> int:
        """Not supported yet."""
        raise NotImplementedError


class MemoryDeliveryLog(DeliveryLog):
    def __init__(self) -> None:
        self._statuses: dict[str, str] = {}

    def record(self, message_id: str, status: str) -> None:
        self._statuses[message_id] = status

    def status(self, message_id: str) -> str | None:
        return self._statuses.get(message_id)

    def purge(self, older_than_days: int) -> int:
        n = len(self._statuses)
        self._statuses.clear()
        return n


class AttachmentStorage(Storage):
    """Django's Storage is a concrete base class, not an interface."""

    def __init__(self, bucket) -> None:
        self._bucket = bucket

    def _open(self, name, mode="rb"):
        return self._bucket.open(name, mode)

    def _save(self, name, content):
        self._bucket.write(name, content.read())
        return name

    def exists(self, name):
        return self._bucket.exists(name)

    def listdir(self, path):
        raise NotImplementedError("subclasses of Storage must provide a listdir() method")

    def url(self, name):
        return f"/attachments/{name}"
