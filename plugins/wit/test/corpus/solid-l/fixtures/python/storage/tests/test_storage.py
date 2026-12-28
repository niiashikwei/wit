import pytest

from blobstore.base import Storage


class FakeStorage(Storage):
    def __init__(self):
        self.data = {}

    def write(self, key, data):
        pass

    def delete(self, key):
        raise NotImplementedError


def test_fake_storage_ignores_writes():
    s = FakeStorage()
    s.write("a", b"x")
    assert s.data == {}
