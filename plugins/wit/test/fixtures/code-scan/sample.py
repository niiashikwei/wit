"""Python fixture: hand counts sit beside each row of the table in code-scan.test.ts."""
import functools


def plain(a, b=2):
    text = "if while for and or"
    return a + b


@functools.lru_cache(maxsize=None)
def fib(n):
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)


class Shop:
    def total(self, items, *, tax=0.1):
        # comment line
        s = 0
        for item in items:
            if item.price > 0 and not item.free:
                s += item.price
            elif item.price < 0 or item.refund:
                s -= 1
            else:
                continue
        return s * (1 + tax) if tax else s

    @classmethod
    def build(cls, rows):
        return [r for r in rows if r] or [cls()]


def outer(xs):
    def inner(x):
        return x and x > 0
    keep = list(filter(lambda v: v if v else None, xs))
    try:
        return inner(keep)
    except ValueError:
        return None
    except (TypeError, KeyError):
        return []


def shape(cmd):
    match cmd:
        case "go":
            return 1
        case "stop" | "halt":
            return 2
        case _:
            return 0


async def fetch_all(urls):
    async for u in urls:
        while u:
            u = None
    return [
        u
        for u in urls
    ]
