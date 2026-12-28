class Router:
    """Not FastAPI's: a message router with the same method names."""

    def get(self, topic):
        def wrap(fn):
            return fn

        return wrap
