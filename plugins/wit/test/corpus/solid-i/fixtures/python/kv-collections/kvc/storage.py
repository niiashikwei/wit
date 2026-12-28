import os
import pickle
import time


class Storage:
    """The storage interface every backend implements."""

    def get(self, key):
        raise NotImplementedError

    def set(self, key, value, ttl=None):
        raise NotImplementedError

    def delete(self, key):
        raise NotImplementedError

    def keys(self, prefix=""):
        raise NotImplementedError

    def touch(self, key, ttl):
        raise NotImplementedError


class MemoryStorage(Storage):
    def __init__(self):
        self._d = {}

    def get(self, key):
        value, expires = self._d.get(key, (None, None))
        if expires is not None and expires < time.time():
            return None
        return value

    def set(self, key, value, ttl=None):
        self._d[key] = (value, time.time() + ttl if ttl else None)

    def delete(self, key):
        self._d.pop(key, None)

    def keys(self, prefix=""):
        return [k for k in self._d if k.startswith(prefix)]

    def touch(self, key, ttl):
        value, _ = self._d[key]
        self._d[key] = (value, time.time() + ttl)


class DiskStorage(Storage):
    def __init__(self, root):
        self.root = root

    def _path(self, key):
        return os.path.join(self.root, key.replace("/", "_"))

    def get(self, key):
        try:
            with open(self._path(key), "rb") as fh:
                return pickle.load(fh)
        except FileNotFoundError:
            return None

    def set(self, key, value, ttl=None):
        with open(self._path(key), "wb") as fh:
            pickle.dump(value, fh)

    def delete(self, key):
        os.remove(self._path(key))

    def keys(self, prefix=""):
        return [name for name in os.listdir(self.root) if name.startswith(prefix)]

    def touch(self, key, ttl):
        raise NotImplementedError("DiskStorage has no expiry")


class MemcachedStorage(Storage):
    def __init__(self, client):
        self._mc = client

    def get(self, key):
        return self._mc.get(key)

    def set(self, key, value, ttl=None):
        self._mc.set(key, value, expire=ttl or 0)

    def delete(self, key):
        self._mc.delete(key)

    def keys(self, prefix=""):
        raise NotImplementedError("memcached cannot list keys")

    def touch(self, key, ttl):
        self._mc.touch(key, ttl)


class NullStorage(Storage):
    def get(self, key):
        return None

    def set(self, key, value, ttl=None):
        pass

    def delete(self, key):
        pass

    def keys(self, prefix=""):
        return []

    def touch(self, key, ttl):
        pass


class PrefixedStorage:
    """Wraps any Storage under a key prefix; it is no Storage itself."""

    def __init__(self, inner, prefix):
        self._inner = inner
        self._prefix = prefix

    def get(self, key):
        return self._inner.get(self._prefix + key)

    def set(self, key, value, ttl=None):
        self._inner.set(self._prefix + key, value, ttl)

    def delete(self, key):
        raise NotImplementedError
