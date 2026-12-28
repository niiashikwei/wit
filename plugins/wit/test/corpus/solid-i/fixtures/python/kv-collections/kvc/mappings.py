import collections.abc
from collections import OrderedDict
from collections.abc import Iterator, Mapping, MutableMapping, MutableSequence, MutableSet
from typing import Any


class FrozenDict(Mapping):
    def __init__(self, *args, **kwargs) -> None:
        self._d = dict(*args, **kwargs)
        self._hash: int | None = None

    def __getitem__(self, key):
        return self._d[key]

    def __iter__(self):
        return iter(self._d)

    def __len__(self) -> int:
        return len(self._d)

    def __hash__(self) -> int:
        if self._hash is None:
            self._hash = hash(frozenset(self._d.items()))
        return self._hash


class LRUDict(MutableMapping):
    def __init__(self, capacity: int = 128) -> None:
        self._data: OrderedDict = OrderedDict()
        self._capacity = capacity

    def __getitem__(self, key):
        value = self._data.pop(key)
        self._data[key] = value
        return value

    def __setitem__(self, key, value) -> None:
        self._data.pop(key, None)
        self._data[key] = value
        if len(self._data) > self._capacity:
            self._data.popitem(last=False)

    def __delitem__(self, key) -> None:
        raise NotImplementedError("LRUDict evicts on its own")

    def __iter__(self):
        return iter(self._data)

    def __len__(self) -> int:
        return len(self._data)


class ReadOnlyView(collections.abc.MutableMapping):
    """A mapping some APIs insist be mutable, over data we must not change."""

    def __init__(self, backing: dict) -> None:
        self._backing = backing

    def __getitem__(self, key):
        return self._backing[key]

    def __setitem__(self, key, value) -> None:
        raise NotImplementedError("read-only view")

    def __delitem__(self, key) -> None:
        raise NotImplementedError("read-only view")

    def __iter__(self):
        return iter(self._backing)

    def __len__(self) -> int:
        return len(self._backing)


class ChainedConfig(MutableMapping):
    def __init__(self, *layers: dict) -> None:
        self._layers = [dict()] + list(layers)

    def __getitem__(self, key):
        for layer in self._layers:
            if key in layer:
                return layer[key]
        raise KeyError(key)

    def __setitem__(self, key, value) -> None:
        self._layers[0][key] = value

    def __delitem__(self, key) -> None:
        if key not in self._layers[0]:
            raise KeyError(f"{key} is set in a lower layer")
        del self._layers[0][key]

    def __iter__(self):
        return iter({k for layer in self._layers for k in layer})

    def __len__(self) -> int:
        return len(set().union(*self._layers))


class AppendOnlyList(MutableSequence):
    def __init__(self) -> None:
        self._items: list[Any] = []

    def __getitem__(self, index):
        return self._items[index]

    def __len__(self) -> int:
        return len(self._items)

    def insert(self, index: int, value) -> None:
        if index != len(self._items):
            raise IndexError("append only")
        self._items.append(value)

    def __setitem__(self, index, value) -> None:
        raise NotImplementedError

    def __delitem__(self, index) -> None:
        raise NotImplementedError


class SortedSet(MutableSet):
    def __init__(self, items=()) -> None:
        self._items = sorted(set(items))

    def __contains__(self, item) -> bool:
        import bisect

        i = bisect.bisect_left(self._items, item)
        return i < len(self._items) and self._items[i] == item

    def __iter__(self):
        return iter(self._items)

    def __len__(self) -> int:
        return len(self._items)

    def add(self, item) -> None:
        import bisect

        if item not in self:
            bisect.insort(self._items, item)

    def discard(self, item) -> None:
        if item in self:
            self._items.remove(item)


class Countdown(Iterator):
    def __init__(self, start: int) -> None:
        self._n = start

    def __next__(self) -> int:
        if self._n <= 0:
            raise StopIteration
        self._n -= 1
        return self._n + 1


class EmptyMapping(Mapping):
    def __getitem__(self, key):
        raise KeyError(key)

    def __iter__(self):
        return iter(())

    def __len__(self) -> int:
        return 0
