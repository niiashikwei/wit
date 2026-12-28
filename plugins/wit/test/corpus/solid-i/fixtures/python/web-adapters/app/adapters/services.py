import asyncio
import hashlib
import hmac
import json
import os
import time
from datetime import date, datetime, timezone

from app.ports import Clock, EventPublisher, FeatureFlags, PasswordHasher


class KafkaPublisher(EventPublisher):
    def __init__(self, producer) -> None:
        self._producer = producer

    async def publish(self, topic: str, event: dict) -> None:
        await self._producer.send_and_wait(topic, json.dumps(event).encode())

    async def publish_batch(self, topic: str, events: list[dict]) -> None:
        batch = self._producer.create_batch()
        for e in events:
            batch.append(key=None, value=json.dumps(e).encode(), timestamp=None)
        await self._producer.send_batch(batch, topic, partition=0)


class RedisPublisher(EventPublisher):
    def __init__(self, redis) -> None:
        self._redis = redis

    async def publish(self, topic: str, event: dict) -> None:
        await self._redis.publish(topic, json.dumps(event))

    async def publish_batch(self, topic: str, events: list[dict]) -> None:
        raise NotImplementedError


class SystemClock(Clock):
    def now(self) -> datetime:
        return datetime.now(timezone.utc)

    def today(self) -> str:
        return date.today().isoformat()

    def sleep(self, seconds: float) -> None:
        time.sleep(seconds)


class FrozenClock(Clock):
    def __init__(self, at: datetime) -> None:
        self._at = at

    def now(self) -> datetime:
        return self._at

    def today(self) -> str:
        return self._at.date().isoformat()

    def sleep(self, seconds: float) -> None:
        pass


class Pbkdf2Hasher(PasswordHasher):
    def __init__(self, iterations: int = 600_000) -> None:
        self._iterations = iterations

    def hash(self, password: str) -> str:
        salt = os.urandom(16)
        digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, self._iterations)
        return f"{self._iterations}${salt.hex()}${digest.hex()}"

    def verify(self, password: str, hashed: str) -> bool:
        iterations, salt, digest = hashed.split("$")
        again = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(iterations))
        return hmac.compare_digest(again.hex(), digest)

    def needs_rehash(self, hashed: str) -> bool:
        raise NotImplementedError


class EnvFeatureFlags(FeatureFlags):
    def enabled(self, flag: str, user_id: int | None = None) -> bool:
        return os.environ.get(f"FLAG_{flag.upper()}", "0") == "1"

    def variant(self, flag: str, user_id: int) -> str:
        raise NotImplementedError("environment flags have no variants")

    def all_flags(self) -> dict[str, bool]:
        return {k[5:].lower(): v == "1" for k, v in os.environ.items() if k.startswith("FLAG_")}


class LaunchDarklyFlags(FeatureFlags):
    def __init__(self, client) -> None:
        self._client = client

    def enabled(self, flag: str, user_id: int | None = None) -> bool:
        return self._client.variation(flag, {"key": str(user_id or "anon")}, False)

    def variant(self, flag: str, user_id: int) -> str:
        return self._client.variation(flag, {"key": str(user_id)}, "control")

    def all_flags(self) -> dict[str, bool]:
        return self._client.all_flags_state({"key": "anon"}).to_json_dict()


async def wait(clock: Clock, seconds: float) -> None:
    await asyncio.to_thread(clock.sleep, seconds)
